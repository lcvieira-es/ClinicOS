-- =============================================================================
-- ClinicOS - 048 - WhatsApp Cloud API: integracoes por clinica e idempotencia
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

-- 1) Integracao oficial WhatsApp (uma por conexao/numero por clinica) --------
create table if not exists whatsapp_integrations (
  id                     uuid primary key default gen_random_uuid(),
  clinic_id              uuid not null references clinics(id) on delete cascade,
  waba_id                text,
  phone_number_id        text not null,
  business_id            text,
  display_phone_number   text,
  verified_name          text,
  access_token_encrypted text not null,
  token_expires_at       timestamptz,
  connection_status      text not null default 'pending'
    check (connection_status in ('pending', 'connected', 'disconnected', 'error')),
  is_active              boolean not null default true,
  created_by             uuid references users(id) on delete set null,
  updated_by             uuid references users(id) on delete set null,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

-- phone_number_id identifica a clinica no webhook: deve ser unico quando ativo.
create unique index if not exists whatsapp_integrations_phone_number_uidx
  on whatsapp_integrations (phone_number_id);
create index if not exists whatsapp_integrations_clinic_idx
  on whatsapp_integrations (clinic_id, is_active, created_at desc);

-- 2) Eventos de webhook para idempotencia (Meta pode reenviar) ---------------
create table if not exists whatsapp_webhook_events (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid references clinics(id) on delete cascade,
  integration_id     uuid references whatsapp_integrations(id) on delete set null,
  phone_number_id    text,
  event_key          text not null,
  event_type         text not null,
  provider_object_id text,
  payload            jsonb not null default '{}'::jsonb,
  processed_at       timestamptz,
  status             text not null default 'received'
    check (status in ('received', 'processed', 'ignored', 'failed')),
  error              text,
  created_at         timestamptz not null default now(),
  unique (event_key)
);

create index if not exists whatsapp_webhook_events_clinic_idx
  on whatsapp_webhook_events (clinic_id, created_at desc);
create index if not exists whatsapp_webhook_events_integration_idx
  on whatsapp_webhook_events (integration_id, created_at desc);

-- 3) RLS ---------------------------------------------------------------------
alter table whatsapp_integrations enable row level security;
alter table whatsapp_webhook_events enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('whatsapp_integrations', array['clinic_admin'], array['clinic_admin'], array['clinic_admin']),
      ('whatsapp_webhook_events', array['clinic_admin'], array['clinic_admin'], array['clinic_admin'])
    ) as t(tbl, read_roles, write_roles, delete_roles)
  loop
    execute format('drop policy if exists tenant_select on %I', r.tbl);
    execute format('drop policy if exists tenant_insert on %I', r.tbl);
    execute format('drop policy if exists tenant_update on %I', r.tbl);
    execute format('drop policy if exists tenant_delete on %I', r.tbl);
    execute format('create policy tenant_select on %I for select using (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.read_roles);
    execute format('create policy tenant_insert on %I for insert with check (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles);
    execute format('create policy tenant_update on %I for update using (app_has_any_role(clinic_id, %L::text[])) with check (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.write_roles, r.write_roles);
    execute format('create policy tenant_delete on %I for delete using (app_has_any_role(clinic_id, %L::text[]))', r.tbl, r.delete_roles);
  end loop;
end $$;

-- 4) Grants ------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant select, insert, update, delete on table whatsapp_integrations, whatsapp_webhook_events to clinicos_app;
  end if;
end $$;

-- 5) Auditoria ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['whatsapp_integrations', 'whatsapp_webhook_events'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('048_whatsapp_integration')
on conflict (version) do nothing;
