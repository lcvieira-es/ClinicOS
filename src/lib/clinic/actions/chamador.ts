'use server';

import { randomBytes } from 'node:crypto';
import { createHash } from 'node:crypto';
import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import {
  ActionError, errorMessage, isRedirectError, isUuid,
} from '@/lib/clinic/validation';
import type { ChamadorCtx } from '@/lib/clinic/chamador';

const BACK = '/app/chamador';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function clean(v: unknown): string | null {
  const s = String(v ?? '').trim();
  return s || null;
}

function fail(error: unknown, back = BACK): never {
  if (isRedirectError(error)) throw error;
  redirect(`${back}?erro=${encodeURIComponent(errorMessage(error))}`);
}

function ok(message: string, back = BACK): never {
  revalidatePath('/app/chamador');
  revalidatePath('/app/consultas');
  revalidatePath('/app/agenda');
  redirect(`${back}?msg=${encodeURIComponent(message)}`);
}

async function requestMeta() {
  const h = await headers();
  return {
    ip: clean(h.get('x-forwarded-for')) ?? clean(h.get('x-real-ip')),
    userAgent: clean(h.get('user-agent')),
  };
}

async function audit(
  tx: { query: (sql: string, params?: unknown[]) => Promise<unknown[]> },
  ctx: ChamadorCtx,
  action: string,
  entity: string,
  entityId: string,
  before: unknown,
  after: unknown,
) {
  const meta = await requestMeta();
  await tx.query(
    `insert into queue_audit_logs
       (clinic_id, actor_user_id, action, entity, entity_id, before_data, after_data, ip, user_agent)
     values ($1,$2::uuid,$3,$4,$5::uuid,$6::jsonb,$7::jsonb,$8,$9)`,
    [ctx.clinicId, ctx.userId, action, entity, entityId,
      JSON.stringify(before ?? null), JSON.stringify(after ?? null), meta.ip, meta.userAgent],
  );
}

/**
 * Localiza ou cria a senha da consulta. Chamado dentro de transação com lock.
 * Nunca cria duas senhas para a mesma consulta (unique clinic_id, appointment_id).
 */
async function ensureTicket(
  tx: { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]> },
  ctx: ChamadorCtx,
  appointmentId: string,
): Promise<{ id: string; patient_name: string; room: string | null; ticket: string; status: string; appointment_id: string }> {
  await tx.query(`select pg_advisory_xact_lock(hashtext('chamador:' || $1::text))`, [appointmentId]);

  const existing = await tx.query<{
    id: string; patient_name: string; room: string | null; ticket: string; status: string; appointment_id: string;
  }>(
    `select t.id, p.full_name as patient_name, t.room, t.ticket, t.status, t.appointment_id::text as appointment_id
       from queue_tickets t join patients p on p.id = t.patient_id
      where t.clinic_id = $1 and t.appointment_id = $2::uuid and t.deleted_at is null`,
    [ctx.clinicId, appointmentId],
  );
  if (existing[0]) return existing[0];

  const apt = await tx.query<{
    patient_id: string; unit_id: string; professional_id: string | null;
    specialty: string | null; unit_name: string; status: string;
  }>(
    `select a.patient_id, a.unit_id, a.professional_id, a.status, u.name as unit_name,
            (select coalesce(nullif(array_to_string(pr.specialties, ', '), ''), '') from professionals pr where pr.id = a.professional_id) as specialty
       from appointments a join clinic_units u on u.id = a.unit_id
      where a.id = $1::uuid and a.clinic_id = $2`,
    [appointmentId, ctx.clinicId],
  );
  const row = apt[0];
  if (!row) throw new ActionError('Consulta não encontrada.');
  if (['cancelada', 'realizada', 'faltou'].includes(row.status)) {
    throw new ActionError('Não é possível chamar uma consulta cancelada, finalizada ou com falta.');
  }

  const specialty = clean(row.specialty) ?? '';
  const settings = await tx.query<{ prefix: string; start_number: number }>(
    `select prefix, start_number from queue_settings
      where clinic_id=$1 and active and deleted_at is null
        and (unit_id=$2::uuid or unit_id is null)
        and (specialty=$3 or specialty='')
      order by (unit_id is null) asc, (specialty='') asc limit 1`,
    [ctx.clinicId, row.unit_id, specialty],
  );
  const prefix = settings[0]?.prefix ?? 'C';
  const day = await tx.query<{ d: string }>(
    `select (current_date at time zone 'America/Sao_Paulo')::date::text as d`,
  );
  const number = await tx.query<{ n: number }>(
    `select app_chamador_next_ticket($1::uuid,$2::uuid,$3,$4,$5::date) as n`,
    [ctx.clinicId, row.unit_id, specialty, prefix, day[0]?.d],
  );
  const num = Number(number[0]?.n ?? 1);
  const ticket = `${prefix}${String(num).padStart(3, '0')}`;

  const inserted = await tx.query<{
    id: string; patient_name: string; room: string | null; ticket: string; status: string; appointment_id: string;
  }>(
    `insert into queue_tickets
       (clinic_id, unit_id, appointment_id, patient_id, professional_id, specialty,
        prefix, number, ticket, ticket_day, room, status, check_in_at, created_by)
     values ($1,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,$7,$8,$9,$10::date,$11,'waiting',
             coalesce((select checked_in_at from appointments where id=$3::uuid), now()), $12::uuid)
     returning id, $3::text as appointment_id,
       (select full_name from patients where id = $4::uuid) as patient_name,
       room, ticket, status`,
    [ctx.clinicId, row.unit_id, appointmentId, row.patient_id, row.professional_id,
      specialty, prefix, num, ticket, day[0]?.d, clean(row.unit_name), ctx.userId],
  );
  await audit(tx, ctx, 'create', 'queue_tickets', inserted[0].id, null, inserted[0]);
  return inserted[0];
}

