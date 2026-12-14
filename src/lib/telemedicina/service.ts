import "server-only";

import { withTenant, trustedQuery } from "@/lib/db";
import { createHash, randomBytes } from 'node:crypto';
import type { TelemedicineSessionRow, TelemedicineSettings } from "./types";

export async function getTelemedicineSettings(userId: string, clinicId: string): Promise<TelemedicineSettings | null> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<TelemedicineSettings>(
      `select clinic_id::text, enabled, provider, livekit_url, recording_enabled,
              waiting_room_enabled, consent_required, max_participants, default_room_duration_min
         from telemedicine_settings
        where clinic_id = $1::uuid
        limit 1`,
      [clinicId],
    );
    return rows[0] ?? null;
  });
}

export async function upsertTelemedicineSettings(userId: string, clinicId: string, input: {
  enabled: boolean;
  waitingRoomEnabled: boolean;
  consentRequired: boolean;
  recordingEnabled: boolean;
  maxParticipants: number;
  defaultRoomDurationMin: number;
}): Promise<void> {
  await withTenant({ userId, clinicId }, async (tx) => {
    await tx.query(
      `insert into telemedicine_settings
         (clinic_id, enabled, provider, waiting_room_enabled, consent_required, recording_enabled, max_participants, default_room_duration_min, created_by, updated_by)
       values ($1::uuid,$2,'livekit',$3,$4,$5,$6,$7,$8::uuid,$8::uuid)
       on conflict (clinic_id) do update
         set enabled = excluded.enabled,
             waiting_room_enabled = excluded.waiting_room_enabled,
             consent_required = excluded.consent_required,
             recording_enabled = excluded.recording_enabled,
             max_participants = excluded.max_participants,
             default_room_duration_min = excluded.default_room_duration_min,
             updated_by = excluded.updated_by,
             updated_at = now()`,
      [clinicId, input.enabled, input.waitingRoomEnabled, input.consentRequired, input.recordingEnabled, input.maxParticipants, input.defaultRoomDurationMin, userId],
    );
  });
}

export async function listTelemedicineSessions(userId: string, clinicId: string, limit = 50): Promise<TelemedicineSessionRow[]> {
  return withTenant({ userId, clinicId }, async (tx) => {
    return tx.query<TelemedicineSessionRow>(
      `select s.id, s.clinic_id::text, s.appointment_id::text, s.unit_id::text, s.patient_id::text, s.professional_id::text,
              s.room_name, s.status, s.scheduled_start::text, s.scheduled_end::text,
              s.started_at::text, s.ended_at::text, s.duration_seconds,
              s.patient_joined_at::text, s.professional_joined_at::text,
              s.recording_status, s.consent_captured_at::text, s.notes, s.cancellation_reason,
              s.created_at::text, s.updated_at::text,
              p.full_name as patient_name,
              prof.full_name as professional_name,
              u.name as unit_name,
              a.status::text as appointment_status,
              a.type::text as appointment_type
         from telemedicine_sessions s
         join patients p on p.id = s.patient_id
         join professionals prof on prof.id = s.professional_id
         join clinic_units u on u.id = s.unit_id
         join appointments a on a.id = s.appointment_id
        where s.clinic_id = $1::uuid
        order by s.scheduled_start desc
        limit $2`,
      [clinicId, limit],
    );
  });
}

export async function getTelemedicineSession(userId: string, clinicId: string, sessionId: string): Promise<TelemedicineSessionRow | null> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<TelemedicineSessionRow>(
      `select s.id, s.clinic_id::text, s.appointment_id::text, s.unit_id::text, s.patient_id::text, s.professional_id::text,
              s.room_name, s.status, s.scheduled_start::text, s.scheduled_end::text,
              s.started_at::text, s.ended_at::text, s.duration_seconds,
              s.patient_joined_at::text, s.professional_joined_at::text,
              s.recording_status, s.consent_captured_at::text, s.notes, s.cancellation_reason,
              s.created_at::text, s.updated_at::text,
              p.full_name as patient_name,
              prof.full_name as professional_name,
              u.name as unit_name,
              a.status::text as appointment_status,
              a.type::text as appointment_type
         from telemedicine_sessions s
         join patients p on p.id = s.patient_id
         join professionals prof on prof.id = s.professional_id
         join clinic_units u on u.id = s.unit_id
         join appointments a on a.id = s.appointment_id
        where s.clinic_id = $1::uuid and s.id = $2::uuid
        limit 1`,
      [clinicId, sessionId],
    );
    return rows[0] ?? null;
  });
}

