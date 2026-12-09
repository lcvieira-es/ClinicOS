import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import type {
  CancelChargeResult,
  ChargeEventKind,
  CreateChargeInput,
  CreateChargeResult,
  ParsedWebhookEvent,
  PaymentProvider,
} from './provider';

/** Taxas do provedor mock (mesma régua de mercado, para simulação fiel). */
const PIX_FEE_PERCENT = 1;
const CARD_FEE_PERCENT = 3.49;
const CARD_FEE_FIXED = 0.39;
const CHARGE_TTL_MINUTES = 30;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function mockFeeFor(method: 'pix' | 'cartao_credito', amount: number): number {
  if (method === 'pix') return round2((amount * PIX_FEE_PERCENT) / 100);
  return round2((amount * CARD_FEE_PERCENT) / 100 + CARD_FEE_FIXED);
}

export function mockFeeHint(method: 'pix' | 'cartao_credito'): string {
  return method === 'pix'
    ? `Pix: ${PIX_FEE_PERCENT}% por transação`
    : `Cartão: ${String(CARD_FEE_PERCENT).replace('.', ',')}% + R$ ${CARD_FEE_FIXED.toFixed(2).replace('.', ',')}`;
}

/** CRC16-CCITT (FALSE) — exigido pelo padrão EMV do BR Code. */
function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

/**
 * Payload EMV do BR Code Pix (formato real, chave simulada — não cobrável).
 * Estrutura: 00 Payload Format, 26 Merchant Account (GUI + chave), 52 MCC,
 * 53 Moeda (986=BRL), 54 Valor, 58 País, 59 Nome, 60 Cidade, 62 Aux, 63 CRC.
 */
export function mockPixPayload(chargeId: string, amount: number): string {
  const merchantAccount = tlv('00', 'BR.GOV.BCB.PIX') + tlv('01', `mock-${chargeId}`);
  const body =
    tlv('00', '01') +
    tlv('26', merchantAccount) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', amount.toFixed(2)) +
    tlv('58', 'BR') +
    tlv('59', 'ClinicOS') +
    tlv('60', 'SAO PAULO') +
    tlv('62', tlv('05', chargeId.slice(0, 8))) +
    '6304';
  return body + crc16(body);
}

function webhookSecret(): string {
  return process.env.PAYMENTS_WEBHOOK_SECRET || 'clinicos-mock-webhook-secret';
}

/** Assina um corpo de webhook (ex.: para testes manuais com curl). */
export function signMockWebhook(rawBody: string): string {
  return createHmac('sha256', webhookSecret()).update(rawBody).digest('hex');
}

const EVENT_KINDS: ChargeEventKind[] = ['paid', 'refunded', 'failed', 'expired', 'cancelled'];

function normalizeKind(value: unknown): ChargeEventKind | null {
  const raw = String(value ?? '').trim().toLowerCase();
  // Aceita tanto "paid" quanto alias estilo "payment.paid".
  const tail = raw.includes('.') ? raw.slice(raw.lastIndexOf('.') + 1) : raw;
  return (EVENT_KINDS as string[]).includes(tail) ? (tail as ChargeEventKind) : null;
}

export const mockPaymentProvider: PaymentProvider = {
  name: 'mock',

  async createCharge(input: CreateChargeInput): Promise<CreateChargeResult> {
    const feeAmount = mockFeeFor(input.method, input.amount);
    const basePayload: Record<string, unknown> = {
      mock: true,
      charge_id: input.chargeId,
      description: input.description,
    };

    if (input.method === 'pix') {
      const qrCodeText = mockPixPayload(input.chargeId, input.amount);
      const qrDataUrl = await QRCode.toDataURL(qrCodeText, {
        margin: 0,
        width: 320,
        color: { dark: '#093D69FF', light: '#FFFFFFFF' },
      });
      return {
        providerRef: `mock_${input.chargeId}`,
        status: 'pendente',
        qrCodeText,
        expiresAt: new Date(Date.now() + CHARGE_TTL_MINUTES * 60_000).toISOString(),
        feeAmount,
        providerPayload: {
          ...basePayload,
          qr_data_url: qrDataUrl,
          ttl_minutes: CHARGE_TTL_MINUTES,
        },
      };
    }

    // Cartão: checkout transparente (tokenização) — fica "processando" até
    // a confirmação chegar pelo webhook, igual a um provedor real.
    return {
      providerRef: `mock_${input.chargeId}`,
      status: 'processando',
      qrCodeText: null,
      expiresAt: null,
      feeAmount,
      providerPayload: {
        ...basePayload,
        mode: 'card_tokenization',
        hint: 'Simule a confirmação do cartão pela página da cobrança.',
      },
    };
  },

  async cancelCharge(): Promise<CancelChargeResult> {
    // Mock sempre aprova o cancelamento; a transição de estado é validada
    // pela camada de serviço (somente pendente/processando podem cancelar).
    return { status: 'cancelada' };
  },

  verifyWebhookSignature(rawBody: string, signature: string | null): boolean {
    if (!signature) return false;
    const expected = signMockWebhook(rawBody);
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(signature.trim(), 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  },

  parseWebhookEvent(rawBody: string): ParsedWebhookEvent | null {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return null;
    }
    if (typeof parsed !== 'object' || parsed === null) return null;
    const body = parsed as Record<string, unknown>;

    const providerEventId = String(body.event_id ?? body.id ?? '').trim();
    const kind = normalizeKind(body.type ?? body.event);
    if (!providerEventId || !kind) return null;

    const paidAtRaw = body.paid_at == null ? null : String(body.paid_at);
    const paidAt = paidAtRaw && !Number.isNaN(Date.parse(paidAtRaw)) ? new Date(paidAtRaw).toISOString() : null;

    return {
      providerEventId,
      providerRef: body.provider_ref == null ? null : String(body.provider_ref),
      kind,
      paidAt,
    };
  },
};