type Tx = {
  query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
};

async function doTransition(
  formData: FormData,
  permission: string,
  target: 'call' | 'recall' | 'present' | 'start' | 'no_show' | 'cancel' | 'complete',
  back: string,
) {
  const access = await guardAction('chamador', permission, back);
  const appointmentId = clean(formData.get('appointmentId'));
  const ticketId = clean(formData.get('ticketId'));
  const ticketTarget = appointmentId || ticketId;
  if (!ticketTarget || !isUuid(ticketTarget)) fail(new ActionError('Senha inválida.'), back);
  const ctx: ChamadorCtx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  let callNotificationId: string | null = null;

  try {
    const result = await withTenant(ctx, async (tx: Tx) => {
      const ticket = appointmentId
        ? await ensureTicket(tx, ctx, appointmentId)
        : (
            await tx.query<{
              id: string; patient_name: string; room: string | null; ticket: string; status: string;
              appointment_id: string; unit_id: string; specialty: string;
            }>(
              `select t.id, p.full_name as patient_name, t.room, t.ticket, t.status,
                      t.appointment_id::text, t.unit_id::text, t.specialty
                 from queue_tickets t join patients p on p.id = t.patient_id
                where t.id=$1::uuid and t.clinic_id=$2 and t.deleted_at is null`,
              [ticketTarget, ctx.clinicId],
            )
          )[0];
      if (!ticket) throw new ActionError('Senha não encontrada.');
      await tx.query(`select pg_advisory_xact_lock(hashtext('chamador:' || $1::text))`, [ticket.appointment_id ?? ticketTarget]);

      const fresh = await tx.query<{ status: string; appointment_status: string; room: string | null; specialty: string; unit_id: string }>(
        `select t.status, a.status as appointment_status, t.room, t.specialty, t.unit_id::text as unit_id
           from queue_tickets t join appointments a on a.id = t.appointment_id
          where t.id=$1::uuid and t.clinic_id=$2`,
        [ticket.id, ctx.clinicId],
      );
      const cur = fresh[0];
      if (!cur) throw new ActionError('Senha não encontrada.');
      const before = { ...ticket, ...cur };

      const allowedStatuses: Record<string, string[]> = {
        call: ['waiting', 'called'], recall: ['called', 'present'],
        present: ['called'], start: ['present', 'called'],
        no_show: ['waiting', 'called', 'present'], cancel: ['waiting', 'called'],
        complete: ['in_service'],
      };
      if (!allowedStatuses[target].includes(cur.status)) {
        throw new ActionError(`Transição inválida: ${cur.status} → ${target}.`);
      }
      if (['cancel', 'no_show'].includes(target) &&
          ['cancelada', 'realizada', 'faltou'].includes(cur.appointment_status)) {
        throw new ActionError('A consulta já foi encerrada.');
      }

      let nextStatus = cur.status;
      const updates: string[] = ['status = $2', 'updated_at = now()', 'updated_by = $3::uuid'];
      const params: unknown[] = [ticket.id, '', ctx.userId];
      const set = (col: string, value: unknown) => { params.push(value); updates.push(`${col} = $${params.length}`); };

      if (target === 'call' || target === 'recall') {
        nextStatus = 'called';
        set('called_at', new Date().toISOString());
        const callRows = await tx.query<{ id: string }>(
          `insert into queue_calls
             (clinic_id, ticket_id, call_type, ticket_text, patient_name, room, specialty,
              unit_id, professional_id, called_by, called_at)
           values ($1,$2::uuid,$3,$4,$5,$6,$7,$8::uuid,
                   (select professional_id from queue_tickets where id=$2::uuid),
                   $9::uuid, now())
           returning id`,
          [ctx.clinicId, ticket.id, target === 'recall' ? 'rechamada' : 'chamada',
            ticket.ticket, ticket.patient_name, cur.room, cur.specialty, cur.unit_id, ctx.userId],
        );
        callNotificationId = callRows[0]?.id ?? null;
      } else if (target === 'present') {
        nextStatus = 'present';
        set('present_at', new Date().toISOString());
      } else if (target === 'start') {
        nextStatus = 'in_service';
        set('started_at', new Date().toISOString());
        if (['aguardando', 'confirmada'].includes(cur.appointment_status)) {
          await tx.query(
            `update appointments set status='em_atendimento',
                    checked_in_at=coalesce(checked_in_at, now()), started_at=coalesce(started_at, now()), updated_at=now()
              where id=(select appointment_id from queue_tickets where id=$1::uuid) and clinic_id=$2`,
            [ticket.id, ctx.clinicId],
          );
          await tx.query(
            `insert into appointment_status_history (clinic_id, appointment_id, from_status, to_status, changed_by, notes)
             select $2, id, $3::appointment_status, 'em_atendimento', $4::uuid, 'Chamador: atendimento iniciado'
               from appointments where id=(select appointment_id from queue_tickets where id=$1::uuid)`,
            [ticket.id, ctx.clinicId, cur.appointment_status, ctx.userId],
          );
        }
      } else if (target === 'no_show') {
        nextStatus = 'no_show';
        set('closed_at', new Date().toISOString());
        if (['aguardando', 'confirmada'].includes(cur.appointment_status)) {
          await tx.query(
            `update appointments set status='faltou', updated_at=now()
              where id=(select appointment_id from queue_tickets where id=$1::uuid) and clinic_id=$2`,
            [ticket.id, ctx.clinicId],
          );
          await tx.query(
            `insert into appointment_status_history (clinic_id, appointment_id, from_status, to_status, changed_by, notes)
             select $2, id, $3::appointment_status, 'faltou', $4::uuid, 'Chamador: não compareceu'
               from appointments where id=(select appointment_id from queue_tickets where id=$1::uuid)`,
            [ticket.id, ctx.clinicId, cur.appointment_status, ctx.userId],
          );
        }
      } else if (target === 'cancel') {
        nextStatus = 'cancelled';
        set('cancelled_at', new Date().toISOString());
        await tx.query(
          `update appointments set status='cancelada', cancellation_reason='Cancelado pelo chamador', updated_at=now()
            where id=(select appointment_id from queue_tickets where id=$1::uuid)
              and clinic_id=$2 and status in ('agendada','confirmada','aguardando')`,
          [ticket.id, ctx.clinicId],
        );
      } else if (target === 'complete') {
        nextStatus = 'completed';
        set('finished_at', new Date().toISOString());
        set('closed_at', new Date().toISOString());
        await tx.query(
          `update appointments set status='realizada', finished_at=coalesce(finished_at, now()), updated_at=now()
            where id=(select appointment_id from queue_tickets where id=$1::uuid)
              and clinic_id=$2 and status='em_atendimento'`,
          [ticket.id, ctx.clinicId],
        );
      }
      params[1] = nextStatus;
      const updated = await tx.query<{ id: string; status: string; ticket: string }>(
        `update queue_tickets set ${updates.join(', ')} where id=$1::uuid returning id, status, ticket`,
        params,
      );
      await audit(tx, ctx, target, 'queue_tickets', ticket.id, before, updated[0]);
      if ((target === 'call' || target === 'recall') && callNotificationId) {
        // Enfileiramento na mesma transação. Nenhuma chamada HTTP acontece
        // aqui: falhas do WhatsApp nunca interrompem a chamada presencial.
        await tx.query(
          `select app_chamador_enqueue_notification($1::uuid,$2::uuid,$3::uuid,$4)`,
          [ctx.clinicId, ticket.id, callNotificationId, target === 'recall'],
        );
      }
      return updated[0];
    });
    const labels: Record<string, string> = {
      call: 'Paciente chamado.', recall: 'Chamada repetida.', present: 'Presença confirmada.',
      start: 'Atendimento iniciado.', no_show: 'Não comparecimento registrado.',
      cancel: 'Senha cancelada.', complete: 'Atendimento finalizado.',
    };
    ok(labels[target], back);
  } catch (error) { fail(error, back); }
}

