import "server-only";

import { trustedQuery } from "@/lib/db";
import { getActiveIntegrationByPhoneNumberId } from "./integration-service";
import { recordInboundMessage } from "./message-service";
import { normalizePhoneE164 } from "./phone-utils";
import type { NormalizedInboundMessage, NormalizedStatusUpdate, NormalizedWebhookEvent } from "./types";

function asObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function mapStatus(status: string): "sent" | "delivered" | "read" | "failed" | null {
  const s = status.toLowerCase();
  if (s === "sent" || s === "delivered" || s === "read" || s === "failed") return s;
  return null;
}

function extractBody(message: Record<string, unknown>): { type: NormalizedInboundMessage["type"]; body: string | null; mediaId?: string | null; mediaMimeType?: string | null; location?: NormalizedInboundMessage["location"] } {
  const type = String(message.type ?? "unknown");
  if (type === "text") {
    const text = asObject(message.text);
    return { type: "text", body: typeof text?.body === "string" ? text.body : null };
  }
  if (type === "image" || type === "audio" || type === "document" || type === "video" || type === "sticker") {
    const media = asObject(message[type]);
    const caption = typeof media?.caption === "string" ? media.caption : null;
    const id = typeof media?.id === "string" ? media.id : null;
    const mime = typeof media?.mime_type === "string" ? media.mime_type : null;
    return { type: type === "video" || type === "sticker" ? "unknown" : (type as "image" | "audio" | "document"), body: caption ?? `[${type}]`, mediaId: id, mediaMimeType: mime };
  }
  if (type === "location") {
    const loc = asObject(message.location);
    return {
      type: "location",
      body: [loc?.name, loc?.address].filter((v) => typeof v === "string" && v).join(" - ") || "[localizacao]",
      location: {
        latitude: typeof loc?.latitude === "number" ? loc.latitude : undefined,
        longitude: typeof loc?.longitude === "number" ? loc.longitude : undefined,
        name: typeof loc?.name === "string" ? loc.name : undefined,
        address: typeof loc?.address === "string" ? loc.address : undefined,
      },
    };
  }
  return { type: "unknown", body: `[${type}]` };
}

export function normalizeWebhookPayload(payload: unknown): NormalizedWebhookEvent[] {
  const root = asObject(payload);
  const events: NormalizedWebhookEvent[] = [];
  for (const entry of asArray(root?.entry)) {
    const entryObj = asObject(entry);
    for (const change of asArray(entryObj?.changes)) {
      const changeObj = asObject(change);
      const value = asObject(changeObj?.value);
      if (!value) continue;
      const metadata = asObject(value.metadata);
      const phoneNumberId = typeof metadata?.phone_number_id === "string" ? metadata.phone_number_id : null;
      const displayPhoneNumber = typeof metadata?.display_phone_number === "string" ? metadata.display_phone_number : null;

      const messages: NormalizedInboundMessage[] = [];
      for (const msg of asArray(value.messages)) {
        const m = asObject(msg);
        const id = typeof m?.id === "string" ? m.id : null;
        const from = typeof m?.from === "string" ? m.from : null;
        if (!id || !from || !phoneNumberId) continue;
        const content = extractBody(m as Record<string, unknown>);
        messages.push({
          providerMessageId: id,
          from,
          toPhoneNumberId: phoneNumberId,
          timestamp: typeof m?.timestamp === "string" ? m.timestamp : null,
          type: content.type,
          body: content.body,
          mediaId: content.mediaId ?? null,
          mediaMimeType: content.mediaMimeType ?? null,
          location: content.location ?? null,
          raw: msg,
        });
      }

      const statuses: NormalizedStatusUpdate[] = [];
      for (const st of asArray(value.statuses)) {
        const s = asObject(st);
        const id = typeof s?.id === "string" ? s.id : null;
        const status = mapStatus(typeof s?.status === "string" ? s.status : "");
        if (!id || !status) continue;
        const errors = asArray(s?.errors);
        const firstErr = asObject(errors[0]);
        statuses.push({
          providerMessageId: id,
          status,
          timestamp: typeof s?.timestamp === "string" ? s.timestamp : null,
          recipientId: typeof s?.recipient_id === "string" ? s.recipient_id : null,
          errorCode: firstErr?.code != null ? String(firstErr.code) : null,
          errorMessage: typeof firstErr?.title === "string" ? firstErr.title : (typeof firstErr?.message === "string" ? firstErr.message : null),
          raw: st,
        });
      }

      if (phoneNumberId || messages.length || statuses.length) {
        events.push({ phoneNumberId, displayPhoneNumber, messages, statuses });
      }
    }
  }
  return events;
}

