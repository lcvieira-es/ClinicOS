import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { verifyWebhookSignature } from '@/lib/whatsapp/signature';
import { processWebhookPayload } from '@/lib/whatsapp/webhook-service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function secretCandidates(): string[] {
  const candidates = [
    process.env.META_APP_SECRET,
    // Compat legado: WHATSAPP_APP_SECRET_REF pode apontar para nome(s) de env.
    ...(process.env.WHATSAPP_APP_SECRET_REF ?? 'WHATSAPP_APP_SECRET')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((ref) => process.env[ref]),
  ];
  return [...new Set(candidates.map((s) => (s ?? '').trim()).filter(Boolean))];
}

/** Verificacao do webhook da WhatsApp Cloud API (Meta). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge') ?? '';
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  const tokenOk = (() => {
    if (!expected || !token) return false;
    const a = Buffer.from(expected);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  })();
  if (mode === 'subscribe' && tokenOk) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return NextResponse.json({ error: 'forbidden' }, { status: 403 });
}

/** Recebe eventos da WhatsApp Cloud API. Valida assinatura antes de processar. */
const MAX_WEBHOOK_BYTES = 1024 * 1024; // 1 MB

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }
  const signature = request.headers.get('x-hub-signature-256');
  const secrets = secretCandidates();
  const valid = secrets.some((secret) => verifyWebhookSignature(raw, signature, secret));
  if (!valid) {
    return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 });
  }

  try {
    const result = await processWebhookPayload(payload);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    // Não vazar detalhes internos; log seguro sem payload sensível.
    console.error('[whatsapp-webhook] processing error', {
      error: error instanceof Error ? error.message : String(error),
    });
    // Retorna 500 para permitir retry da Meta; idempotencia por event_key evita duplicacao.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