export async function callPatientAction(formData: FormData) {
  return doTransition(formData, 'clinic_chamador:call', 'call', String(formData.get('back') ?? `${BACK}/filas`));
}
export async function recallPatientAction(formData: FormData) {
  return doTransition(formData, 'clinic_chamador:call', 'recall', String(formData.get('back') ?? `${BACK}/filas`));
}
export async function confirmPresenceAction(formData: FormData) {
  return doTransition(formData, 'clinic_chamador:call', 'present', String(formData.get('back') ?? `${BACK}/filas`));
}
export async function startServiceAction(formData: FormData) {
  return doTransition(formData, 'clinic_chamador:call', 'start', String(formData.get('back') ?? '/app/consultas'));
}
export async function noShowAction(formData: FormData) {
  return doTransition(formData, 'clinic_chamador:call', 'no_show', String(formData.get('back') ?? `${BACK}/filas`));
}
export async function cancelTicketAction(formData: FormData) {
  return doTransition(formData, 'clinic_chamador:call', 'cancel', String(formData.get('back') ?? `${BACK}/filas`));
}
export async function completeTicketAction(formData: FormData) {
  return doTransition(formData, 'clinic_chamador:call', 'complete', String(formData.get('back') ?? `${BACK}/filas`));
}

// --------------------------------------------------------------- Configurações
const decimal = (label: string, min: number, max: number) =>
  z.string().trim().optional().refine(
    (v) => v === undefined || v === '' || (Number.isFinite(Number(v.replace(',', '.'))) &&
      Number(v.replace(',', '.')) >= min && Number(v.replace(',', '.')) <= max),
    `${label}: informe um número entre ${min} e ${max}.`,
  );

