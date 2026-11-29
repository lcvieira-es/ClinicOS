-- =============================================================================
-- ClinicOS · 022 · Módulo Chamador (filas e senhas por unidade/especialidade)
-- =============================================================================
-- Senhas derivadas de `appointments` (aguardando/check-in). Contadores
-- independentes por clínica, unidade, especialidade e dia. Todas as tabelas
-- operacionais são tenant-scoped e protegidas por RLS.
-- =============================================================================

-- Configurações de senha/áudio por escopo ------------------------------------
create table queue_settings (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  unit_id           uuid references clinic_units(id) on delete cascade,
  specialty         text not null default '',
  prefix            text not null default 'C' check (prefix ~ '^[A-Z]{1,4}$'),
  start_number      integer not null default 1 check (start_number >= 0),
  display_format    text not null default 'full' check (display_format in ('full','short')),
  show_room         boolean not null default true,
  sound_enabled     boolean not null default true,
  volume            numeric(4,3) not null default 0.800 check (volume >= 0 and volume <= 1),
  voice_name        text,
  speech_rate       numeric(4,2) not null default 1.00 check (speech_rate >= 0.5 and speech_rate <= 2),
  alert_delay_ms    integer not null default 1200 check (alert_delay_ms >= 0 and alert_delay_ms <= 10000),
  repeat_count      integer not null default 2 check (repeat_count >= 1 and repeat_count <= 5),
  active            boolean not null default true,
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users(id) on delete set null,
  updated_by        uuid references users(id) on delete set null,
  deleted_at        timestamptz
);
create unique index queue_settings_scope_idx on queue_settings
  (clinic_id, coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid), specialty)
  where deleted_at is null;

