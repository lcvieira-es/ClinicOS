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
  provider_message_id: string | null;
}

/** Lista notificacoes pendentes (contexto de plataforma/cron). Legado/compat. */
export async function listPendingNotifications(
  limit = 20,
): Promise<PendingNotification[]> {
  return trustedQuery<PendingNotification>(
    `select l.id, l.clinic_id::text as clinic_id, l.patient_id::text as patient_id,
            l.phone_e164, l.body, l.template_key, l.language_code, l.attempts,
            l.provider_message_id,
            s.access_token_ref, s.phone_number_id, coalesce(s.api_version, 'v25.0') as api_version
       from queue_notification_logs l
       left join queue_notification_settings s
         on s.clinic_id = l.clinic_id and s.unit_id is null
      where l.status = 'pending' and l.attempts < 5
      order by l.created_at
      limit $1`,
    [limit],
  );
}

/**
 * Claim atomico de notificacoes pendentes para evitar processamento duplicado
 * por workers concorrentes. Marca como 'processing' e retorna os registros.
 */
export async function claimPendingNotifications(
  limit = 20,
): Promise<PendingNotification[]> {
  return trustedQuery<PendingNotification>(
    `with picked as (
       select l.id
         from queue_notification_logs l
        where (l.status = 'pending' or (l.status = 'queued' and l.updated_at < now() - interval '10 minutes')) and l.attempts < 5
        order by l.created_at
        for update skip locked
        limit $1
     ), claimed as (
       update queue_notification_logs l
          set status = 'queued',
              attempts = attempts + 1,
              updated_at = now()
         from picked
        where l.id = picked.id
       returning l.id, l.clinic_id, l.patient_id, l.phone_e164, l.body,
                 l.template_key, l.language_code, l.attempts, l.provider_message_id
     )
     select c.id, c.clinic_id::text as clinic_id, c.patient_id::text as patient_id,
            c.phone_e164, c.body, c.template_key, c.language_code, c.attempts,
            c.provider_message_id,
            s.access_token_ref, s.phone_number_id, coalesce(s.api_version, 'v21.0') as api_version
       from claimed c
       left join queue_notification_settings s
         on s.clinic_id = c.clinic_id and s.unit_id is null
      order by c.id`,
    [limit],
  );
}

function envRef(name: string | null): string {
  if (!name) return '';
  return process.env[name] ?? '';
}

function messagePayload(item: PendingNotification) {
  if (item.template_key) {
    return {
      messaging_product: 'whatsapp',
      to: item.phone_e164,
      type: 'template',
      template: {
        name: item.template_key,
        language: { code: (item.language_code ?? 'pt-BR').replace('-', '_') },
      },
    };
  }
  return {
    messaging_product: 'whatsapp',
    to: item.phone_e164,
    type: 'text',
    text: { preview_url: false, body: item.body },
  };
}

async function sendViaIntegration(item: PendingNotification): Promise<{
  ok: boolean;
  messageId?: string;
  error?: string;
  integrationId?: string;
} | null> {
  // Tenta integração oficial cadastrada para a clínica (modelo novo).
  try {
    const rows = await trustedQuery<{
      id: string;
      phone_number_id: string;
      access_token_encrypted: string;
    }>(
      `select id, phone_number_id, access_token_encrypted
         from whatsapp_integrations
        where clinic_id = $1::uuid and is_active = true
        order by updated_at desc
        limit 1`,
      [item.clinic_id],
    );
    const integration = rows[0];
    if (!integration) return null;

    // Descriptografa somente no momento do envio.
    const { decryptSecret } = await import('@/lib/whatsapp/crypto');
    const token = decryptSecret(integration.access_token_encrypted);
    const version = process.env.META_GRAPH_API_VERSION?.trim() || item.api_version || 'v25.0';
    const response = await fetch(
      `https://graph.facebook.com/${version}/${encodeURIComponent(integration.phone_number_id)}/messages`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messagePayload(item)),
        signal: AbortSignal.timeout(15_000),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      messages?: Array<{ id?: string }>;
      error?: { message?: string; code?: number };
    };
    if (!response.ok || !data.messages?.[0]?.id) {
      return {
        ok: false,
        error: data.error?.message ?? `HTTP ${response.status}`,
        integrationId: integration.id,
      };
    }
    return { ok: true, messageId: data.messages[0].id, integrationId: integration.id };
  } catch (error) {
    // Se não houver chave de criptografia configurada ou falhar, cai para legado.
    const msg = error instanceof Error ? error.message : 'falha na integracao';
    if (msg.includes('WHATSAPP_TOKEN_ENCRYPTION_KEY')) return null;
    return { ok: false, error: msg };
  }
}

/** Envia uma notificacao. Falhas sao registradas e devolvidas, nunca lancadas. */
export async function sendNotification(item: PendingNotification): Promise<{
  ok: boolean;
  messageId?: string;
  error?: string;
  integrationId?: string;
}> {
  // Idempotencia: se ja existe provider_message_id, nao reenviar (evita duplicata apos falha pos-aceite).
  if (item.provider_message_id) {
    return { ok: true, messageId: item.provider_message_id };
  }
  // 1) Preferir integração oficial por clínica (novo modelo).
  const viaIntegration = await sendViaIntegration(item);
  if (viaIntegration) return viaIntegration;

  // 2) Fallback legado: credenciais por referência de env (compatibilidade).
  const token = envRef(item.access_token_ref);
  const phoneNumberId = envRef(item.phone_number_id);
  if (!token || !phoneNumberId) {
    return { ok: false, error: 'credenciais WhatsApp nao configuradas' };
  }
  try {
    const version = item.api_version || process.env.META_GRAPH_API_VERSION?.trim() || 'v25.0';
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
  result: { ok: boolean; messageId?: string; error?: string; integrationId?: string },
): Promise<void> {
  await trustedQuery(
    `update queue_notification_logs
        set status = case when $2 then 'sent' else 'failed' end,
            provider_message_id = coalesce($3, provider_message_id),
            error = $4,
            integration_id = coalesce($5::uuid, integration_id),
            attempts = greatest(attempts, 1),
            updated_at = now()
      where id = $1::uuid`,
    [id, result.ok, result.messageId ?? null, result.error ?? null, result.integrationId ?? null],
  );
}

/** Verificacao de assinatura X-Hub-Signature-256 (HMAC SHA-256). */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Atualiza status de notificacao do Chamador.
 * Quando clinicId é informado, escopa a atualização (evita colisão global por provider id).
 */
export async function applyWebhookStatus(
  providerMessageId: string,
  status: string,
  clinicId?: string | null,
): Promise<void> {
  const allowed = ['sent', 'delivered', 'read', 'failed'];
  if (!allowed.includes(status)) return;
  if (clinicId) {
    await trustedQuery(
      `update queue_notification_logs
          set status = case
                when $2 = 'failed' then 'failed'
                when status = 'read' then status
                when status = 'delivered' and $2 = 'sent' then status
                else $2
              end,
              updated_at = now()
        where provider_message_id = $1 and clinic_id = $3::uuid`,
      [providerMessageId, status, clinicId],
    );
    return;
  }
  await trustedQuery(
    `update queue_notification_logs
        set status = case
              when $2 = 'failed' then 'failed'
              when status = 'read' then status
              when status = 'delivered' and $2 = 'sent' then status
              else $2
            end,
            updated_at = now()
      where provider_message_id = $1`,
    [providerMessageId, status],
  );
}