const integer = (label: string, min: number, max: number) =>
  z.string().trim().optional().refine(
    (v) => v === undefined || v === '' || (Number.isInteger(Number(v)) &&
      Number(v) >= min && Number(v) <= max),
    `${label}: informe um número inteiro entre ${min} e ${max}.`,
  );

const settingSchema = z.object({
  unitId: z.string().optional(),
  specialty: z.string().trim().optional(),
  prefix: z.string().trim().regex(/^[A-Z]{1,4}$/, 'Prefixo: 1 a 4 letras maiúsculas.'),
  startNumber: integer('Número inicial', 0, 999999),
  displayFormat: z.string().optional(),
  soundEnabled: z.string().optional(),
  volume: decimal('Volume', 0, 1),
  voiceName: z.string().trim().max(120, 'Nome da voz muito longo.').optional(),
  speechRate: decimal('Velocidade da voz', 0.5, 2),
  alertDelayMs: integer('Intervalo do anúncio', 0, 10000),
  repeatCount: integer('Repetições', 1, 5),
  showRoom: z.string().optional(),
  active: z.string().optional(),
});

export async function saveQueueSettingAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:manage', `${BACK}/senhas`);
  const parsed = settingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'), `${BACK}/senhas`);
  const d = parsed.data;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  try {
    await withTenant(ctx, async (tx) => {
      const active = d.active === undefined || d.active === '' ? true : d.active === 'true';
      const rows = await tx.query<{ id: string }>(
        `insert into queue_settings
           (clinic_id, unit_id, specialty, prefix, start_number, display_format, show_room,
            sound_enabled, volume, voice_name, speech_rate, alert_delay_ms, repeat_count, created_by, active)
         values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::uuid,$15)
         on conflict (clinic_id, coalesce(unit_id,'00000000-0000-0000-0000-000000000000'::uuid), specialty)
           where deleted_at is null
         do update set prefix=excluded.prefix, start_number=excluded.start_number,
           display_format=excluded.display_format, show_room=excluded.show_room,
           sound_enabled=excluded.sound_enabled, volume=excluded.volume,
           voice_name=excluded.voice_name, speech_rate=excluded.speech_rate,
           alert_delay_ms=excluded.alert_delay_ms, repeat_count=excluded.repeat_count,
           active=excluded.active,
           updated_at=now(), updated_by=$14::uuid, deleted_at=null
         returning id`,
        [ctx.clinicId, clean(d.unitId), clean(d.specialty) ?? '', d.prefix,
          Number(d.startNumber ?? 1), clean(d.displayFormat) ?? 'full', d.showRoom === 'on',
          d.soundEnabled !== 'false', Number((d.volume ?? '0.8').replace(',', '.')), clean(d.voiceName),
          Number((d.speechRate ?? '1').replace(',', '.')), Number(d.alertDelayMs ?? 1200),
          Number(d.repeatCount ?? 2), ctx.userId, active],
      );
      await audit(tx, ctx, 'save', 'queue_settings', rows[0].id, null, rows[0]);
    });
    ok('Configuração salva.', `${BACK}/senhas`);
  } catch (error) { fail(error, `${BACK}/senhas`); }
}

