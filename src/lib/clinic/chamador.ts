import 'server-only';

import { withTenant } from '@/lib/db';

export interface ChamadorCtx {
  userId: string;
  clinicId: string;
}

export interface TicketItem {
  id: string;
  appointment_id: string;
  patient_id: string;
  patient_name: string;
  professional_id: string | null;
  professional_name: string | null;
  unit_id: string;
  unit_name: string;
  specialty: string;
  prefix: string;
  number: number;
  ticket: string;
  room: string | null;
  status: string;
  scheduled_start: string;
  check_in_at: string | null;
  called_at: string | null;
  present_at: string | null;
  started_at: string | null;
  finished_at: string | null;
  cancelled_at: string | null;
}

export interface CallItem {
  id: string;
  call_type: string;
  ticket_text: string;
  patient_name: string;
  room: string | null;
  specialty: string;
  unit_name: string;
  called_by_name: string | null;
  called_at: string;
}

const TICKET_SELECT = `
  select t.id, t.appointment_id, t.patient_id, p.full_name as patient_name,
         t.professional_id, pr.full_name as professional_name,
         t.unit_id, u.name as unit_name, t.specialty, t.prefix, t.number,
         t.ticket, t.room, t.status,
         to_char(a.scheduled_start at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as scheduled_start,
         to_char(t.check_in_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as check_in_at,
         to_char(t.called_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as called_at,
         to_char(t.present_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as present_at,
         to_char(t.started_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as started_at,
         to_char(t.finished_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as finished_at,
         to_char(t.cancelled_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS') as cancelled_at
    from queue_tickets t
    join patients p on p.id = t.patient_id
    join appointments a on a.id = t.appointment_id
    join clinic_units u on u.id = t.unit_id
    left join professionals pr on pr.id = t.professional_id
   where t.deleted_at is null
`;

export async function listTickets(
  ctx: ChamadorCtx,
  filters: { unitId?: string; specialty?: string; status?: string; q?: string } = {},
): Promise<TicketItem[]> {
  const where: string[] = [`t.clinic_id = $1`];
  const params: unknown[] = [ctx.clinicId];
  if (filters.unitId) { params.push(filters.unitId); where.push(`t.unit_id = $${params.length}::uuid`); }
  if (filters.specialty) { params.push(filters.specialty); where.push(`t.specialty = $${params.length}`); }
  if (filters.status) { params.push(filters.status); where.push(`t.status = $${params.length}`); }
  if (filters.q) { params.push(`%${filters.q}%`); where.push(`(p.full_name ilike $${params.length} or t.ticket ilike $${params.length})`); }
  return withTenant(ctx, (tx) =>
    tx.query<TicketItem>(
      `${TICKET_SELECT} and ${where.join(' and ')}
       order by case t.status when 'called' then 0 when 'waiting' then 1 else 2 end,
                t.called_at desc nulls last, t.created_at asc
       limit 300`,
      params,
    ),
  );
}

/** Unidades nas quais o usuário possui vínculo (ou todas, se não houver restrição). */
export async function listAllowedUnits(ctx: ChamadorCtx): Promise<Array<{ id: string; name: string }>> {
  return withTenant(ctx, (tx) =>
    tx.query<{ id: string; name: string }>(
      `select u.id, u.name
         from clinic_units u
        where u.clinic_id = $1
          and (
            exists (select 1 from membership_units mu
                     where mu.clinic_id = $1 and mu.unit_id = u.id and mu.membership_id in (
                       select m.id from clinic_memberships m
                        where m.user_id = $2 and m.clinic_id = $1 and m.status = 'ativo'))
            or not exists (select 1 from membership_units mu2
                            where mu2.clinic_id = $1 and mu2.membership_id in (
                              select m2.id from clinic_memberships m2
                               where m2.user_id = $2 and m2.clinic_id = $1 and m2.status = 'ativo'))
          )
        order by u.name`,
      [ctx.clinicId, ctx.userId],
    ),
  );
}

export interface RoomItem {
  id: string;
  name: string;
  type: string;
  internal_code: string | null;
  arrow_direction: string | null;
}

export async function listRooms(ctx: ChamadorCtx): Promise<RoomItem[]> {
  return withTenant(ctx, (tx) =>
    tx.query<RoomItem>(
      `select id, name, type::text as type, internal_code, arrow_direction
         from clinic_units
        where clinic_id = $1 order by type, name`,
      [ctx.clinicId],
    ),
  );
}

