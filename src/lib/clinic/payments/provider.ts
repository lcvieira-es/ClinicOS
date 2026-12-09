import 'server-only';
import { mockPaymentProvider } from './mock';
import { mercadoPagoProvider } from './mercadopago';

/** Métodos de cobrança suportados pela camada de gateway. */
export type ChargeMethod = 'pix' | 'cartao_credito';

/** Eventos que um provedor pode notificar sobre uma cobrança. */
export type ChargeEventKind = 'paid' | 'refunded' | 'failed' | 'expired' | 'cancelled';

export interface CreateChargeInput {
  /** Id local da cobrança — o provedor pode usá-lo como referência/idempotência. */
  chargeId: string;
  amount: number;
  method: ChargeMethod;
  description: string;
  idempotencyKey: string | null;
  /** E-mail do comprador (obrigatório para Pix no Mercado Pago). */
  payerEmail?: string | null;
  /** Token de cartão (Mercado Pago Secure Fields / Brick) para cartão. */
  token?: string | null;
  /** Identificador do meio de pagamento de cartão (ex.: visa). */
  paymentMethodId?: string | null;
}

export interface CreateChargeResult {
  providerRef: string;
  status: 'pendente' | 'processando' | 'paga';
  /** Texto BR Code/EMV (Pix) para renderizar o QR Code. */
  qrCodeText: string | null;
  expiresAt: string | null;
  feeAmount: number;
  providerPayload: Record<string, unknown> | null;
}

export interface CancelChargeResult {
  status: 'cancelada' | 'falhou';
}

export interface ParsedWebhookEvent {
  providerEventId: string;
  providerRef: string | null;
  kind: ChargeEventKind;
  paidAt: string | null;
}

export interface WebhookVerifyInput {
  rawBody: string;
  signature: string | null;
  requestId?: string | null;
  dataId?: string | null;
}

export interface PaymentProvider {
  readonly name: string;
  createCharge(input: CreateChargeInput): Promise<CreateChargeResult>;
  cancelCharge(providerRef: string): Promise<CancelChargeResult>;
  /** Verificação de assinatura do provedor. */
  verifyWebhookSignature(input: WebhookVerifyInput): boolean;
  /** Converte o corpo do webhook num evento normalizado (ou null se inválido). */
  parseWebhookEvent(
    rawBody: string,
    ctx?: { requestId?: string | null; dataId?: string | null },
  ): ParsedWebhookEvent | null;
}

const registry: Record<string, PaymentProvider> = {
  mock: mockPaymentProvider,
  mercadopago: mercadoPagoProvider,
};

/** Provedor ativo: `PAYMENTS_PROVIDER` (default `mock` enquanto não há chaves reais). */
export function getPaymentProvider(name?: string | null): PaymentProvider {
  const key = (name ?? process.env.PAYMENTS_PROVIDER ?? 'mock').trim().toLowerCase();
  const provider = registry[key];
  if (!provider) {
    throw new Error(`Provedor de pagamento não suportado: ${key}`);
  }
  return provider;
}

export function isMockProvider(name?: string | null): boolean {
  const key = (name ?? process.env.PAYMENTS_PROVIDER ?? 'mock').trim().toLowerCase();
  return key === 'mock';
}

export function supportedPaymentProviders(): string[] {
  return Object.keys(registry);
}