export async function toggleQueueSettingAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:manage', `${BACK}/senhas`);
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail(new ActionError('Configuração inválida.'), `${BACK}/senhas`);
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, (tx) =>
      tx.query(`update queue_settings set active = not active, updated_at=now(), updated_by=$3::uuid
                 where id=$1::uuid and clinic_id=$2`, [id, access.user.activeClinicId, access.user.id]),
    );
    ok('Configuração atualizada.', `${BACK}/senhas`);
  } catch (error) { fail(error, `${BACK}/senhas`); }
}

// ---------------------------------------------------------- Consultórios/salas
const ARROW_DIRECTIONS = new Set([
  'up', 'up-right', 'right', 'down-right', 'down', 'down-left', 'left', 'up-left',
]);

function parseArrowDirection(formData: FormData): string | null {
  const raw = clean(formData.get('arrowDirection'));
  if (!raw) return null;
  return ARROW_DIRECTIONS.has(raw) ? raw : null;
}

export async function createRoomAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:manage', `${BACK}/consultorios`);
  const name = clean(formData.get('name'));
  const internalCode = clean(formData.get('internalCode'));
  const arrowDirection = parseArrowDirection(formData);
  if (!name || name.length < 2) fail(new ActionError('Nome do consultório obrigatório.'), `${BACK}/consultorios`);
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) => tx.query(
        `insert into clinic_units (clinic_id, name, type, internal_code, is_headquarters, status, arrow_direction)
         values ($1,$2,'consultorio',$3,false,'ativa',$4)`,
        [access.user.activeClinicId, name, internalCode, arrowDirection],
      ),
    );
    ok('Consultório cadastrado.', `${BACK}/consultorios`);
  } catch (error) { fail(error, `${BACK}/consultorios`); }
}

export async function updateRoomDirectionAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:manage', `${BACK}/consultorios`);
  const id = clean(formData.get('id'));
  if (!isUuid(id)) fail(new ActionError('Consultório inválido.'), `${BACK}/consultorios`);
  const arrowDirection = parseArrowDirection(formData);
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) => tx.query(
        `update clinic_units set arrow_direction = $3, updated_at = now()
          where id = $1::uuid and clinic_id = $2`,
        [id, access.user.activeClinicId, arrowDirection],
      ),
    );
    ok('Direção do consultório atualizada.', `${BACK}/consultorios`);
  } catch (error) { fail(error, `${BACK}/consultorios`); }
}

// --------------------------------------------------------------------- Painéis
const panelSchema = z.object({
  name: z.string().trim().min(2, 'Nome do painel obrigatório.'),
  unitId: z.string().regex(UUID, 'Unidade inválida.').or(z.literal('')),
  specialty: z.string().optional(),
  location: z.string().optional(),
  displayFormat: z.string().optional(),
  showHistory: z.string().optional(),
  soundEnabled: z.string().optional(),
  volume: z.string().optional(),
  voiceName: z.string().optional(),
  speechRate: z.string().optional(),
  alertDelayMs: z.string().optional(),
  repeatCount: z.string().optional(),
  videoSource: z.string().optional(),
  videoUrl: z.string().trim().max(1000, 'URL muito longa.').optional(),
  spotlightSeconds: z.string().optional(),
  themeFontFamily: z.string().trim().max(80).optional(),
  themeBgColor: z.string().trim().max(30).optional(),
  themeHeaderTextColor: z.string().trim().max(30).optional(),
  themeClockColor: z.string().trim().max(30).optional(),
  themePanelTitleColor: z.string().trim().max(30).optional(),
  themePanelLineColor: z.string().trim().max(30).optional(),
  themeCardBgColor: z.string().trim().max(30).optional(),
  themeCardTextColor: z.string().trim().max(30).optional(),
  themeHistoryCardBgColor: z.string().trim().max(30).optional(),
  themeHistoryCardTextColor: z.string().trim().max(30).optional(),
});