export async function listEligibleAppointmentsForTelemedicine(userId: string, clinicId: string) {
  return withTenant({ userId, clinicId }, async (tx) => {
    return tx.query<{ id: string; label: string }>(
      `select a.id,
              to_char(a.scheduled_start at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') || ' - ' || p.full_name || ' (' || prof.full_name || ')' as label
         from appointments a
         join patients p on p.id = a.patient_id
         join professionals prof on prof.id = a.professional_id
         left join telemedicine_sessions s on s.appointment_id = a.id
        where a.clinic_id = $1::uuid
          and s.id is null
          and a.status in ('agendada','confirmada','aguardando')
        order by a.scheduled_start desc
        limit 100`,
      [clinicId],
    );
  });
}

export async function createTelemedicineSession(userId: string, clinicId: string, appointmentId: string): Promise<{ id: string }> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const appt = await tx.query<{
      id: string; unit_id: string; patient_id: string; professional_id: string;
      scheduled_start: string; scheduled_end: string;
    }>(
      `select id, unit_id::text, patient_id::text, professional_id::text,
              scheduled_start::text, scheduled_end::text
         from appointments
        where id = $1::uuid and clinic_id = $2::uuid
        limit 1`,
      [appointmentId, clinicId],
    );
    const a = appt[0];
    if (!a) throw new Error('Consulta nao encontrada.');

    const existing = await tx.query<{ id: string }>(
      `select id from telemedicine_sessions where appointment_id = $1::uuid limit 1`,
      [appointmentId],
    );
    if (existing[0]) return { id: existing[0].id };

    const roomName = `clinicos-${clinicId.slice(0, 8)}-${appointmentId.slice(0, 8)}`;
    const rows = await tx.query<{ id: string }>(
      `insert into telemedicine_sessions
         (clinic_id, appointment_id, unit_id, patient_id, professional_id, room_name, status, scheduled_start, scheduled_end, created_by, updated_by)
       values ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,'agendada',$7::timestamptz,$8::timestamptz,$9::uuid,$9::uuid)
       returning id`,
      [clinicId, a.id, a.unit_id, a.patient_id, a.professional_id, roomName, a.scheduled_start, a.scheduled_end, userId],
    );
    const sessionId = rows[0].id;

    await tx.query(
      `insert into telemedicine_rooms (clinic_id, session_id, provider, room_name, status)
       values ($1::uuid,$2::uuid,'livekit',$3,'pending')`,
      [clinicId, sessionId, roomName],
    );

    await tx.query(
      `update appointments set attendance_mode = 'telemedicina', updated_at = now() where id = $1::uuid and clinic_id = $2::uuid`,
      [appointmentId, clinicId],
    );

    await tx.query(
      `insert into telemedicine_events (clinic_id, session_id, actor_user_id, event_type, payload)
       values ($1::uuid,$2::uuid,$3::uuid,'session_created', $4::jsonb)`,
      [clinicId, sessionId, userId, JSON.stringify({ appointmentId })],
    );

    return { id: sessionId };
  });
}

export async function updateTelemedicineSessionStatus(userId: string, clinicId: string, sessionId: string, status: string, reason?: string | null): Promise<void> {
  const allowed = new Set(['agendada','sala_espera','em_andamento','concluida','cancelada','nao_compareceu','erro']);
  if (!allowed.has(status)) throw new Error('Status invalido.');
  await withTenant({ userId, clinicId }, async (tx) => {
    await tx.query(
      `update telemedicine_sessions
          set status = $3,
              updated_at = now(),
              updated_by = $4::uuid,
              started_at = case when $3 = 'em_andamento' then coalesce(started_at, now()) else started_at end,
              ended_at = case when $3 in ('concluida','cancelada','nao_compareceu','erro') then coalesce(ended_at, now()) else ended_at end,
              duration_seconds = case when $3 in ('concluida','cancelada','nao_compareceu','erro') and started_at is not null
                then extract(epoch from (now() - started_at))::int else duration_seconds end,
              cancellation_reason = case when $3 = 'cancelada' then $5 else cancellation_reason end,
              cancelled_by = case when $3 = 'cancelada' then $4::uuid else cancelled_by end
        where id = $1::uuid and clinic_id = $2::uuid`,
      [sessionId, clinicId, status, userId, reason ?? null],
    );
    await tx.query(
      `insert into telemedicine_events (clinic_id, session_id, actor_user_id, event_type, payload)
       values ($1::uuid,$2::uuid,$3::uuid,'status_changed',$4::jsonb)`,
      [clinicId, sessionId, userId, JSON.stringify({ status, reason: reason ?? null })],
    );
  });
}

