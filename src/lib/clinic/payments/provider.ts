import 'server-only';
import { mockPaymentProvider } from './mock';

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

/**
 * Contrato plugável de provedor de pagamento. Novos provedores reais
 * (Mercado Pago, Pagar.me, Stripe…) implementam esta interface e são
 * registrados no factory `getPaymentProvider` sem tocar no restante do módulo.
 */
export interface PaymentProvider {
  readonly name: string;
  createCharge(input: CreateChargeInput): Promise<CreateChargeResult>;
  cancelCharge(providerRef: string): Promise<CancelChargeResult>;
  /** Verificação HMAC-SHA256 do corpo bruto da requisição. */
  verifyWebhookSignature(rawBody: string, signature: string | null): boolean;
  /** Converte o corpo do webhook num evento normalizado (ou null se inválido). */
  parseWebhookEvent(rawBody: string): ParsedWebhookEvent | null;
}

const registry: Record<string, PaymentProvider> = {
  mock: mockPaymentProvider,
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