function buildPanelTheme(d: z.infer<typeof panelSchema>) {
  const pick = (v: string | undefined) => {
    const t = (v ?? '').trim();
    return t || undefined;
  };
  const theme: Record<string, string> = {};
  const fontFamily = pick(d.themeFontFamily); if (fontFamily) theme.fontFamily = fontFamily;
  const bgColor = pick(d.themeBgColor); if (bgColor) theme.bgColor = bgColor;
  const headerTextColor = pick(d.themeHeaderTextColor); if (headerTextColor) theme.headerTextColor = headerTextColor;
  const clockColor = pick(d.themeClockColor); if (clockColor) theme.clockColor = clockColor;
  const panelTitleColor = pick(d.themePanelTitleColor); if (panelTitleColor) theme.panelTitleColor = panelTitleColor;
  const panelLineColor = pick(d.themePanelLineColor); if (panelLineColor) theme.panelLineColor = panelLineColor;
  const cardBgColor = pick(d.themeCardBgColor); if (cardBgColor) theme.cardBgColor = cardBgColor;
  const cardTextColor = pick(d.themeCardTextColor); if (cardTextColor) theme.cardTextColor = cardTextColor;
  const historyCardBgColor = pick(d.themeHistoryCardBgColor); if (historyCardBgColor) theme.historyCardBgColor = historyCardBgColor;
  const historyCardTextColor = pick(d.themeHistoryCardTextColor); if (historyCardTextColor) theme.historyCardTextColor = historyCardTextColor;
  return JSON.stringify(theme);
}