async function claimWebhookEvent(input: {
  clinicId: string | null;
  integrationId: string | null;
  phoneNumberId: string | null;
  eventKey: string;
  eventType: string;
  providerObjectId?: string | null;
  payload: unknown;
}): Promise<boolean> {
  const rows = await trustedQuery<{ id: string }>(
    `insert into whatsapp_webhook_events
       (clinic_id, integration_id, phone_number_id, event_key, event_type, provider_object_id, payload, status)
     values ($1::uuid,$2::uuid,$3,$4,$5,$6,$7::jsonb,'received')
     on conflict (event_key) do update
       set status = 'received', error = null, processed_at = null,
           clinic_id = coalesce(excluded.clinic_id, whatsapp_webhook_events.clinic_id),
           integration_id = coalesce(excluded.integration_id, whatsapp_webhook_events.integration_id),
           payload = excluded.payload
     where whatsapp_webhook_events.status in ('failed','ignored')
     returning id`,
    [
      input.clinicId,
      input.integrationId,
      input.phoneNumberId,
      input.eventKey,
      input.eventType,
      input.providerObjectId ?? null,
      JSON.stringify(input.payload ?? {}),
    ],
  );
  return rows.length > 0;
}

async function markEvent(eventKey: string, status: "processed" | "ignored" | "failed", error?: string | null) {
  await trustedQuery(
    `update whatsapp_webhook_events
        set status = $2, error = $3, processed_at = now()
      where event_key = $1`,
    [eventKey, status, error ?? null],
  ).catch(() => {});
}

function statusRank(status: string): number {
  // Monotonic progression: pending/enviada < entregue < lida. failed is terminal-side state.
  switch (status) {
    case 'pendente': return 0;
    case 'enviada':
    case 'sent': return 1;
    case 'entregue':
    case 'delivered': return 2;
    case 'lida':
    case 'read': return 3;
    case 'erro':
    case 'failed': return 99;
    default: return -1;
  }
}

async function applyStatusScoped(input: {
  clinicId: string;
  providerMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  errorCode?: string | null;
  errorMessage?: string | null;
}): Promise<number> {
  const next = mapDbStatus(input.status);
  // Atualiza whatsapp_messages da clinica (escopo tenant) sem downgrade de status.
  const msgRows = await trustedQuery<{ id: string }>(
    `update whatsapp_messages
        set status = case
              when $3::whatsapp_status = 'erro' then 'erro'::whatsapp_status
              when status = 'lida' then status
              when status = 'entregue' and $3::whatsapp_status = 'enviada' then status
              else $3::whatsapp_status
            end,
            sent_at = case when $3 = 'enviada' then coalesce(sent_at, now()) else sent_at end,
            delivered_at = case when $3 = 'entregue' then coalesce(delivered_at, now()) else delivered_at end,
            read_at = case when $3 = 'lida' then coalesce(read_at, now()) else read_at end,
            failed_at = case when $3 = 'erro' then coalesce(failed_at, now()) else failed_at end,
            error_code = coalesce($4, error_code),
            error_message = coalesce($5, error_message)
      where clinic_id = $1::uuid and external_id = $2
      returning id`,
    [input.clinicId, input.providerMessageId, next, input.errorCode ?? null, input.errorMessage ?? null],
  );

  // Compatibilidade: atualiza fila do Chamador (escopo por clinic_id) sem downgrade.
  await trustedQuery(
    `update queue_notification_logs
        set status = case
              when $3 = 'failed' then 'failed'
              when status = 'read' then status
              when status = 'delivered' and $3 = 'sent' then status
              else $3
            end,
            updated_at = now(),
            error = coalesce($4, error)
      where clinic_id = $1::uuid and provider_message_id = $2`,
    [input.clinicId, input.providerMessageId, input.status, input.errorMessage ?? null],
  ).catch(() => {});

  return msgRows.length;
}

function mapDbStatus(status: "sent" | "delivered" | "read" | "failed"): "enviada" | "entregue" | "lida" | "erro" {
  if (status === "sent") return "enviada";
  if (status === "delivered") return "entregue";
  if (status === "read") return "lida";
  return "erro";
}

