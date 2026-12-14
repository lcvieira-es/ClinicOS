import "server-only";

import { trustedQuery } from "@/lib/db";

export interface PendingConfirmationMessage {
  id: string;
  clinic_id: string;
  integration_id: string | null;
  external_id: string | null;
  status: string;
  created_at: string;
  recipient_phone: string | null;
  error_code: string | null;
}

export async function listPendingConfirmationMessages(params: {
  clinicId: string;
  olderThanMinutes?: number;
  limit?: number;
}): Promise<PendingConfirmationMessage[]> {
  const minutes = Math.max(5, Math.floor(params.olderThanMinutes ?? 15));
  const limit = Math.min(200, Math.max(1, Math.floor(params.limit ?? 50)));
  return trustedQuery<PendingConfirmationMessage>(
    `select id, clinic_id::text as clinic_id, integration_id::text as integration_id,
            external_id, status::text as status, created_at::text as created_at,
            recipient_phone, error_code
       from whatsapp_messages
      where clinic_id = $1::uuid
        and direction = 'enviada'
        and status = 'pendente'
        and external_id is null
        and created_at < now() - make_interval(mins => $2)
      order by created_at asc
      limit $3`,
    [params.clinicId, minutes, limit],
  );
}

/**
 * Marca mensagens pendentes sem confirmacao externa como erro operacional.
 * Nao reenvia. Preserva IDs e cria trilha via trigger de auditoria.
 */
export async function markPendingMessagesAsConfirmationTimeout(params: {
  clinicId: string;
  olderThanMinutes?: number;
  limit?: number;
}): Promise<number> {
  const minutes = Math.max(5, Math.floor(params.olderThanMinutes ?? 30));
  const limit = Math.min(200, Math.max(1, Math.floor(params.limit ?? 50)));
  const rows = await trustedQuery<{ id: string }>(
    `update whatsapp_messages
        set status = 'erro',
            error_code = coalesce(error_code, 'pending_confirmation_timeout'),
            error_message = coalesce(error_message, 'Envio sem confirmacao da Meta; nao reenviado automaticamente.'),
            failed_at = coalesce(failed_at, now())
      where id in (
        select id
          from whatsapp_messages
         where clinic_id = $1::uuid
           and direction = 'enviada'
           and status = 'pendente'
           and external_id is null
           and created_at < now() - make_interval(mins => $2)
         order by created_at asc
         limit $3
      )
      returning id`,
    [params.clinicId, minutes, limit],
  );
  return rows.length;
}


/**
 * Reconcilia mensagens que possuem external_id mas ficaram como pendente localmente.
 * Evidencia local confiavel: existe ID do provedor.
 */
export async function reconcileSentMessagesWithProviderId(params: {
  clinicId: string;
  limit?: number;
}): Promise<number> {
  const limit = Math.min(500, Math.max(1, Math.floor(params.limit ?? 100)));
  const rows = await trustedQuery<{ id: string }>(
    `update whatsapp_messages
        set status = 'enviada',
            sent_at = coalesce(sent_at, now()),
            error_code = null,
            error_message = null
      where id in (
        select id
          from whatsapp_messages
         where clinic_id = $1::uuid
           and direction = 'enviada'
           and status = 'pendente'
           and external_id is not null
         order by created_at asc
         limit $2
      )
      returning id`,
    [params.clinicId, limit],
  );
  return rows.length;
}
