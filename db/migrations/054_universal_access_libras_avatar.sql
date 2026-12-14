-- =============================================================================
-- ClinicOS - 054 - Universal Access: Libras/avatar (fundacao segura)
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

create table if not exists telemedicine_libras_sessions (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid not null references telemedicine_sessions(id) on delete cascade,
  status text not null default 'inactive' check (status in ('inactive','active','paused','error')),
  mode text not null default 'avatar_only' check (mode in ('avatar_only','recognition_assisted','human_interpreter')),
  started_at timestamptz,
  ended_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists telemedicine_libras_interpretations (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid not null references telemedicine_sessions(id) on delete cascade,
  libras_session_id uuid references telemedicine_libras_sessions(id) on delete set null,
  direction text not null check (direction in ('pt_to_libras','libras_to_pt')),
  source_text text,
  interpreted_text text,
  confidence numeric(4,3),
  validation_status text not null default 'pending' check (validation_status in ('pending','validated','rejected','not_applicable')),
  provider text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists telemedicine_avatar_assets (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid references clinics(id) on delete cascade,
  asset_key text not null,
  name text not null,
  asset_type text not null check (asset_type in ('avatar_model','sign_animation','texture','config')),
  storage_path text,
  version text not null default '1',
  is_active boolean not null default true,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists telemedicine_libras_sessions_idx on telemedicine_libras_sessions (session_id, created_at desc);
create index if not exists telemedicine_libras_interpretations_idx on telemedicine_libras_interpretations (session_id, created_at desc);

alter table telemedicine_libras_sessions enable row level security;
alter table telemedicine_libras_interpretations enable row level security;
alter table telemedicine_avatar_assets enable row level security;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('telemedicine_libras_sessions', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_libras_interpretations', array['clinic_admin','doctor','receptionist'], array['clinic_admin','doctor','receptionist'], array['clinic_admin']),
      ('telemedicine_avatar_assets', array['clinic_admin','doctor','receptionist'], array['clinic_admin'], array['clinic_admin'])
    ) AS t(tbl, read_roles, write_roles, delete_roles)
  LOOP
    EXECUTE format('drop policy if exists tenant_select on %I', r.tbl);
    EXECUTE format('drop policy if exists tenant_insert on %I', r.tbl);
    EXECUTE format('drop policy if exists tenant_update on %I', r.tbl);
    EXECUTE format('drop policy if exists tenant_delete on %I', r.tbl);
    EXECUTE format('create policy tenant_select on %I for select using (clinic_id is null or app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.read_roles);
    EXECUTE format('create policy tenant_insert on %I for insert with check (clinic_id is null or app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles);
    EXECUTE format('create policy tenant_update on %I for update using (clinic_id is null or app_has_any_role(clinic_id, %L::text[])) with check (clinic_id is null or app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles, r.write_roles);
    EXECUTE format('create policy tenant_delete on %I for delete using (clinic_id is null or app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.delete_roles);
  END LOOP;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'clinicos_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
      telemedicine_libras_sessions,
      telemedicine_libras_interpretations,
      telemedicine_avatar_assets
    TO clinicos_app;
  END IF;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['telemedicine_libras_sessions','telemedicine_libras_interpretations','telemedicine_avatar_assets'] LOOP
    EXECUTE format('drop trigger if exists trg_audit_%I on %I', t, t);
    EXECUTE format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  END LOOP;
END $$;

insert into schema_migrations (version) values ('054_universal_access_libras_avatar')
on conflict (version) do nothing;
