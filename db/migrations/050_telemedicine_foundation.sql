-- =============================================================================
-- ClinicOS - 050 - Telemedicina: fundacao (sessoes, salas, participantes, eventos)
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

-- 0) Modalidade no agendamento (consulta existente, sem duplicidade) ----------
alter table appointments
  add column if not exists attendance_mode text not null default 'presencial';

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'appointments_attendance_mode_check'
       and conrelid = 'appointments'::regclass
  ) then
    alter table appointments
      add constraint appointments_attendance_mode_check
      check (attendance_mode in ('presencial', 'telemedicina'));
  end if;
end $$;

create index if not exists appointments_attendance_mode_idx
  on appointments (clinic_id, attendance_mode, scheduled_start desc);

-- 1) Configuracoes por clinica ----------------------------------------------
create table if not exists telemedicine_settings (
  clinic_id                uuid primary key references clinics(id) on delete cascade,
  enabled                  boolean not null default false,
  provider                 text not null default 'livekit'
    check (provider in ('livekit')),
  livekit_url              text,
  recording_enabled        boolean not null default false,
  waiting_room_enabled     boolean not null default true,
  consent_required         boolean not null default true,
  max_participants         integer not null default 10 check (max_participants between 2 and 50),
  default_room_duration_min integer not null default 60 check (default_room_duration_min between 5 and 480),
  settings                 jsonb not null default '{}'::jsonb,
  created_by               uuid references users(id) on delete set null,
  updated_by               uuid references users(id) on delete set null,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);

-- 2) Sessoes de telemedicina (1:1 com consulta) -----------------------------
create table if not exists telemedicine_sessions (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  appointment_id      uuid not null references appointments(id) on delete restrict,
  unit_id             uuid not null references clinic_units(id) on delete restrict,
  patient_id          uuid not null references patients(id) on delete restrict,
  professional_id     uuid not null references professionals(id) on delete restrict,
  room_name           text not null,
  status              text not null default 'agendada'
    check (status in ('agendada', 'sala_espera', 'em_andamento', 'concluida', 'cancelada', 'nao_compareceu', 'erro')),
  scheduled_start     timestamptz not null,
  scheduled_end       timestamptz not null,
  started_at          timestamptz,
  ended_at            timestamptz,
  duration_seconds    integer check (duration_seconds is null or duration_seconds >= 0),
  patient_joined_at   timestamptz,
  professional_joined_at timestamptz,
  recording_status    text not null default 'disabled'
    check (recording_status in ('disabled', 'requested', 'recording', 'stopped', 'failed')),
  consent_captured_at timestamptz,
  notes               text,
  cancellation_reason text,
  cancelled_by        uuid references users(id) on delete set null,
  created_by          uuid references users(id) on delete set null,
  updated_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint telemedicine_sessions_range_check check (scheduled_end > scheduled_start),
  constraint telemedicine_sessions_appointment_uidx unique (appointment_id)
);

create index if not exists telemedicine_sessions_clinic_idx
  on telemedicine_sessions (clinic_id, scheduled_start desc);
create index if not exists telemedicine_sessions_status_idx
  on telemedicine_sessions (clinic_id, status, scheduled_start desc);
create index if not exists telemedicine_sessions_professional_idx
  on telemedicine_sessions (clinic_id, professional_id, scheduled_start desc);
create index if not exists telemedicine_sessions_patient_idx
  on telemedicine_sessions (clinic_id, patient_id, scheduled_start desc);

-- 3) Salas (controle tecnico, sem midia na Vercel) --------------------------
create table if not exists telemedicine_rooms (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  session_id          uuid not null unique references telemedicine_sessions(id) on delete cascade,
  provider            text not null default 'livekit',
  provider_room_id    text,
  room_name           text not null,
  status              text not null default 'pending'
    check (status in ('pending', 'active', 'ended', 'expired', 'failed')),
  opened_at           timestamptz,
  closed_at           timestamptz,
  last_heartbeat_at   timestamptz,
  metadata            jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists telemedicine_rooms_clinic_idx
  on telemedicine_rooms (clinic_id, status, created_at desc);

-- 4) Participantes ----------------------------------------------------------
create table if not exists telemedicine_participants (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  session_id          uuid not null references telemedicine_sessions(id) on delete cascade,
  user_id             uuid references users(id) on delete set null,
  patient_id          uuid references patients(id) on delete set null,
  professional_id     uuid references professionals(id) on delete set null,
  role                text not null check (role in ('patient', 'professional', 'assistant', 'guest')),
  display_name        text not null,
  status              text not null default 'invited'
    check (status in ('invited', 'waiting', 'joined', 'left', 'rejected', 'removed')),
  invited_at          timestamptz,
  joined_at           timestamptz,
  left_at             timestamptz,
  last_seen_at        timestamptz,
  connection_quality  text,
  metadata            jsonb not null default '{}'::jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists telemedicine_participants_session_idx
  on telemedicine_participants (session_id, role, status);

-- 5) Eventos operacionais (auditoria de sessao) -----------------------------
create table if not exists telemedicine_events (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  session_id     uuid not null references telemedicine_sessions(id) on delete cascade,
  participant_id uuid references telemedicine_participants(id) on delete set null,
  actor_user_id  uuid references users(id) on delete set null,
  event_type     text not null,
  severity       text not null default 'info' check (severity in ('info', 'warning', 'error')),
  payload        jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);

create index if not exists telemedicine_events_session_idx
  on telemedicine_events (session_id, created_at desc);
create index if not exists telemedicine_events_clinic_idx
  on telemedicine_events (clinic_id, created_at desc);

-- 6) RLS --------------------------------------------------------------------
alter table telemedicine_settings enable row level security;
alter table telemedicine_sessions enable row level security;
alter table telemedicine_rooms enable row level security;
alter table telemedicine_participants enable row level security;
alter table telemedicine_events enable row level security;

-- settings: admin gerencia; equipe clinica le
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('telemedicine_settings', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin'], array['clinic_admin']),
      ('telemedicine_sessions', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_rooms',    array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_participants', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_events',   array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','doctor','receptionist'], array['clinic_admin'])
    ) AS t(tbl, read_roles, write_roles, delete_roles)
  LOOP
    EXECUTE format('drop policy if exists tenant_select on %I', r.tbl);
    EXECUTE format('drop policy if exists tenant_insert on %I', r.tbl);
    EXECUTE format('drop policy if exists tenant_update on %I', r.tbl);
    EXECUTE format('drop policy if exists tenant_delete on %I', r.tbl);
    EXECUTE format('create policy tenant_select on %I for select using (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.read_roles);
    EXECUTE format('create policy tenant_insert on %I for insert with check (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles);
    EXECUTE format('create policy tenant_update on %I for update using (app_has_any_role(clinic_id, %L::text[])) with check (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles, r.write_roles);
    EXECUTE format('create policy tenant_delete on %I for delete using (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.delete_roles);
  END LOOP;
END $$;

-- 7) Grants -----------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinicos_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      telemedicine_settings,
      telemedicine_sessions,
      telemedicine_rooms,
      telemedicine_participants,
      telemedicine_events
    TO clinicos_app;
  END IF;
END $$;

-- 8) Auditoria --------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'telemedicine_settings',
    'telemedicine_sessions',
    'telemedicine_rooms',
    'telemedicine_participants',
    'telemedicine_events'
  ] LOOP
    EXECUTE format('drop trigger if exists trg_audit_%I on %I', t, t);
    EXECUTE format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  END LOOP;
END $$;

insert into schema_migrations (version) values ('050_telemedicine_foundation')
on conflict (version) do nothing;
