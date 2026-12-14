-- =============================================================================
-- ClinicOS - 051 - Telemedicina: sala de espera, consentimento, mensagens e metricas
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

-- 1) Convites/links seguros --------------------------------------------------
create table if not exists telemedicine_invitations (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references clinics(id) on delete cascade,
  session_id       uuid not null references telemedicine_sessions(id) on delete cascade,
  participant_role text not null check (participant_role in ('patient', 'professional', 'assistant', 'guest')),
  token_hash       text not null unique,
  invited_name     text,
  invited_contact  text,
  expires_at       timestamptz not null,
  used_at          timestamptz,
  revoked_at       timestamptz,
  created_by       uuid references users(id) on delete set null,
  created_at       timestamptz not null default now()
);

create index if not exists telemedicine_invitations_session_idx
  on telemedicine_invitations (session_id, participant_role, created_at desc);

-- 2) Sala de espera ----------------------------------------------------------
create table if not exists telemedicine_waiting_room (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  session_id        uuid not null references telemedicine_sessions(id) on delete cascade,
  participant_id    uuid references telemedicine_participants(id) on delete set null,
  patient_id        uuid references patients(id) on delete set null,
  status            text not null default 'waiting'
    check (status in ('waiting', 'ready', 'admitted', 'left', 'rejected')),
  identity_confirmed boolean not null default false,
  camera_ok         boolean,
  microphone_ok     boolean,
  connection_ok     boolean,
  pre_consultation_notes text,
  joined_waiting_at timestamptz not null default now(),
  admitted_at       timestamptz,
  left_at           timestamptz,
  metadata          jsonb not null default '{}'::jsonb,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists telemedicine_waiting_room_session_idx
  on telemedicine_waiting_room (session_id, status, joined_waiting_at desc);

-- 3) Consentimentos ----------------------------------------------------------
create table if not exists telemedicine_consents (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references clinics(id) on delete cascade,
  session_id       uuid not null references telemedicine_sessions(id) on delete cascade,
  patient_id       uuid references patients(id) on delete set null,
  user_id          uuid references users(id) on delete set null,
  consent_type     text not null default 'teleconsulta'
    check (consent_type in ('teleconsulta', 'gravacao', 'compartilhamento_dados', 'comunicacao_assistida')),
  granted          boolean not null,
  granted_at       timestamptz,
  revoked_at       timestamptz,
  ip_hash          text,
  user_agent       text,
  consent_text_version text,
  metadata         jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);

create index if not exists telemedicine_consents_session_idx
  on telemedicine_consents (session_id, consent_type, created_at desc);

-- 4) Mensagens da sessao (chat/assistiva) -----------------------------------
create table if not exists telemedicine_messages (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  session_id     uuid not null references telemedicine_sessions(id) on delete cascade,
  participant_id uuid references telemedicine_participants(id) on delete set null,
  sender_user_id uuid references users(id) on delete set null,
  sender_role    text not null check (sender_role in ('patient','professional','assistant','guest','system')),
  message_type   text not null default 'text' check (message_type in ('text','system','assistive','file')),
  content        text not null,
  metadata       jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);

create index if not exists telemedicine_messages_session_idx
  on telemedicine_messages (session_id, created_at asc);

-- 5) Anexos da sessao -------------------------------------------------------
create table if not exists telemedicine_attachments (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  session_id     uuid not null references telemedicine_sessions(id) on delete cascade,
  uploaded_by    uuid references users(id) on delete set null,
  file_name      text not null,
  content_type   text,
  size_bytes     bigint check (size_bytes is null or size_bytes >= 0),
  storage_path   text not null,
  status         text not null default 'available' check (status in ('available','deleted','blocked')),
  metadata       jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now()
);

create index if not exists telemedicine_attachments_session_idx
  on telemedicine_attachments (session_id, created_at desc);

-- 6) Metricas de qualidade --------------------------------------------------
create table if not exists telemedicine_quality_metrics (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  session_id     uuid not null references telemedicine_sessions(id) on delete cascade,
  participant_id uuid references telemedicine_participants(id) on delete set null,
  metric_name    text not null,
  metric_value   numeric,
  unit           text,
  captured_at    timestamptz not null default now(),
  payload        jsonb not null default '{}'::jsonb
);

create index if not exists telemedicine_quality_metrics_session_idx
  on telemedicine_quality_metrics (session_id, captured_at desc);

-- 7) RLS --------------------------------------------------------------------
alter table telemedicine_invitations enable row level security;
alter table telemedicine_waiting_room enable row level security;
alter table telemedicine_consents enable row level security;
alter table telemedicine_messages enable row level security;
alter table telemedicine_attachments enable row level security;
alter table telemedicine_quality_metrics enable row level security;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('telemedicine_invitations', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_waiting_room', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_consents', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_messages', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_attachments', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_quality_metrics', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','doctor','receptionist'], array['clinic_admin'])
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

-- 8) Grants -----------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinicos_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      telemedicine_invitations,
      telemedicine_waiting_room,
      telemedicine_consents,
      telemedicine_messages,
      telemedicine_attachments,
      telemedicine_quality_metrics
    TO clinicos_app;
  END IF;
END $$;

-- 9) Auditoria --------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'telemedicine_invitations',
    'telemedicine_waiting_room',
    'telemedicine_consents',
    'telemedicine_messages',
    'telemedicine_attachments',
    'telemedicine_quality_metrics'
  ] LOOP
    EXECUTE format('drop trigger if exists trg_audit_%I on %I', t, t);
    EXECUTE format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  END LOOP;
END $$;

insert into schema_migrations (version) values ('051_telemedicine_waiting_chat_attachments')
on conflict (version) do nothing;