export async function listSpecialties(ctx: ChamadorCtx): Promise<string[]> {
  const rows = await withTenant(ctx, (tx) =>
    tx.query<{ specialty: string }>(
      `select distinct name as specialty from queue_specialties
        where clinic_id = $1 and active
        union
       select distinct unnest(specialties) as specialty
         from professionals where clinic_id = $1 and status = 'ativo'
        union
       select distinct specialty from queue_settings
        where clinic_id = $1 and deleted_at is null and specialty <> ''
        order by 1`,
      [ctx.clinicId],
    ),
  );
  return rows.map((r) => r.specialty);
}

export interface SpecialtyItem {
  id: string;
  name: string;
  content: string | null;
  active: boolean;
  prefix: string | null;
  origin: string;
  professional_count: number;
  professionals: string[];
}

/** Catálogo de especialidades do chamador, com conteúdo e origem. */
export async function listSpecialtyItems(ctx: ChamadorCtx): Promise<SpecialtyItem[]> {
  return withTenant(ctx, (tx) =>
    tx.query<SpecialtyItem>(
      `select sp.id, sp.name, sp.content, sp.active,
              coalesce(sp.prefix, (select s.prefix from queue_settings s
                where s.clinic_id = sp.clinic_id and s.specialty = sp.name
                  and s.deleted_at is null
                order by (s.unit_id is null) desc, s.updated_at desc limit 1)) as prefix,
              coalesce(sp.origin, case
                when exists (select 1 from queue_settings s
                  where s.clinic_id = sp.clinic_id and s.specialty = sp.name and s.deleted_at is null)
                  and exists (select 1 from professionals p
                    where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties))
                then 'Configuração + profissionais'
                when exists (select 1 from queue_settings s
                  where s.clinic_id = sp.clinic_id and s.specialty = sp.name and s.deleted_at is null)
                then 'Configuração de senhas'
                when exists (select 1 from professionals p
                  where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties))
                then 'Profissionais'
                else 'Cadastro manual'
              end) as origin,
              (select count(*)::int from professionals p
                where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties)) as professional_count,
              coalesce((
                select array_agg(p.full_name order by p.full_name)
                  from professionals p
                 where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties)
              ), '{}'::text[]) as professionals
         from queue_specialties sp
        where sp.clinic_id = $1
        order by sp.name`,
      [ctx.clinicId],
    ),
  );
}

export async function getSpecialtyItem(
  ctx: ChamadorCtx,
  id: string,
): Promise<SpecialtyItem | null> {
  const rows = await withTenant(ctx, (tx) =>
    tx.query<SpecialtyItem>(
      `select sp.id, sp.name, sp.content, sp.active,
              coalesce(sp.prefix, (select s.prefix from queue_settings s
                where s.clinic_id = sp.clinic_id and s.specialty = sp.name
                  and s.deleted_at is null
                order by (s.unit_id is null) desc, s.updated_at desc limit 1)) as prefix,
              (select count(*)::int from professionals p
                where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties)) as professional_count,
              coalesce((
                select array_agg(p.full_name order by p.full_name)
                  from professionals p
                 where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties)
              ), '{}'::text[]) as professionals,
              coalesce(sp.origin, 'Cadastro manual') as origin
         from queue_specialties sp
        where sp.clinic_id = $1 and sp.id = $2::uuid
        limit 1`,
      [ctx.clinicId, id],
    ),
  );
  return rows[0] ?? null;
}

export async function listCalls(
  ctx: ChamadorCtx,
  filters: { unitId?: string; limit?: number } = {},
): Promise<CallItem[]> {
  const where = ['c.clinic_id = $1'];
  const params: unknown[] = [ctx.clinicId];
  if (filters.unitId) { params.push(filters.unitId); where.push(`c.unit_id = $${params.length}::uuid`); }
  params.push(filters.limit ?? 100);
  return withTenant(ctx, (tx) =>
    tx.query<CallItem>(
      `select c.id, c.call_type, c.ticket_text, c.patient_name, c.room, c.specialty,
              u.name as unit_name, us.full_name as called_by_name,
              to_char(c.called_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI:SS') as called_at
         from queue_calls c
         join clinic_units u on u.id = c.unit_id
         left join users us on us.id = c.called_by
        where ${where.join(' and ')}
        order by c.called_at desc limit $${params.length}`,
      params,
    ),
  );
}

export interface SettingItem {
  id: string;
  unit_id: string | null;
  unit_name: string | null;
  specialty: string;
  prefix: string;
  start_number: number;
  display_format: string;
  sound_enabled: boolean;
  volume: string;
  voice_name: string | null;
  speech_rate: string;
  alert_delay_ms: number;
  repeat_count: number;
  active: boolean;
}

