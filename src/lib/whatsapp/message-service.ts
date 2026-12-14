import "server-only";

import { trustedQuery } from "@/lib/db";
import { decryptIntegrationToken, getActiveIntegrationForClinicInternal } from "./integration-service";
import { sendTextMessage, sendTemplateMessage } from "./meta-client";
import { normalizePhoneE164 } from "./phone-utils";
import type { SendResult, WhatsAppIntegration, WhatsAppStatus } from "./types";

interface MessageRow {
  id: string;
  status: WhatsAppStatus;
  external_id: string | null;
}

function mapStatus(ok: boolean): WhatsAppStatus {
  return ok ? "enviada" : "erro";
}

async function hasOpenServiceWindow(clinicId: string, phoneE164: string): Promise<boolean> {
  const rows = await trustedQuery<{ ok: number }>(
    `select 1 as ok
       from whatsapp_messages
      where clinic_id = $1::uuid
        and direction = 'recebida'
        and sender_phone = $2
        and created_at >= now() - interval '24 hours'
      limit 1`,
    [clinicId, phoneE164],
  );
  return rows.length > 0;
}

async function findRecentDuplicate(clinicId: string, idempotencyKey: string): Promise<MessageRow | null> {
  const rows = await trustedQuery<MessageRow>(
    `select id, status::text as status, external_id
       from whatsapp_messages
      where clinic_id = $1::uuid and idempotency_key = $2
      order by created_at desc
      limit 1`,
    [clinicId, idempotencyKey],
  );
  return rows[0] ?? null;
}

async function logMessage(params: {
  clinicId: string;
  integrationId?: string | null;
  patientId?: string | null;
  appointmentId?: string | null;
  userId?: string | null;
  direction: "enviada" | "recebida";
  body: string;
  templateKey?: string | null;
  status: WhatsAppStatus;
  externalId?: string | null;
  errorMessage?: string | null;
  errorCode?: string | null;
  messageType?: string | null;
  senderPhone?: string | null;
  recipientPhone?: string | null;
  idempotencyKey?: string | null;
}): Promise<{ id: string; duplicate: boolean }> {
  // Registro usa trustedQuery para funcionar tanto em contexto tenant quanto webhook/worker,
  // mas SEMPRE com clinic_id explícito.
  const rows = await trustedQuery<{ id: string }>(
    `insert into whatsapp_messages
       (clinic_id, integration_id, patient_id, appointment_id, user_id, direction, template_key, body,
        status, external_id, error_message, error_code, message_type, sender_phone, recipient_phone, idempotency_key, sent_at)
     values
       ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::whatsapp_direction,$7,$8,$9::whatsapp_status,$10,$11,$12,$13,$14,$15,$16,
        case when $9 = 'enviada' then now() else null end)
     on conflict (clinic_id, idempotency_key) where idempotency_key is not null do nothing
     returning id`,
    [
      params.clinicId,
      params.integrationId ?? null,
      params.patientId ?? null,
      params.appointmentId ?? null,
      params.userId ?? null,
      params.direction,
      params.templateKey ?? null,
      params.body,
      params.status,
      params.externalId ?? null,
      params.errorMessage ?? null,
      params.errorCode ?? null,
      params.messageType ?? "text",
      params.senderPhone ?? null,
      params.recipientPhone ?? null,
      params.idempotencyKey ?? null,
    ],
  );
  if (rows[0]?.id) return { id: rows[0].id, duplicate: false };

  // Conflito por idempotency_key (concorrencia): retorna registro existente sem reenviar.
  if (params.idempotencyKey) {
    const existing = await findRecentDuplicate(params.clinicId, params.idempotencyKey);
    if (existing?.id) return { id: existing.id, duplicate: true };
  }
  throw new Error("Falha ao registrar mensagem WhatsApp.");
}

async function updateMessageResult(params: {
  id: string;
  clinicId: string;
  status: WhatsAppStatus;
  externalId?: string | null;
  errorMessage?: string | null;
  errorCode?: string | null;
}): Promise<void> {
  await trustedQuery(
    `update whatsapp_messages
        set status = $3::whatsapp_status,
            external_id = coalesce($4, external_id),
            error_message = $5,
            error_code = $6,
            sent_at = case when $3::whatsapp_status = 'enviada' then coalesce(sent_at, now()) else sent_at end,
            delivered_at = case when $3::whatsapp_status = 'entregue' then coalesce(delivered_at, now()) else delivered_at end,
            read_at = case when $3::whatsapp_status = 'lida' then coalesce(read_at, now()) else read_at end,
            failed_at = case when $3::whatsapp_status = 'erro' then coalesce(failed_at, now()) else failed_at end
      where id = $1::uuid and clinic_id = $2::uuid`,
    [params.id, params.clinicId, params.status, params.externalId ?? null, params.errorMessage ?? null, params.errorCode ?? null],
  );
}