export async function recordTelemedicineConsent(userId: string, clinicId: string, sessionId: string, input: { granted: boolean; consentType?: string }): Promise<void> {
  const consentType = input.consentType ?? 'teleconsulta';
  await withTenant({ userId, clinicId }, async (tx) => {
    const s = await tx.query<{ patient_id: string }>(`select patient_id::text from telemedicine_sessions where id=$1::uuid and clinic_id=$2::uuid limit 1`, [sessionId, clinicId]);
    if (!s[0]) throw new Error('Sessao nao encontrada.');
    await tx.query(
      `insert into telemedicine_consents (clinic_id, session_id, patient_id, user_id, consent_type, granted, granted_at, consent_text_version)
       values ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,$6, case when $6 then now() else null end, 'v1')`,
      [clinicId, sessionId, s[0].patient_id, userId, consentType, input.granted],
    );
    if (input.granted && consentType === 'teleconsulta') {
      await tx.query(`update telemedicine_sessions set consent_captured_at = coalesce(consent_captured_at, now()), updated_at=now() where id=$1::uuid and clinic_id=$2::uuid`, [sessionId, clinicId]);
    }
    await tx.query(
      `insert into telemedicine_events (clinic_id, session_id, actor_user_id, event_type, payload)
       values ($1::uuid,$2::uuid,$3::uuid,'consent_recorded',$4::jsonb)`,
      [clinicId, sessionId, userId, JSON.stringify({ consentType, granted: input.granted })],
    );
  });
}


export async function registerWaitingRoomEntry(userId: string, clinicId: string, sessionId: string): Promise<void> {
  await withTenant({ userId, clinicId }, async (tx) => {
    const s = await tx.query<{ id: string }>(
      `select id from telemedicine_sessions where id=$1::uuid and clinic_id=$2::uuid limit 1`,
      [sessionId, clinicId],
    );
    if (!s[0]) return;
    await tx.query(
      `insert into telemedicine_waiting_room (clinic_id, session_id, status, metadata)
       values ($1::uuid,$2::uuid,'waiting',$3::jsonb)`,
      [clinicId, sessionId, JSON.stringify({ source: 'clinic_user', userId })],
    );
    await tx.query(
      `update telemedicine_sessions set status='sala_espera', updated_at=now(), updated_by=$3::uuid where id=$1::uuid and clinic_id=$2::uuid and status='agendada'`,
      [sessionId, clinicId, userId],
    );
    await tx.query(
      `insert into telemedicine_events (clinic_id, session_id, actor_user_id, event_type, payload)
       values ($1::uuid,$2::uuid,$3::uuid,'waiting_room_entered',$4::jsonb)`,
      [clinicId, sessionId, userId, JSON.stringify({ source: 'clinic_user' })],
    );
  });
}


export async function createTelemedicineInvite(userId: string, clinicId: string, sessionId: string, role: 'patient'|'professional'|'assistant'|'guest' = 'patient') {
  return withTenant({ userId, clinicId }, async (tx) => {
    const token = randomBytes(24).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 6).toISOString();
    await tx.query(
      `insert into telemedicine_invitations (clinic_id, session_id, participant_role, token_hash, expires_at, created_by)
       values ($1::uuid,$2::uuid,$3,$4,$5::timestamptz,$6::uuid)`,
      [clinicId, sessionId, role, tokenHash, expiresAt, userId],
    );
    return { token, expiresAt };
  });
}

export async function getTelemedicineSessionMetrics(userId: string, clinicId: string) {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<{ total: string; concluidas: string; canceladas: string; avg_duration_seconds: string | null }>(
      `select count(*)::text as total,
              count(*) filter (where status='concluida')::text as concluidas,
              count(*) filter (where status='cancelada')::text as canceladas,
              avg(duration_seconds)::text as avg_duration_seconds
         from telemedicine_sessions where clinic_id=$1::uuid`,
      [clinicId],
    );
    return rows[0] ?? { total: '0', concluidas: '0', canceladas: '0', avg_duration_seconds: null };
  });
}


export async function resolveTelemedicineInvite(token: string) {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const rows = await trustedQuery<{ session_id: string; clinic_id: string; participant_role: string; expires_at: string; revoked_at: string | null; status: string; patient_name: string; professional_name: string; scheduled_start: string; room_name: string }>(
    `select i.session_id::text, i.clinic_id::text, i.participant_role, i.expires_at::text, i.revoked_at::text, s.status,
            p.full_name as patient_name, prof.full_name as professional_name, s.scheduled_start::text, s.room_name
       from telemedicine_invitations i
       join telemedicine_sessions s on s.id = i.session_id
       join patients p on p.id = s.patient_id
       join professionals prof on prof.id = s.professional_id
      where i.token_hash = $1
      limit 1`,
    [tokenHash],
  );
  const row = rows[0];
  if (!row) return null;
  if (row.revoked_at) return { ...row, invalid: 'revoked' as const };
  if (new Date(row.expires_at).getTime() < Date.now()) return { ...row, invalid: 'expired' as const };
  if (['cancelada','concluida','erro','nao_compareceu'].includes(row.status)) return { ...row, invalid: 'closed' as const };
  return { ...row, invalid: null };
}