-- Contadores atômicos ---------------------------------------------------------
create table queue_counters (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  unit_id     uuid not null references clinic_units(id) on delete cascade,
  specialty   text not null default '',
  day         date not null default current_date,
  last_number integer not null default 0 check (last_number >= 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (clinic_id, unit_id, specialty, day)
);

-- Senhas (uma por consulta) ---------------------------------------------------
create table queue_tickets (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  unit_id         uuid not null references clinic_units(id) on delete restrict,
  appointment_id  uuid not null references appointments(id) on delete restrict,
  patient_id      uuid not null references patients(id) on delete restrict,
  professional_id uuid references professionals(id) on delete set null,
  specialty       text not null default '',
  prefix          text not null default 'C' check (prefix ~ '^[A-Z]{1,4}$'),
  number          integer not null check (number > 0),
  ticket          text not null,
  ticket_day      date not null default current_date,
  room            text,
  status          text not null default 'waiting'
    check (status in ('waiting','called','present','in_service','completed','no_show','cancelled')),
  check_in_at     timestamptz,
  called_at       timestamptz,
  present_at      timestamptz,
  started_at      timestamptz,
  finished_at     timestamptz,
  closed_at       timestamptz,
  cancelled_at    timestamptz,
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users(id) on delete set null,
  updated_by      uuid references users(id) on delete set null,
  deleted_at      timestamptz,
  unique (clinic_id, appointment_id),
  unique (clinic_id, unit_id, specialty, ticket_day, number)
);
create index queue_tickets_board_idx on queue_tickets
  (clinic_id, unit_id, status, called_at) where deleted_at is null;
create index queue_tickets_history_idx on queue_tickets
  (clinic_id, ticket_day, created_at desc) where deleted_at is null;

-- Histórico de chamadas (rechamadas geram novas linhas) -----------------------
create table queue_calls (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  ticket_id       uuid not null references queue_tickets(id) on delete cascade,
  call_type       text not null default 'chamada' check (call_type in ('chamada','rechamada')),
  ticket_text     text not null,
  patient_name    text not null,
  room            text,
  specialty       text not null default '',
  unit_id         uuid not null references clinic_units(id) on delete restrict,
  professional_id uuid references professionals(id) on delete set null,
  called_by       uuid references users(id) on delete set null,
  called_at       timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create index queue_calls_recent_idx on queue_calls (clinic_id, unit_id, called_at desc);

-- Painéis públicos ------------------------------------------------------------
create table queue_panels (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  unit_id         uuid not null references clinic_units(id) on delete restrict,
  specialty       text,
  name            text not null,
  location        text,
  active          boolean not null default true,
  display_format  text not null default 'full' check (display_format in ('full','short')),
  show_history    integer not null default 5 check (show_history >= 0 and show_history <= 20),
  sound_enabled   boolean not null default true,
  volume          numeric(4,3) not null default 0.800 check (volume >= 0 and volume <= 1),
  voice_name      text,
  speech_rate     numeric(4,2) not null default 1.00 check (speech_rate >= 0.5 and speech_rate <= 2),
  alert_delay_ms  integer not null default 1200 check (alert_delay_ms >= 0 and alert_delay_ms <= 10000),
  repeat_count    integer not null default 2 check (repeat_count >= 1 and repeat_count <= 5),
  last_seen_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid references users(id) on delete set null,
  updated_by      uuid references users(id) on delete set null,
  deleted_at      timestamptz
);
create index queue_panels_clinic_idx on queue_panels (clinic_id, unit_id)
  where deleted_at is null;

-- Tokens individuais (somente hash) ------------------------------------------
create table queue_panel_tokens (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  panel_id    uuid not null references queue_panels(id) on delete cascade,
  token_hash  text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at  timestamptz not null,
  revoked_at  timestamptz,
  last_used_at timestamptz,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index queue_panel_tokens_panel_idx on queue_panel_tokens (panel_id)
  where revoked_at is null;

-- Auditoria operacional do chamador ------------------------------------------
create table queue_audit_logs (
  id            bigint generated always as identity primary key,
  clinic_id     uuid not null references clinics(id) on delete cascade,
  actor_user_id uuid references users(id) on delete set null,
  action        text not null,
  entity        text not null,
  entity_id     uuid,
  before_data   jsonb,
  after_data    jsonb,
  ip            text,
  user_agent    text,
  created_at    timestamptz not null default now()
);
create index queue_audit_logs_clinic_idx on queue_audit_logs (clinic_id, created_at desc);

-- Contador atômico e seguro ---------------------------------------------------
create or replace function app_chamador_next_ticket(
  p_clinic uuid, p_unit uuid, p_specialty text, p_prefix text, p_day date
) returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_number integer;
begin
  if not app_is_member_of_clinic(p_clinic)
     or not app_has_any_role(p_clinic, array['clinic_admin','receptionist','doctor']) then
    raise exception 'sem permissão para gerar senha';
  end if;
  perform pg_advisory_xact_lock(
    hashtext(p_clinic::text || '|' || p_unit::text || '|' || coalesce(p_specialty,'') || '|' || p_day::text)
  );
  insert into queue_counters (clinic_id, unit_id, specialty, day, last_number)
  values (p_clinic, p_unit, coalesce(p_specialty,''), p_day, 1)
  on conflict (clinic_id, unit_id, specialty, day)
  do update set last_number = queue_counters.last_number + 1, updated_at = now()
  returning last_number into v_number;
  return v_number;
end;
$$;

-- Snapshot público: valida token e devolve SOMENTE dados do escopo do painel --
create or replace function app_chamador_public_snapshot(p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_panel queue_panels%rowtype;
  v_ticket record;
  v_history jsonb;
begin
  select p.* into v_panel
    from queue_panel_tokens t
    join queue_panels p on p.id = t.panel_id and p.clinic_id = t.clinic_id
   where t.token_hash = p_token_hash
     and t.revoked_at is null
     and t.expires_at > now()
     and p.active
     and p.deleted_at is null;
  if not found then return null; end if;

  update queue_panel_tokens set last_used_at = now() where token_hash = p_token_hash;
  update queue_panels set last_seen_at = now() where id = v_panel.id;

  select t.*, p.full_name as patient_name into v_ticket
    from queue_tickets t
    join patients p on p.id = t.patient_id
   where t.clinic_id = v_panel.clinic_id
     and t.unit_id = v_panel.unit_id
     and (v_panel.specialty is null or t.specialty = v_panel.specialty)
     and t.status = 'called'
     and t.deleted_at is null
   order by t.called_at desc nulls last
   limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'ticket', c.ticket_text, 'patient', c.patient_name,
    'room', c.room, 'at', to_char(c.called_at at time zone 'America/Sao_Paulo', 'HH24:MI:SS')
  ) order by c.called_at desc), '[]'::jsonb)
    into v_history
    from (
      select * from queue_calls c
       where c.clinic_id = v_panel.clinic_id
         and c.unit_id = v_panel.unit_id
         and (v_panel.specialty is null or c.specialty = v_panel.specialty)
       order by c.called_at desc
       limit least(v_panel.show_history, 20)
    ) c;

  return jsonb_build_object(
    'clinic', (select display_name from clinics where id = v_panel.clinic_id),
    'panel', v_panel.name,
    'format', v_panel.display_format,
    'soundEnabled', v_panel.sound_enabled,
    'volume', v_panel.volume,
    'voiceName', v_panel.voice_name,
    'rate', v_panel.speech_rate,
    'alertDelayMs', v_panel.alert_delay_ms,
    'repeatCount', v_panel.repeat_count,
    'ticket', case when v_ticket.id is null then null else v_ticket.ticket end,
    'patient', case when v_ticket.id is null then null else v_ticket.patient_name end,
    'room', case when v_ticket.id is null then null else v_ticket.room end,
    'specialty', case when v_ticket.id is null then null else v_ticket.specialty end,
    'history', v_history,
    'serverTime', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI:SS')
  );
end;
$$;

--Nome completo do paciente no chamador (snapshot autenticado usa a mesma regra)
create or replace function app_chamador_patient_name(p_patient uuid)
returns text language sql stable security definer set search_path = public, pg_temp
as $$ select full_name from patients where id = p_patient $$;

-- Catálogo comercial ----------------------------------------------------------
insert into modules
  (key, name, description, category, audience, icon, route, is_core, is_plan, is_active, sort_order)
values
  ('clinic_chamador', 'Chamador', 'Filas, senhas e painéis de chamada por unidade e especialidade.',
   'operacao', 'clinica', 'bell-ring', '/app/chamador', false, true, true, 35)
on conflict (key) do update set
  name = excluded.name, description = excluded.description, category = excluded.category,
  audience = excluded.audience, icon = excluded.icon, route = excluded.route,
  is_plan = excluded.is_plan, is_active = excluded.is_active, sort_order = excluded.sort_order;

insert into module_features (module_id, key, name, description, sort_order)
select m.id, v.k, v.n, v.d, v.o
  from modules m
  cross join (values
    ('filas','Central de filas','Chamar, rechamar e gerenciar a fila da recepção',10),
    ('senhas','Senhas por especialidade','Contadores independentes por unidade e especialidade',20),
    ('paineis','Painéis públicos','Monitores com token individual e atualização automática',30),
    ('voz','Áudio e voz','Alerta sonoro e anúncio em português brasileiro',40)
  ) as v(k,n,d,o)
 where m.key = 'clinic_chamador'
on conflict (module_id, key) do update set
  name = excluded.name, description = excluded.description, sort_order = excluded.sort_order;

-- Professional e Enterprise recebem o módulo
insert into plan_modules (plan_id, module_id)
select pl.id, m.id
  from plans pl cross join modules m
 where m.key = 'clinic_chamador' and pl.slug in ('professional','enterprise')
on conflict do nothing;

-- Backfill: clínicas já ativas nesses planos recebem o módulo
insert into clinic_modules (clinic_id, module_id, enabled, source, activated_at)
select s.clinic_id, m.id, true, 'plano', now()
  from subscriptions s
  join plans pl on pl.id = s.plan_id
  cross join modules m
 where m.key = 'clinic_chamador'
   and pl.slug in ('professional','enterprise')
   and s.status <> 'cancelada'
on conflict (clinic_id, module_id) do update set
  enabled = true, source = 'plano', activated_at = coalesce(clinic_modules.activated_at, now());

-- Permissões ------------------------------------------------------------------
insert into permissions (module_id, key, action, description)
select m.id, v.key, split_part(v.key, ':', 2), v.description
  from modules m
  cross join (values
    ('clinic_chamador:view','Visualizar o chamador'),
    ('clinic_chamador:call','Chamar e rechamar pacientes'),
    ('clinic_chamador:manage','Configurar senhas, filas e painéis'),
    ('clinic_chamador:panels','Gerenciar painéis públicos')
  ) as v(key, description)
 where m.key = 'clinic_chamador'
on conflict (key) do update set module_id = excluded.module_id,
  action = excluded.action, description = excluded.description;

insert into role_permissions (role, permission_id)
select 'clinic_admin', p.id from permissions p where p.key like 'clinic_chamador:%'
on conflict do nothing;
insert into role_permissions (role, permission_id)
select 'receptionist', p.id from permissions p
 where p.key in ('clinic_chamador:view','clinic_chamador:call','clinic_chamador:panels')
on conflict do nothing;
insert into role_permissions (role, permission_id)
select 'doctor', p.id from permissions p
 where p.key in ('clinic_chamador:view','clinic_chamador:call')
on conflict do nothing;

-- RLS -------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select * from (values
      ('queue_settings',    array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin','receptionist'], array['clinic_admin']),
      ('queue_counters',    array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin','receptionist','doctor'], array['clinic_admin']),
      ('queue_tickets',     array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin','receptionist','doctor'], array['clinic_admin']),
      ('queue_calls',       array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin','receptionist','doctor'], array['clinic_admin']),
      ('queue_panels',      array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin','receptionist'], array['clinic_admin']),
      ('queue_panel_tokens', array['clinic_admin','receptionist'],                    array['clinic_admin','receptionist'], array['clinic_admin']),
      ('queue_audit_logs',  array['clinic_admin','finance'],                          array['clinic_admin','receptionist','doctor'], array[]::text[])
    ) as t(tbl, read_roles, write_roles, delete_roles)
  loop
    execute format('alter table %I enable row level security', r.tbl);
    execute format('drop policy if exists tenant_select on %I', r.tbl);
    execute format('drop policy if exists tenant_insert on %I', r.tbl);
    execute format('drop policy if exists tenant_update on %I', r.tbl);
    execute format('drop policy if exists tenant_delete on %I', r.tbl);
    execute format('create policy tenant_select on %I for select using (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.read_roles);
    execute format('create policy tenant_insert on %I for insert with check (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles);
    execute format('create policy tenant_update on %I for update using (app_has_any_role(clinic_id, %L::text[])) with check (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles, r.write_roles);
    if cardinality(r.delete_roles) > 0 then
      execute format('create policy tenant_delete on %I for delete using (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.delete_roles);
    end if;
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant usage on schema public to clinicos_app;
    grant select, insert, update, delete on
      queue_settings, queue_counters, queue_tickets, queue_calls,
      queue_panels, queue_panel_tokens, queue_audit_logs to clinicos_app;
    grant execute on function app_chamador_next_ticket(uuid,uuid,text,text,date),
      app_chamador_public_snapshot(text), app_chamador_patient_name(uuid) to clinicos_app;
  end if;
end $$;

-- Auditoria de mudanças -------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['queue_settings','queue_counters','queue_tickets','queue_calls','queue_panels']
  loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('022_chamador')
on conflict (version) do nothing;
