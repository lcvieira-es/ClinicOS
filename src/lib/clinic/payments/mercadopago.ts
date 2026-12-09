import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  CancelChargeResult,
  ChargeEventKind,
  CreateChargeInput,
  CreateChargeResult,
  ParsedWebhookEvent,
  PaymentProvider,
  WebhookVerifyInput,
} from './provider';

const BASE_URL = 'https://api.mercadopago.com';

function accessToken(): string {
  return process.env.MERCADOPAGO_ACCESS_TOKEN ?? '';
}

async function mpFetch(path: string, init: { method: string; body?: unknown; idempotencyKey?: string | null }): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: init.method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken()}`,
      ...(init.idempotencyKey ? { 'X-Idempotency-Key': init.idempotencyKey } : {}),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    throw new Error(`Mercado Pago ${init.method} ${path} falhou (${res.status}): ${JSON.stringify(payload ?? {})}`);
  }
  return payload ?? {};
}

function mapMpStatusToCharge(status: unknown): 'pendente' | 'processando' | 'paga' {
  const s = String(status ?? 'pending');
  if (s === 'approved') return 'paga';
  return 'pendente';
}

function mapMpActionToKind(action: string): ChargeEventKind | null {
  const a = action.toLowerCase();
  if (a.includes('approved') || a.includes('approved')) return 'paid';
  if (a.includes('cancelled') || a.includes('canceled')) return 'cancelled';
  if (a.includes('rejected') || a.includes('refused') || a.includes('failure')) return 'failed';
  if (a.includes('expired') || a.includes('timeout')) return 'expired';
  if (a.includes('refunded') || a.includes('reversal')) return 'refunded';
  return null;
}

export const mercadoPagoProvider: PaymentProvider = {
  name: 'mercadopago',

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    if (input.method === 'pix') {
      if (!input.payerEmail) {
        throw new Error('E-mail do comprador é obrigatório para cobrança Pix no Mercado Pago.');
      }
      const payment = await mpFetch('/v1/payments', {
        method: 'POST',
        idempotencyKey: input.idempotencyKey ?? `mp:${input.chargeId}`,
        body: {
          transaction_amount: input.amount,
          description: input.description,
          payment_method_id: 'pix',
          payer: { email: input.payerEmail },
        },
      });
      const responseId = String(payment.id ?? '');
      const status = String(payment.status ?? 'pending');
      const poi = (payment.point_of_interaction ?? {}) as Record<string, unknown>;
      const transactionData = (poi.transaction_data ?? {}) as Record<string, unknown>;
      const qrCode = typeof transactionData.qr_code === 'string' ? transactionData.qr_code : null;
      const qrCodeBase64 = typeof transactionData.qr_code_base64 === 'string' ? transactionData.qr_code_base64 : null;

      return {
        providerRef: responseId,
        status: status === 'approved' ? 'paga' : 'pendente',
        qrCodeText: qrCode,
        expiresAt: null,
        feeAmount: Number((payment as Record<string, unknown>).application_fee ?? 0) || 0,
        providerPayload: {
          provider: 'mercadopago',
          mp_payment_id: payment.id ?? null,
          qr_code_base64: qrCodeBase64,
          ticket_url: typeof poi.ticket_url === 'string' ? poi.ticket_url : null,
          mp_status: status,
          mock: false,
        },
      };
    }

    // Cartão: token de cartão (Mercado Pago Secure Fields / Brick).
    if (!input.token) {
      throw new Error('Token de cartão é obrigatório para cobrança com cartão no Mercado Pago.');
    }
    const payment = await mpFetch('/v1/payments', {
      method: 'POST',
      idempotencyKey: input.idempotencyKey ?? `mp:${input.chargeId}`,
      body: {
        transaction_amount: input.amount,
        description: input.description,
        token: input.token,
        payment_method_id: input.paymentMethodId ?? 'pix',
      },
    });
    const responseId = String(payment.id ?? '');
    const status = String(payment.status ?? 'pending');

    return {
      providerRef: responseId,
      status: status === 'approved' ? 'paga' : 'pendente',
      qrCodeText: null,
      expiresAt: null,
      feeAmount: Number((payment as Record<string, unknown>).application_fee ?? 0) || 0,
      providerPayload: {
        provider: 'mercadopago',
        mp_payment_id: payment.id ?? null,
        mp_status: status,
        mock: false,
      },
    };
  },

  async cancelCharge(providerRef: string): Promise<CancelChargeResult> {
    const payment = await mpFetch(`/v1/payments/${encodeURIComponent(providerRef)}`, {
      method: 'DELETE',
    });
    const status = String((payment as Record<string, unknown>).status ?? 'cancelled');
    return { status: status === 'approved' ? 'falhou' : 'cancelada' };
  },

  verifyWebhookSignature(input: WebhookVerifyInput): boolean {
    const secret = process.env.MERCADOPAGO_WEBHOOK_SECRET ?? process.env.PAYMENTS_WEBHOOK_SECRET ?? '';
    const signature = (input.signature ?? '').trim();
    if (!secret || !signature) return false;

    const parts = Object.fromEntries(
      signature.split(',').map((part) => {
        const eq = part.indexOf('=');
        if (eq === -1) return [part.trim(), ''] as const;
        return [part.slice(0, eq).trim(), part.slice(eq + 1).trim()] as const;
      }),
    );
    const ts = parts['ts'];
    const v1 = parts['v1'];
    if (!ts || !v1) return false;

    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum)) return false;
    const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
    if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) return false;

    const manifest = `id:${input.dataId ?? ''};request-id:${input.requestId ?? ''};ts:${ts};`;
    const expected = createHmac('sha256', secret).update(manifest).digest('hex');
    const a = Buffer.from(v1, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  },

  parseWebhookEvent(rawBody: string, ctx?: { requestId?: string | null; dataId?: string | null }): ParsedWebhookEvent | null {
    let body: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(rawBody);
      if (typeof parsed === 'object' && parsed !== null) body = parsed as Record<string, unknown>;
    } catch {
      return null;
    }
    if (!body) return null;
    if (String(body.type ?? '') !== 'payment') return null;

    const dataId = String(ctx?.dataId ?? (body.data as Record<string, unknown> | undefined)?.id ?? '');
    if (!dataId) return null;
    const kind = mapMpActionToKind(String(body.action ?? ''));
    if (!kind) return null;

    const paidAt = body.date_created ? new Date(String(body.date_created)).toISOString() : new Date().toISOString();
    return {
      providerEventId: `mp_${dataId}_${String(body.action ?? 'unknown').replace(/[^a-z0-9]+/gi, '_')}`,
      providerRef: dataId,
      kind,
      paidAt,
    };
  },
};