export async function resolveClinicIntegration(clinicId: string): Promise<WhatsAppIntegration | null> {
  return getActiveIntegrationForClinicInternal(clinicId);
}

export async function sendOfficialTextMessage(input: {
  clinicId: string;
  to: string;
  body: string;
  patientId?: string | null;
  appointmentId?: string | null;
  userId?: string | null;
  templateKey?: string | null;
  idempotencyKey?: string | null;
  source?: string;
  allowOutsideWindow?: boolean;
}): Promise<SendResult> {
  const to = normalizePhoneE164(input.to);
  if (!to) return { ok: false, error: "Telefone do destinatario invalido." };
  const body = (input.body ?? "").trim();
  if (!body) return { ok: false, error: "Conteudo da mensagem obrigatorio." };

  if (input.idempotencyKey) {
    const dup = await findRecentDuplicate(input.clinicId, input.idempotencyKey);
    if (dup) {
      if (dup.status === "pendente" && !dup.external_id) {
        return { ok: false, messageId: dup.id, status: dup.status, error: "Envio anterior pendente de confirmacao. Verifique o historico antes de reenviar." };
      }
      return { ok: dup.status !== "erro", messageId: dup.id, providerMessageId: dup.external_id ?? undefined, status: dup.status };
    }
  }

  const integration = await resolveClinicIntegration(input.clinicId);
  if (!integration) {
    return { ok: false, error: "Clinica sem integracao WhatsApp ativa." };
  }

  // Janela 24h: texto livre só quando houver mensagem recebida recente ou envio explicitamente autorizado.
  const windowOpen = await hasOpenServiceWindow(input.clinicId, to);
  if (!windowOpen && !input.allowOutsideWindow) {
    return { ok: false, error: "Fora da janela de 24h. Use um template aprovado para iniciar a conversa." };
  }

  const logged = await logMessage({
    clinicId: input.clinicId,
    integrationId: integration.id,
    patientId: input.patientId ?? null,
    appointmentId: input.appointmentId ?? null,
    userId: input.userId ?? null,
    direction: "enviada",
    body,
    templateKey: input.templateKey ?? null,
    status: "pendente",
    messageType: "text",
    senderPhone: integration.display_phone_number ?? integration.phone_number_id,
    recipientPhone: to,
    idempotencyKey: input.idempotencyKey ?? null,
  });
  if (logged.duplicate) {
    const dup = await findRecentDuplicate(input.clinicId, input.idempotencyKey!);
    if (dup) {
      // Se ficou pendente sem external_id, pode ter havido falha apos aceite da Meta.
      // Nao reenviar automaticamente para evitar duplicidade.
      if (dup.status === "pendente" && !dup.external_id) {
        return { ok: false, messageId: dup.id, status: dup.status, error: "Envio anterior pendente de confirmacao. Verifique o historico antes de reenviar." };
      }
      return { ok: dup.status !== "erro", messageId: dup.id, providerMessageId: dup.external_id ?? undefined, status: dup.status };
    }
    return { ok: false, messageId: logged.id, status: "pendente", error: "Envio anterior pendente de confirmacao. Verifique o historico antes de reenviar." };
  }
  const messageId = logged.id;

  // Chamada HTTP fora de transação.
  let token: string;
  try {
    token = decryptIntegrationToken(integration);
  } catch {
    await updateMessageResult({ id: messageId, clinicId: input.clinicId, status: "erro", errorMessage: "Falha ao acessar credencial da integracao.", errorCode: "decrypt_error" });
    return { ok: false, messageId, status: "erro", error: "Falha ao acessar credencial da integracao." };
  }

  const result = await sendTextMessage(
    { accessToken: token, phoneNumberId: integration.phone_number_id },
    { to, body },
  );

  const status = mapStatus(result.ok);
  await updateMessageResult({
    id: messageId,
    clinicId: input.clinicId,
    status,
    externalId: result.providerMessageId ?? null,
    errorMessage: result.ok ? null : (result.error ?? "Falha no envio"),
    errorCode: result.ok ? null : String(result.errorCode ?? "send_error"),
  });

  return {
    ok: result.ok,
    messageId,
    providerMessageId: result.providerMessageId,
    status,
    error: result.ok ? undefined : (result.error ?? "Falha no envio"),
    errorCode: result.ok ? undefined : String(result.errorCode ?? "send_error"),
  };
}