export async function processWebhookPayload(payload: unknown): Promise<{
  received: number;
  processed: number;
  duplicated: number;
  ignored: number;
}> {
  const events = normalizeWebhookPayload(payload);
  let received = 0;
  let processed = 0;
  let duplicated = 0;
  let ignored = 0;

  for (const event of events) {
    if (!event.phoneNumberId) {
      ignored += 1;
      continue;
    }
    const integration = await getActiveIntegrationByPhoneNumberId(event.phoneNumberId);
    if (!integration) {
      console.warn("[whatsapp-webhook] phone_number_id sem integracao ativa", { phoneNumberId: event.phoneNumberId });
      // Ainda registra evento para auditoria/dedupe básica por chave, sem clinic.
      for (const msg of event.messages) {
        received += 1;
        const key = `${event.phoneNumberId}:msg:${msg.providerMessageId}`;
        const claimed = await claimWebhookEvent({ clinicId: null, integrationId: null, phoneNumberId: event.phoneNumberId, eventKey: key, eventType: "message", providerObjectId: msg.providerMessageId, payload: msg.raw });
        if (!claimed) duplicated += 1; else { await markEvent(key, "ignored", "integration_not_found"); ignored += 1; }
      }
      for (const st of event.statuses) {
        received += 1;
        const key = `${event.phoneNumberId}:status:${st.providerMessageId}:${st.status}:${st.timestamp ?? ""}`;
        const claimed = await claimWebhookEvent({ clinicId: null, integrationId: null, phoneNumberId: event.phoneNumberId, eventKey: key, eventType: "status", providerObjectId: st.providerMessageId, payload: st.raw });
        if (!claimed) duplicated += 1; else { await markEvent(key, "ignored", "integration_not_found"); ignored += 1; }
      }
      continue;
    }

    for (const msg of event.messages) {
      received += 1;
      const key = `${integration.phone_number_id}:msg:${msg.providerMessageId}`;
      const claimed = await claimWebhookEvent({
        clinicId: integration.clinic_id,
        integrationId: integration.id,
        phoneNumberId: integration.phone_number_id,
        eventKey: key,
        eventType: "message",
        providerObjectId: msg.providerMessageId,
        payload: msg.raw,
      });
      if (!claimed) { duplicated += 1; continue; }
      const saved = await recordInboundMessage({
        clinicId: integration.clinic_id,
        integrationId: integration.id,
        from: normalizePhoneE164(msg.from) ?? msg.from,
        toPhoneNumberId: integration.phone_number_id,
        externalId: msg.providerMessageId,
        messageType: msg.type,
        body: msg.body,
      });
      if (saved) {
        await markEvent(key, "processed");
        processed += 1;
      } else {
        // Falha real de persistencia: marcar failed e propagar erro para a Meta tentar retry.
        // O claim permite reclaim apenas para failed/ignored; nao ha duplicacao porque o insert e idempotente.
        await markEvent(key, "failed", "persist_failed");
        throw new Error("whatsapp_webhook_inbound_persist_failed");
      }
    }

    for (const st of event.statuses) {
      received += 1;
      const key = `${integration.phone_number_id}:status:${st.providerMessageId}:${st.status}:${st.timestamp ?? ""}`;
      const claimed = await claimWebhookEvent({
        clinicId: integration.clinic_id,
        integrationId: integration.id,
        phoneNumberId: integration.phone_number_id,
        eventKey: key,
        eventType: "status",
        providerObjectId: st.providerMessageId,
        payload: st.raw,
      });
      if (!claimed) { duplicated += 1; continue; }
      const updated = await applyStatusScoped({
        clinicId: integration.clinic_id,
        providerMessageId: st.providerMessageId,
        status: st.status,
        errorCode: st.errorCode ?? null,
        errorMessage: st.errorMessage ?? null,
      });
      if (updated > 0) {
        await markEvent(key, "processed");
        processed += 1;
        continue;
      }

      // Nenhuma mensagem alvo atualizada: diferenciar inconsistencia para nao marcar sucesso falso.
      const exists = await trustedQuery<{ id: string }>(
        `select id from whatsapp_messages where clinic_id = $1::uuid and external_id = $2 limit 1`,
        [integration.clinic_id, st.providerMessageId],
      );
      if (exists.length === 0) {
        // Mensagem ainda nao sincronizada (fora de ordem) ou inexistente: falhar para permitir retry da Meta.
        await markEvent(key, "failed", "target_message_not_found");
        throw new Error("whatsapp_webhook_status_target_not_found");
      }

      // Mensagem existe mas update nao afetou linhas (caso inesperado): falhar para retry seguro.
      await markEvent(key, "failed", "status_update_not_applied");
      throw new Error("whatsapp_webhook_status_not_applied");
    }
  }

  return { received, processed, duplicated, ignored };
}