function panelParams(d: z.infer<typeof panelSchema>, clinicId: string, userId: string, id?: string) {
  const source = ['link', 'arquivo'].includes(d.videoSource ?? '') ? d.videoSource : 'nenhum';
  let url = clean(d.videoUrl);
  if (source === 'link' && url && !/^https?:\/\//i.test(url)) url = `https://${url}`;
  const base = [
    clinicId, clean(d.unitId), clean(d.specialty), d.name, clean(d.location),
    clean(d.displayFormat) ?? 'full', Number(d.showHistory ?? 5), d.soundEnabled !== 'false',
    Number(d.volume ?? 0.8), clean(d.voiceName), Number(d.speechRate ?? 1),
    Number(d.alertDelayMs ?? 1200), Number(d.repeatCount ?? 2),
  ];
  const sourceUrlSpotlight = [source, url, Number(d.spotlightSeconds ?? 21)];
  const theme = buildPanelTheme(d);
  if (id) {
    // update: $1..$13 base, $14 updated_by, $15 id, $16 source, $17 url, $18 spotlight, $19 theme
    return [...base, userId, id, ...sourceUrlSpotlight, theme];
  }
  // insert: $1..$13 base, $14 source, $15 url, $16 spotlight, $17 theme, $18 created_by
  return [...base, ...sourceUrlSpotlight, theme, userId];
}

export async function savePanelAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:panels', `${BACK}/paineis`);
  const id = clean(formData.get('id'));
  const parsed = panelSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'), `${BACK}/paineis`);
  const d = parsed.data;
  if (id && !isUuid(id)) fail(new ActionError('Painel inválido.'), `${BACK}/paineis`);
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  try {
    await withTenant(ctx, async (tx) => {
      const values = panelParams(d, ctx.clinicId, ctx.userId, id ?? undefined);
      const rows = id
        ? await tx.query<{ id: string }>(
            `update queue_panels set clinic_id=$1, unit_id=case when $2='' then null else $2::uuid end, specialty=$3, name=$4,
               location=$5, display_format=$6, show_history=$7, sound_enabled=$8, volume=$9,
               voice_name=$10, speech_rate=$11, alert_delay_ms=$12, repeat_count=$13,
               video_source=$16, video_url=case when $16='arquivo' then video_url else $17 end,
               spotlight_seconds=$18, theme=$19::jsonb,
               updated_at=now(), updated_by=$14::uuid
             where id=$15::uuid and clinic_id=$1 returning id`, values)
        : await tx.query<{ id: string }>(
            `insert into queue_panels
               (clinic_id, unit_id, specialty, name, location, display_format, show_history,
                sound_enabled, volume, voice_name, speech_rate, alert_delay_ms, repeat_count, video_source, video_url, spotlight_seconds, theme, created_by)
             values ($1,case when $2='' then null else $2::uuid end,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18::uuid)
             returning id`, values);
      const panelId = rows[0].id;
      const bgImage = formData.get('bgImage');
      if (bgImage instanceof File && bgImage.size > 0) {
        if (!bgImage.type.startsWith('image/')) throw new ActionError('A imagem de fundo deve ser um arquivo de imagem.');
        if (bgImage.size > 5 * 1024 * 1024) throw new ActionError('A imagem de fundo deve ter no máximo 5 MB.');
        const bytes = Buffer.from(await bgImage.arrayBuffer());
        await tx.query(
          `update queue_panels set bg_image_name=$3, bg_image_mime=$4, bg_image_content=$5, updated_at=now()
            where id=$1::uuid and clinic_id=$2`,
          [panelId, ctx.clinicId, bgImage.name.slice(0, 180), bgImage.type.slice(0, 80), bytes],
        );
      }
      if (String(formData.get('clearBgImage') ?? '') === 'true') {
        await tx.query(
          `update queue_panels set bg_image_name=null, bg_image_mime=null, bg_image_content=null, updated_at=now()
            where id=$1::uuid and clinic_id=$2`,
          [panelId, ctx.clinicId],
        );
      }
      await audit(tx, ctx, id ? 'update' : 'create', 'queue_panels', panelId, null, { id: panelId });
    });
    ok(id ? 'Painel atualizado.' : 'Painel cadastrado.', `${BACK}/paineis`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    fail(error, `${BACK}/paineis`);
  }
}

export async function togglePanelAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:panels', `${BACK}/paineis`);
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail(new ActionError('Painel inválido.'), `${BACK}/paineis`);
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, (tx) =>
      tx.query(`update queue_panels set active=not active, updated_at=now(), updated_by=$3::uuid
                 where id=$1::uuid and clinic_id=$2`, [id, access.user.activeClinicId, access.user.id]),
    );
    ok('Painel atualizado.', `${BACK}/paineis`);
  } catch (error) { fail(error, `${BACK}/paineis`); }
}

export async function deletePanelAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:manage', `${BACK}/paineis`);
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail(new ActionError('Painel inválido.'), `${BACK}/paineis`);
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, (tx) =>
      tx.query(`update queue_panels set deleted_at=now(), active=false, updated_at=now(), updated_by=$3::uuid
                 where id=$1::uuid and clinic_id=$2`, [id, access.user.activeClinicId, access.user.id]),
    );
    ok('Painel removido.', `${BACK}/paineis`);
  } catch (error) { fail(error, `${BACK}/paineis`); }
}

export async function generatePanelTokenAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:panels', `${BACK}/paineis`);
  const panelId = String(formData.get('panelId') ?? '');
  const hours = Number(String(formData.get('hours') ?? '720'));
  if (!isUuid(panelId)) fail(new ActionError('Painel inválido.'), `${BACK}/paineis`);
  if (!Number.isFinite(hours) || hours < 1 || hours > 8760) fail(new ActionError('Validade inválida.'), `${BACK}/paineis`);
  const token = randomBytes(32).toString('base64url');
  const hash = createHash('sha256').update(token).digest('hex');
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  try {
    await withTenant(ctx, async (tx) => {
      const panel = await tx.query<{ id: string }>(
        `select id from queue_panels where id=$1::uuid and clinic_id=$2 and deleted_at is null`,
        [panelId, ctx.clinicId],
      );
      if (!panel[0]) throw new ActionError('Painel não encontrado.');
      await tx.query(`update queue_panel_tokens set revoked_at=now() where panel_id=$1::uuid and revoked_at is null`, [panelId]);
      await tx.query(
        `insert into queue_panel_tokens (clinic_id, panel_id, token_hash, expires_at, created_by)
         values ($1,$2::uuid,$3, now() + ($4::int || ' hours')::interval, $5::uuid)`,
        [ctx.clinicId, panelId, hash, hours, ctx.userId],
      );
    });
    revalidatePath('/app/chamador/paineis');
    redirect(`${BACK}/paineis?novo=${encodeURIComponent(token)}&msg=${encodeURIComponent('Token gerado. Copie agora:')}`);
  } catch (error) { fail(error, `${BACK}/paineis`); }
}