export async function sendOfficialTemplateMessage(input: {
  clinicId: string;
  to: string;
  templateName: string;
  languageCode?: string;
  components?: unknown[];
  patientId?: string | null;
  appointmentId?: string | null;
  userId?: string | null;
  idempotencyKey?: string | null;
  source?: string;
  bodyPreview?: string | null;
}): Promise<SendResult> {
  const to = normalizePhoneE164(input.to);
  if (!to) return { ok: false, error: "Telefone do destinatario invalido." };
  const templateName = (input.templateName ?? "").trim();
  if (!templateName) return { ok: false, error: "Template obrigatorio." };

  if (input.idempotencyKey) {
    const dup = await findRecentDuplicate(input.clinicId, input.idempotencyKey);
    if (dup) {
      if (dup.status === "pendente" && !dup.external_id) {
        return { ok: false, messageId: dup.id, status: dup.status, error: "Envio anterior pendente de confirmacao. Verifique o historico antes de reenviar." };
      }
      return { ok: dup.status !== "erro", messageId: dup.id, providerMessageId: dup.external_id ?? undefined, status: dup.status };
    }
  }

  const integration = await resolveClinicIntegration(input.clinicId);
  if (!integration) return { ok: false, error: "Clinica sem integracao WhatsApp ativa." };

  const body = (input.bodyPreview ?? `Template: ${templateName}`).trim();
  const logged = await logMessage({
    clinicId: input.clinicId,
    integrationId: integration.id,
    patientId: input.patientId ?? null,
    appointmentId: input.appointmentId ?? null,
    userId: input.userId ?? null,
    direction: "enviada",
    body,
    templateKey: templateName,
    status: "pendente",
    messageType: "template",
    senderPhone: integration.display_phone_number ?? integration.phone_number_id,
    recipientPhone: to,
    idempotencyKey: input.idempotencyKey ?? null,
  });
  if (logged.duplicate) {
    const dup = await findRecentDuplicate(input.clinicId, input.idempotencyKey!);
    if (dup) {
      // Se ficou pendente sem external_id, pode ter havido falha apos aceite da Meta.
      // Nao reenviar automaticamente para evitar duplicidade.
      if (dup.status === "pendente" && !dup.external_id) {
        return { ok: false, messageId: dup.id, status: dup.status, error: "Envio anterior pendente de confirmacao. Verifique o historico antes de reenviar." };
      }
      return { ok: dup.status !== "erro", messageId: dup.id, providerMessageId: dup.external_id ?? undefined, status: dup.status };
    }
    return { ok: false, messageId: logged.id, status: "pendente", error: "Envio anterior pendente de confirmacao. Verifique o historico antes de reenviar." };
  }
  const messageId = logged.id;

  let token: string;
  try {
    token = decryptIntegrationToken(integration);
  } catch {
    await updateMessageResult({ id: messageId, clinicId: input.clinicId, status: "erro", errorMessage: "Falha ao acessar credencial da integracao.", errorCode: "decrypt_error" });
    return { ok: false, messageId, status: "erro", error: "Falha ao acessar credencial da integracao." };
  }

  const result = await sendTemplateMessage(
    { accessToken: token, phoneNumberId: integration.phone_number_id },
    { to, templateName, languageCode: input.languageCode ?? "pt_BR", components: input.components },
  );

  const status = mapStatus(result.ok);
  await updateMessageResult({
    id: messageId,
    clinicId: input.clinicId,
    status,
    externalId: result.providerMessageId ?? null,
    errorMessage: result.ok ? null : (result.error ?? "Falha no envio"),
    errorCode: result.ok ? null : String(result.errorCode ?? "send_error"),
  });

  return {
    ok: result.ok,
    messageId,
    providerMessageId: result.providerMessageId,
    status,
    error: result.ok ? undefined : (result.error ?? "Falha no envio"),
    errorCode: result.ok ? undefined : String(result.errorCode ?? "send_error"),
  };
}

/** Usado pelo webhook: registra mensagem recebida (idempotente por external_id). */
export async function recordInboundMessage(input: {
  clinicId: string;
  integrationId: string;
  from: string;
  toPhoneNumberId: string;
  externalId: string;
  messageType: string;
  body: string | null;
  timestamp?: string | null;
}): Promise<{ id: string; duplicate: boolean } | null> {
  const from = normalizePhoneE164(input.from) ?? input.from;
  const body = input.body ?? `[${input.messageType}]`;
  try {
    const rows = await trustedQuery<{ id: string }>(
      `insert into whatsapp_messages
         (clinic_id, integration_id, direction, body, status, external_id, message_type, sender_phone, recipient_phone)
       values ($1::uuid,$2::uuid,'recebida',$3,'entregue',$4,$5,$6,$7)
       on conflict (clinic_id, external_id) where external_id is not null do nothing
       returning id`,
      [input.clinicId, input.integrationId, body, input.externalId, input.messageType, from, input.toPhoneNumberId],
    );
    if (rows[0]?.id) return { id: rows[0].id, duplicate: false };
    const existing = await trustedQuery<{ id: string }>(
      `select id from whatsapp_messages where clinic_id = $1::uuid and external_id = $2 limit 1`,
      [input.clinicId, input.externalId],
    );
    return existing[0] ? { id: existing[0].id, duplicate: true } : null;
  } catch (error) {
    console.error("[whatsapp] recordInboundMessage failed", { clinicId: input.clinicId, externalId: input.externalId, error: String(error) });
    return null;
  }
}