export async function listSettings(ctx: ChamadorCtx): Promise<SettingItem[]> {
  return withTenant(ctx, (tx) =>
    tx.query<SettingItem>(
      `select s.id, s.unit_id, u.name as unit_name, s.specialty, s.prefix, s.start_number,
              s.display_format, s.sound_enabled, s.volume::text as volume,
              s.voice_name, s.speech_rate::text as speech_rate, s.alert_delay_ms,
              s.repeat_count, s.active
         from queue_settings s left join clinic_units u on u.id = s.unit_id
        where s.clinic_id = $1 and s.deleted_at is null
        order by u.name nulls first, s.specialty`,
      [ctx.clinicId],
    ),
  );
}

export async function getSettingFor(
  ctx: ChamadorCtx,
  unitId: string,
  specialty: string,
): Promise<{ prefix: string; start_number: number; display_format: string }> {
  const rows = await withTenant(ctx, (tx) =>
    tx.query<{ prefix: string; start_number: number; display_format: string }>(
      `select prefix, start_number, display_format
         from queue_settings
        where clinic_id = $1 and active and deleted_at is null
          and (unit_id = $2::uuid or unit_id is null)
          and (specialty = $3 or specialty = '')
        order by (unit_id is null) asc, (specialty = '') asc
        limit 1`,
      [ctx.clinicId, unitId, specialty],
    ),
  );
  return rows[0] ?? { prefix: 'C', start_number: 1, display_format: 'full' };
}

export interface PanelItem {
  id: string;
  name: string;
  unit_id: string | null;
  unit_name: string | null;
  specialty: string | null;
  active: boolean;
  display_format: string;
  sound_enabled: boolean;
  volume: string;
  voice_name: string | null;
  speech_rate: string;
  alert_delay_ms: number;
  repeat_count: number;
  show_history: number;
  video_source: string;
  video_url: string | null;
  video_file_name: string | null;
  video_has_content: boolean;
  bg_image_name: string | null;
  bg_image_has_content: boolean;
  theme: Record<string, string>;
  spotlight_seconds: number;
  last_seen_at: string | null;
  has_token: boolean;
  token_expires_at: string | null;
  token_revoked: boolean;
}

export async function listPanels(ctx: ChamadorCtx): Promise<PanelItem[]> {
  return withTenant(ctx, (tx) =>
    tx.query<PanelItem>(
      `select p.id, p.name, p.unit_id, u.name as unit_name, p.specialty, p.active,
              p.display_format, p.sound_enabled, p.volume::text as volume,
              p.voice_name, p.speech_rate::text as speech_rate, p.alert_delay_ms,
              p.repeat_count, p.show_history, p.video_source, p.video_url, p.video_file_name, (p.video_content is not null) as video_has_content,
              p.bg_image_name, (p.bg_image_content is not null) as bg_image_has_content, coalesce(p.theme, '{}'::jsonb) as theme,
              p.spotlight_seconds,
              to_char(p.last_seen_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI:SS') as last_seen_at,
              exists (select 1 from queue_panel_tokens t where t.panel_id = p.id) as has_token,
              (select max(to_char(t.expires_at at time zone 'America/Sao_Paulo','DD/MM/YYYY HH24:MI'))
                 from queue_panel_tokens t where t.panel_id = p.id) as token_expires_at,
              coalesce((select bool_and(t.revoked_at is not null) from queue_panel_tokens t where t.panel_id = p.id), false) as token_revoked
         from queue_panels p left join clinic_units u on u.id = p.unit_id
        where p.clinic_id = $1 and p.deleted_at is null
        order by u.name, p.name`,
      [ctx.clinicId],
    ),
  );
}

