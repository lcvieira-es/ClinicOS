import { NextResponse } from 'next/server';
import { withTrustedTransaction } from '@/lib/db';
import { applyChargeEvent } from '@/lib/clinic/payments';
import { getPaymentProvider } from '@/lib/clinic/payments/provider';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Webhook do gateway de pagamento (sem sessão/cookie): valida a assinatura
 * HMAC do provedor, normaliza o evento e aplica idempotentemente na mesma
 * transação (evento → status → baixa do título → taxa).
 */
export async function POST(
  request: Request,
  ctx: { params: Promise<{ provider: string }> },
) {
  const { provider: providerParam } = await ctx.params;

  let provider;
  try {
    provider = getPaymentProvider(providerParam);
  } catch {
    return NextResponse.json({ error: 'Provedor desconhecido.' }, { status: 404 });
  }

  const rawBody = await request.text();
  const url = new URL(request.url);
  const signature = request.headers.get('x-signature') ?? request.headers.get('x-clinicos-signature');
  const requestId = request.headers.get('x-request-id');
  const dataId = url.searchParams.get('data.id');
  if (!provider.verifyWebhookSignature({ rawBody, signature, requestId, dataId })) {
    // Falha de assinatura: registra para monitoramento e responde genérico.
    console.warn(`[ClinicOS][PAYMENTS_WEBHOOK] invalid_signature provider=${provider.name}`);
    return NextResponse.json({ error: 'Assinatura inválida.' }, { status: 401 });
  }

  const event = provider.parseWebhookEvent(rawBody, { requestId, dataId });
  if (!event) {
    console.warn(`[ClinicOS][PAYMENTS_WEBHOOK] unparseable_event provider=${provider.name}`);
    return NextResponse.json({ error: 'Evento inválido.' }, { status: 400 });
  }

  try {
    const outcome = await withTrustedTransaction((tx) =>
      applyChargeEvent(tx, { provider: provider.name, ...event }),
    );
    console.info(`[ClinicOS][PAYMENTS_WEBHOOK] processed provider=${provider.name} event=${event.providerEventId} outcome=${outcome}`);
    return NextResponse.json({ received: true, outcome });
  } catch (error) {
    console.error('[ClinicOS][PAYMENTS_WEBHOOK]', String(error));
    return NextResponse.json({ error: 'Falha ao processar o evento.' }, { status: 500 });
  }
}
