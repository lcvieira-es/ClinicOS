import { NextResponse } from 'next/server';
import { trustedQuery } from '@/lib/db';
import {
  applyWebhookStatus,
  verifyWebhookSignature,
} from '@/lib/chamador/notifications';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function secretCandidates(): string[] {
  const refs = (process.env.WHATSAPP_APP_SECRET_REF ?? 'WHATSAPP_APP_SECRET')
    .split(',').map((s) => s.trim()).filter(Boolean);
  return refs.map((ref) => process.env[ref] ?? '').filter(Boolean);
}

/** Verificação do webhook da WhatsApp Cloud API. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge') ?? '';
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (mode === 'subscribe' && expected && token === expected) {
    return new Response(challenge, { status: 200 });
  }
  return NextResponse.json({ error: 'forbidden' }, { status: 403 });
}

/** Atualização de status das mensagens enviadas. */
export async function POST(request: Request) {
  const raw = await request.text();
  const signature = request.headers.get('x-hub-signature-256');
  const secrets = secretCandidates();
  const valid = secrets.some((secret) => verifyWebhookSignature(raw, signature, secret));
  if (!valid) return NextResponse.json({ error: 'invalid signature' }, { status: 401 });

  try {
    const payload = JSON.parse(raw) as {
      entry?: Array<{ changes?: Array<{ value?: {
        statuses?: Array<{ id?: string; status?: string }>;
      } }> }>;
    };
    let updated = 0;
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const status of change.value?.statuses ?? []) {
          if (status.id && status.status) {
            await applyWebhookStatus(status.id, status.status);
            updated += 1;
          }
        }
      }
    }
    return NextResponse.json({ ok: true, updated });
  } catch {
    return NextResponse.json({ error: 'invalid payload' }, { status: 400 });
  }
}

/** Diagnóstico: quantos registros aguardam envio. */
export async function HEAD() {
  const rows = await trustedQuery<{ total: number }>(
    `select count(*)::int as total from queue_notification_logs where status='pending'`,
  );
  return new Response(null, {
    status: 200,
    headers: { 'X-Pending': String(rows[0]?.total ?? 0) },
  });
}