/** Snapshot autenticado (recepção/profissional) com os mesmos campos do painel. */
export async function getAuthenticatedSnapshot(
  ctx: ChamadorCtx,
  unitId?: string,
): Promise<{
  active: TicketItem[];
  waiting: number;
  called: number;
  inService: number;
  noShow: number;
  lastCalls: CallItem[];
}> {
  return withTenant(ctx, async (tx) => {
    // Todas as consultas acontecem DENTRO desta transação: chamar listAllowedUnits
    // ou listCalls aqui abriria withTenant aninhado e travaria o PGlite.
    const units = await tx.query<{ id: string }>(
      `select u.id
         from clinic_units u
        where u.clinic_id = $1
          and (
            exists (select 1 from membership_units mu
                     where mu.clinic_id = $1 and mu.unit_id = u.id and mu.membership_id in (
                       select m.id from clinic_memberships m
                        where m.user_id = $2 and m.clinic_id = $1 and m.status = 'ativo'))
            or not exists (select 1 from membership_units mu2
                            where mu2.clinic_id = $1 and mu2.membership_id in (
                              select m2.id from clinic_memberships m2
                               where m2.user_id = $2 and m2.clinic_id = $1 and m2.status = 'ativo'))
          )`,
      [ctx.clinicId, ctx.userId],
    );
    const allowed = units.map((u) => u.id);
    const scoped = unitId && allowed.includes(unitId) ? [unitId] : allowed;
    if (scoped.length === 0) {
      return { active: [], waiting: 0, called: 0, inService: 0, noShow: 0, lastCalls: [] };
    }
    const rows = await tx.query(
      `${TICKET_SELECT} and t.clinic_id = $1 and t.unit_id = any($2::uuid[])
         and t.status in ('waiting','called','present','in_service')
       order by case t.status when 'called' then 0 when 'waiting' then 1 else 2 end, t.created_at
       limit 100`,
      [ctx.clinicId, scoped],
    );
    const counts = await tx.query<{ status: string; n: string }>(
      `select status, count(*)::text as n from queue_tickets
        where clinic_id = $1 and unit_id = any($2::uuid[]) and deleted_at is null
        group by status`,
      [ctx.clinicId, scoped],
    );
    const byStatus = Object.fromEntries(counts.map((r) => [r.status, Number(r.n)]));
    const lastCalls = await tx.query<CallItem>(
      `select c.id, c.call_type, c.ticket_text, c.patient_name, c.room, c.specialty,
              u.name as unit_name, us.full_name as called_by_name,
              to_char(c.called_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI:SS') as called_at
         from queue_calls c
         join clinic_units u on u.id = c.unit_id
         left join users us on us.id = c.called_by
        where c.clinic_id = $1 ${unitId ? 'and c.unit_id = $3::uuid' : ''}
        order by c.called_at desc limit $2`,
      unitId ? [ctx.clinicId, 10, unitId] : [ctx.clinicId, 10],
    );
    return {
      active: rows as unknown as TicketItem[],
      waiting: byStatus.waiting ?? 0,
      called: byStatus.called ?? 0,
      inService: byStatus.in_service ?? 0,
      noShow: byStatus.no_show ?? 0,
      lastCalls,
    };
  });
}

export interface DashboardData {
  waiting: string;
  called: string;
  inService: string;
  noShow: string;
  completed: string;
  ticketsToday: string;
  panels: string;
  panelsOnline: string;
  bySpecialty: Array<{ specialty: string; waiting: string; called: string }>;
}

export async function getDashboard(
  ctx: ChamadorCtx,
  filters: { unitId?: string } = {},
): Promise<DashboardData> {
  return withTenant(ctx, async (tx) => {
    const unit = filters.unitId ? ' and unit_id = $2::uuid' : '';
    const params = filters.unitId ? [ctx.clinicId, filters.unitId] : [ctx.clinicId];
    const totals = await tx.query<Record<string, string>>(
      `select
         count(*) filter (where status='waiting')::text as waiting,
         count(*) filter (where status='called')::text as called,
         count(*) filter (where status='in_service')::text as in_service,
         count(*) filter (where status='no_show')::text as no_show,
         count(*) filter (where status='completed')::text as completed,
         count(*)::text as tickets_today
       from queue_tickets
       where clinic_id=$1 and deleted_at is null and ticket_day = current_date ${unit}`,
      params,
    );
    const panels = await tx.query<Record<string, string>>(
      `select count(*)::text as panels,
              count(*) filter (where last_seen_at > now() - interval '30 seconds')::text as panels_online
         from queue_panels where clinic_id=$1 and active and deleted_at is null`,
      [ctx.clinicId],
    );
    const bySpecialty = await tx.query<{ specialty: string; waiting: string; called: string }>(
      `select specialty,
              count(*) filter (where status='waiting')::text as waiting,
              count(*) filter (where status='called')::text as called
         from queue_tickets
        where clinic_id=$1 and deleted_at is null and ticket_day = current_date ${unit}
        group by specialty order by specialty`,
      params,
    );
    const t = totals[0] ?? {};
    const p = panels[0] ?? {};
    return {
      waiting: t.waiting ?? '0', called: t.called ?? '0', inService: t.in_service ?? '0',
      noShow: t.no_show ?? '0', completed: t.completed ?? '0', ticketsToday: t.tickets_today ?? '0',
      panels: p.panels ?? '0', panelsOnline: p.panels_online ?? '0', bySpecialty,
    };
  });
}
