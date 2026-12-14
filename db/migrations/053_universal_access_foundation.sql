-- =============================================================================
-- ClinicOS - 053 - Universal Access: fundacao (traducao/legendas/preferencias/uso)
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

create table if not exists universal_access_settings (
  clinic_id uuid primary key references clinics(id) on delete cascade,
  enabled boolean not null default false,
  translation_enabled boolean not null default false,
  captions_enabled boolean not null default false,
  tts_enabled boolean not null default false,
  libras_avatar_enabled boolean not null default false,
  libras_recognition_enabled boolean not null default false,
  default_source_language text not null default 'pt-BR',
  default_target_language text not null default 'en',
  allowed_languages text[] not null default array['pt-BR','en','es']::text[],
  provider_config jsonb not null default '{}'::jsonb,
  created_by uuid references users(id) on delete set null,
  updated_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists telemedicine_access_preferences (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid not null references telemedicine_sessions(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  participant_id uuid references telemedicine_participants(id) on delete set null,
  preferred_language text,
  captions_enabled boolean not null default false,
  translated_audio_enabled boolean not null default false,
  libras_enabled boolean not null default false,
  high_contrast boolean not null default false,
  font_scale numeric(3,2) not null default 1.00,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists telemedicine_access_preferences_session_idx
  on telemedicine_access_preferences (session_id, user_id);

create table if not exists telemedicine_translation_sessions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid not null references telemedicine_sessions(id) on delete cascade,
  status text not null default 'inactive' check (status in ('inactive','active','paused','error')),
  source_language text,
  target_language text,
  provider text,
  started_at timestamptz,
  ended_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists telemedicine_captions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid not null references telemedicine_sessions(id) on delete cascade,
  participant_id uuid references telemedicine_participants(id) on delete set null,
  speaker_label text,
  source_language text,
  original_text text not null,
  translated_text text,
  target_language text,
  confidence numeric(4,3),
  is_final boolean not null default true,
  provider text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists telemedicine_captions_session_idx
  on telemedicine_captions (session_id, created_at asc);

create table if not exists telemedicine_translation_usage (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid references telemedicine_sessions(id) on delete set null,
  usage_type text not null check (usage_type in ('stt','translation','tts','libras_avatar','libras_recognition')),
  units numeric(12,3) not null default 0,
  unit_kind text not null default 'seconds',
  provider text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists telemedicine_translation_usage_clinic_idx
  on telemedicine_translation_usage (clinic_id, created_at desc);

alter table universal_access_settings enable row level security;
alter table telemedicine_access_preferences enable row level security;
alter table telemedicine_translation_sessions enable row level security;
alter table telemedicine_captions enable row level security;
alter table telemedicine_translation_usage enable row level security;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('universal_access_settings', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin'], array['clinic_admin']),
      ('telemedicine_access_preferences', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_translation_sessions', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_captions', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_translation_usage', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','doctor','receptionist'], array['clinic_admin'])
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

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinicos_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      universal_access_settings,
      telemedicine_access_preferences,
      telemedicine_translation_sessions,
      telemedicine_captions,
      telemedicine_translation_usage
    TO clinicos_app;
  END IF;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'universal_access_settings',
    'telemedicine_access_preferences',
    'telemedicine_translation_sessions',
    'telemedicine_captions',
    'telemedicine_translation_usage'
  ] LOOP
    EXECUTE format('drop trigger if exists trg_audit_%I on %I', t, t);
    EXECUTE format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  END LOOP;
END $$;

insert into schema_migrations (version) values ('053_universal_access_foundation')
on conflict (version) do nothing;
