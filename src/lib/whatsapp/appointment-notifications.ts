import "server-only";

import { trustedQuery, type Queryable } from "@/lib/db";
import { sendOfficialTemplateMessage } from "./message-service";

export type AppointmentNotificationKind = "confirmacao" | "lembrete";

const TZ = "America/Sao_Paulo";

/**
 * Enfileira uma notificacao de agendamento DENTRO da transacao do agendamento.
 *
 * Apenas grava um registro pendente (idempotente, validado no banco): nenhuma
 * chamada HTTP acontece aqui. Falhas do provedor nunca interrompem o fluxo
 * clinico. Retorna o id criado ou NULL quando nao deve notificar (sem
 * consentimento, opt-out, template nao aprovado, consulta cancelada ou
 * registro ja existente).
 */
export async function enqueueAppointmentNotification(
  tx: Queryable,
  clinicId: string,
  appointmentId: string,
  kind: AppointmentNotificationKind,
): Promise<string | null> {
  const rows = await tx.query<{ id: string | null }>(
    `select app_agenda_enqueue_notification($1::uuid, $2::uuid, $3) as id`,
    [clinicId, appointmentId, kind],
  );
  return rows[0]?.id ?? null;
}

/** Marca notificacoes pendentes de uma consulta como ignoradas (ex.: cancelamento). */
export async function ignorePendingAppointmentNotifications(
  tx: Queryable,
  appointmentId: string,
): Promise<void> {
  await tx.query(
    `update appointment_notifications
        set status = 'ignorada', updated_at = now()
      where appointment_id = $1::uuid
        and status in ('pendente', 'enviando')`,
    [appointmentId],
  );
}

/**
 * Enfileira os lembretes das consultas do dia seguinte (fuso America/Sao_Paulo).
 * Chamado pelo cron diario: como o plano Hobby roda 1x/dia, todo agendamento do
 * dia seguinte recebe exatamente 1 lembrete (antecedencia de ~11h a ~35h).
 * Toda a validacao (consentimento, opt-out, template aprovado, idempotencia)
 * acontece dentro da funcao SQL — nada de HTTP aqui.
 */
export async function enqueueDueAppointmentReminders(): Promise<number> {
  const rows = await trustedQuery<{ id: string | null }>(
    `select app_agenda_enqueue_notification(a.clinic_id, a.id, 'lembrete') as id
       from appointments a
      where a.status in ('agendada', 'confirmada', 'aguardando')
        and a.scheduled_start > now()
        and (a.scheduled_start at time zone 'America/Sao_Paulo')::date
            = (now() at time zone 'America/Sao_Paulo')::date + 1`,
  );
  return rows.filter((row) => row.id !== null).length;
}

interface DueNotification {
  id: string;
  clinic_id: string;
  appointment_id: string;
  patient_id: string;
  kind: string;
  phone_e164: string;
  template_name: string;
  language_code: string | null;
  idempotency_key: string;
  attempts: number;
  scheduled_start: Date;
  patient_name: string | null;
  professional_name: string | null;
  unit_name: string | null;
}

/**
 * Reivindica notificacoes pendentes e vencidas. Toda a logica (claim
 * `FOR UPDATE SKIP LOCKED`, revalidacao de consulta, consentimento vigente,
 * opt-out e limite de tentativas) vive na funcao SQL
 * `app_appointment_notifications_claim` (migration 057), testada em PGlite.
 */
async function claimDueNotifications(limit: number): Promise<DueNotification[]> {
  return trustedQuery<DueNotification>(
    `select id, clinic_id::text as clinic_id, appointment_id::text as appointment_id,
            patient_id::text as patient_id, kind, phone_e164, template_name,
            language_code, idempotency_key, attempts, scheduled_start,
            patient_name, professional_name, unit_name
       from app_appointment_notifications_claim($1)`,
    [limit],
  );
}

async function markResult(
  id: string,
  result: { ok: boolean; error?: string },
  attempts: number,
): Promise<void> {
  const terminal = attempts >= 5;
  await trustedQuery(
    `update appointment_notifications
        set status = case
              when $2 then 'enviada'
              when $3 then 'erro'
              else 'pendente'
            end,
            sent_at = case when $2 then now() else sent_at end,
            last_error = case when $2 then null else $4 end,
            send_after = case when $2 or $3 then send_after
                              else now() + interval '1 hour' end,
            updated_at = now()
      where id = $1::uuid`,
    [id, result.ok, terminal, result.error ?? null],
  );
}

function formatDateBRT(value: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(value);
}

function formatTimeBRT(value: Date): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(value);
}

/**
 * Parametros do corpo dos templates de agendamento, na ordem documentada em
 * `docs/11_whatsapp_business_messaging.md` (secoes 3.1 e 3.2). Se o template
 * aprovado na Meta usar outra quantidade/ordem, ajuste aqui e na documentacao.
 */
function buildComponents(item: DueNotification, date: string, time: string): unknown[] {
  const params =
    item.kind === "confirmacao"
      ? [
          item.patient_name ?? "paciente",
          item.professional_name ?? "profissional",
          date,
          time,
          item.unit_name ?? "unidade",
        ]
      : [date, time, item.unit_name ?? "unidade"];
  return [
    {
      type: "body",
      parameters: params.map((text) => ({ type: "text", text })),
    },
  ];
}

/**
 * Envia as notificacoes de agendamento vencidas (confirmacoes prontas e
 * lembretes ja enfileirados). Usado pelo `after()` pos-commit da criacao da
 * consulta e pelo cron diario (retentativa). O envio e sempre assincrono em
 * relacao ao fluxo clinico: falhas sao registradas e retomadas depois.
 */
export async function sendDueAppointmentNotifications(
  limit = 25,
): Promise<{ sent: number; failed: number }> {
  const due = await claimDueNotifications(limit);
  let sent = 0;
  let failed = 0;

  for (const item of due) {
    try {
      const date = formatDateBRT(item.scheduled_start);
      const time = formatTimeBRT(item.scheduled_start);
      const result = await sendOfficialTemplateMessage({
        clinicId: item.clinic_id,
        to: item.phone_e164,
        templateName: item.template_name,
        languageCode: (item.language_code ?? "pt-BR").replace("-", "_"),
        components: buildComponents(item, date, time),
        patientId: item.patient_id,
        appointmentId: item.appointment_id,
        idempotencyKey: item.idempotency_key,
        source: `appointment_${item.kind}`,
        bodyPreview: `${item.kind === "confirmacao" ? "Confirmacao" : "Lembrete"} de consulta em ${date} as ${time}.`,
      });
      if (result.ok) sent += 1;
      else failed += 1;
      await markResult(item.id, { ok: result.ok, error: result.error }, item.attempts);
    } catch (error) {
      // Falha segura: nunca propaga para quem chamou (cron/after).
      failed += 1;
      await markResult(
        item.id,
        { ok: false, error: error instanceof Error ? error.message : "Falha no envio" },
        item.attempts,
      ).catch(() => undefined);
    }
  }

  return { sent, failed };
}
