import 'server-only';

import { createHmac, timingSafeEqual } from 'node:crypto';
import { trustedQuery } from '@/lib/db';

export interface PendingNotification {
  id: string;
  clinic_id: string;
  patient_id: string | null;
  phone_e164: string;
  body: string;
  template_key: string | null;
  language_code: string | null;
  attempts: number;
  access_token_ref: string | null;
  phone_number_id: string | null;
  api_version: string;
}

/** Lista notificações pendentes (contexto de plataforma/cron). */
export async function listPendingNotifications(
  limit = 20,
): Promise<PendingNotification[]> {
  return trustedQuery<PendingNotification>(
    `select l.id, l.clinic_id::text as clinic_id, l.patient_id::text as patient_id,
            l.phone_e164, l.body, l.template_key, l.language_code, l.attempts,
            s.access_token_ref, s.phone_number_id, s.api_version
       from queue_notification_logs l
       join queue_notification_settings s
         on s.clinic_id = l.clinic_id and s.unit_id is null
      where l.status = 'pending' and l.attempts < 5
      order by l.created_at
      limit $1`,
    [limit],
  );
}

function envRef(name: string | null): string {
  if (!name) return '';
  return process.env[name] ?? '';
}

function messagePayload(item: PendingNotification) {
  const base: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    to: item.phone_e164,
    type: 'text',
    text: { preview_url: false, body: item.body },
  };
  if (item.template_key) {
    return {
      messaging_product: 'whatsapp',
      to: item.phone_e164,
      type: 'template',
      template: {
        name: item.template_key,
        language: { code: (item.language_code ?? 'pt-BR').split('-')[0] },
      },
    };
  }
  return base;
}

/** Envia uma notificação. Falhas são registradas e devolvidas, nunca lançadas. */
export async function sendNotification(item: PendingNotification): Promise<{
  ok: boolean;
  messageId?: string;
  error?: string;
}> {
  const token = envRef(item.access_token_ref);
  const phoneNumberId = envRef(item.phone_number_id);
  if (!token || !phoneNumberId) {
    return { ok: false, error: 'credenciais WhatsApp não configuradas' };
  }
  try {
    const version = item.api_version || 'v21.0';
    const response = await fetch(
      `https://graph.facebook.com/${version}/${phoneNumberId}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messagePayload(item)),
        signal: AbortSignal.timeout(10_000),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string };
    };
    if (!response.ok || !data.messages?.[0]?.id) {
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${response.status}`,
      };
    }
    return { ok: true, messageId: data.messages[0].id };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'falha no envio',
    };
  }
}

export async function markNotificationResult(
  id: string,
  result: { ok: boolean; messageId?: string; error?: string },
): Promise<void> {
  await trustedQuery(
    `update queue_notification_logs
        set status = case when $2 then 'sent' else 'failed' end,
            provider_message_id = coalesce($3, provider_message_id),
            error = $4,
            attempts = attempts + 1,
            updated_at = now()
      where id = $1::uuid`,
    [id, result.ok, result.messageId ?? null, result.error ?? null],
  );
}

/** Verificação de assinatura X-Hub-Signature-256 (HMAC SHA-256). */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function applyWebhookStatus(
  providerMessageId: string,
  status: string,
): Promise<void> {
  const allowed = ['sent', 'delivered', 'read', 'failed'];
  if (!allowed.includes(status)) return;
  await trustedQuery(
    `update queue_notification_logs
        set status = $2, updated_at = now()
      where provider_message_id = $1`,
    [providerMessageId, status],
  );
}