export async function revokePanelTokenAction(formData: FormData) {
  const access = await guardAction('chamador', 'clinic_chamador:panels', `${BACK}/paineis`);
  const panelId = String(formData.get('panelId') ?? '');
  if (!isUuid(panelId)) fail(new ActionError('Painel inválido.'), `${BACK}/paineis`);
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, (tx) =>
      tx.query(`update queue_panel_tokens set revoked_at=now()
                 where panel_id=$1::uuid and clinic_id=$2 and revoked_at is null`,
        [panelId, access.user.activeClinicId]),
    );
    ok('Acesso revogado.', `${BACK}/paineis`);
  } catch (error) { fail(error, `${BACK}/paineis`); }
}

// --------------------------------------------------------------- Especialidades
const specialtySchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2, 'Nome da especialidade obrigatório.').max(120, 'Nome muito longo.'),
  content: z.string().trim().max(4000, 'Conteúdo muito longo (máximo 4000 caracteres).').optional(),
  prefix: z.string().trim().regex(/^[A-Z]{1,4}$/, 'Prefixo: 1 a 4 letras maiúsculas.').or(z.literal('')).optional(),
  origin: z.string().trim().max(120, 'Origem muito longa.').optional(),
});

/** Cria ou atualiza uma especialidade (nome, conteúdo, prefixo e origem). */
export async function saveSpecialtyAction(formData: FormData) {
  const back = `${BACK}/especialidades`;
  const access = await guardAction('chamador', 'clinic_chamador:manage', back);
  const parsed = specialtySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'), back);
  }
  const d = parsed.data;
  const id = clean(d.id);
  if (id && !isUuid(id)) fail(new ActionError('Especialidade inválida.'), back);
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  try {
    await withTenant(ctx, async (tx) => {
      if (id) {
        const before = await tx.query(
          `select id, name, content, prefix, origin from queue_specialties where id=$1::uuid and clinic_id=$2`,
          [id, ctx.clinicId],
        );
        if (before.length === 0) throw new ActionError('Especialidade não encontrada.');
        await tx.query(
          `update queue_specialties
              set name=$3, content=$4, prefix=$5, origin=$6,
                  active=true, updated_at=now(), updated_by=$7::uuid
            where id=$1::uuid and clinic_id=$2`,
          [id, ctx.clinicId, d.name, clean(d.content), clean(d.prefix), clean(d.origin), ctx.userId],
        );
        await audit(tx, ctx, 'update', 'queue_specialties', id, before[0], {
          name: d.name, content: clean(d.content), prefix: clean(d.prefix), origin: clean(d.origin),
        });
      } else {
        const rows = await tx.query<{ id: string }>(
          `insert into queue_specialties (clinic_id, name, content, prefix, origin, created_by)
           values ($1,$2,$3,$4,$5,$6::uuid) returning id`,
          [ctx.clinicId, d.name, clean(d.content), clean(d.prefix), clean(d.origin), ctx.userId],
        );
        await audit(tx, ctx, 'insert', 'queue_specialties', rows[0].id, null, {
          name: d.name, content: clean(d.content), prefix: clean(d.prefix), origin: clean(d.origin),
        });
      }
    });
    ok(id ? 'Especialidade atualizada.' : 'Especialidade cadastrada.', back);
  } catch (error) { fail(error, back); }
}

/** Exclui a especialidade do catálogo permanentemente (tenant-scoped). */
export async function deleteSpecialtyAction(formData: FormData) {
  const back = `${BACK}/especialidades`;
  const access = await guardAction('chamador', 'clinic_chamador:manage', back);
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail(new ActionError('Especialidade inválida.'), back);
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  try {
    await withTenant(ctx, async (tx) => {
      const before = await tx.query(
        `select id, name, content from queue_specialties where id=$1::uuid and clinic_id=$2`,
        [id, ctx.clinicId],
      );
      if (before.length === 0) throw new ActionError('Especialidade não encontrada.');
      await tx.query(`delete from queue_specialties where id=$1::uuid and clinic_id=$2`, [id, ctx.clinicId]);
      await audit(tx, ctx, 'delete', 'queue_specialties', id, before[0], null);
    });
    ok('Especialidade excluída.', back);
  } catch (error) { fail(error, back); }
}
