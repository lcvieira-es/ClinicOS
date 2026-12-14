import "server-only";

import { trustedQuery } from "@/lib/db";

export interface WhatsappRetentionResult {
  clinicId: string;
  webhookPayloadsMinimized: number;
  webhookEventsDeleted: number;
}

function retentionDays(): number {
  const raw = Number(process.env.WHATSAPP_WEBHOOK_PAYLOAD_RETENTION_DAYS ?? 30);
  if (!Number.isFinite(raw) || raw < 7) return 30;
  return Math.floor(raw);
}

/**
 * Minimiza payloads antigos de webhook (LGPD) preservando trilha de auditoria.
 * Nao remove historico de mensagens operacionais.
 * Sempre escopado por clinic_id.
 */
export async function minimizeWhatsappWebhookPayloads(params: {
  clinicId: string;
  olderThanDays?: number;
}): Promise<number> {
  const days = Math.max(7, Math.floor(params.olderThanDays ?? retentionDays()));
  const rows = await trustedQuery<{ id: string }>(
    `update whatsapp_webhook_events
        set payload = '{}'::jsonb
      where clinic_id = $1::uuid
        and created_at < now() - make_interval(days => $2)
        and payload <> '{}'::jsonb
      returning id`,
    [params.clinicId, days],
  );
  return rows.length;
}

/**
 * Expurga eventos de webhook antigos ja processados/ignorados, preservando mensagens.
 * Use apenas com regra de retencao definida.
 */
export async function purgeOldWhatsappWebhookEvents(params: {
  clinicId: string;
  olderThanDays?: number;
}): Promise<number> {
  const days = Math.max(30, Math.floor(params.olderThanDays ?? retentionDays()));
  const rows = await trustedQuery<{ id: string }>(
    `delete from whatsapp_webhook_events
      where clinic_id = $1::uuid
        and created_at < now() - make_interval(days => $2)
        and status in ('processed', 'ignored')
      returning id`,
    [params.clinicId, days],
  );
  return rows.length;
}
