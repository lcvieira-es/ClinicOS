-- =============================================================================
-- ClinicOS - 055 - Universal Access: entitlement/add-on e medicao de consumo
-- =============================================================================
create table if not exists telemedicine_usage_ledger (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references clinics(id) on delete cascade,
  session_id uuid references telemedicine_sessions(id) on delete set null,
  feature_key text not null,
  quantity numeric(12,3) not null default 0,
  unit text not null default 'minute',
  source text not null default 'system',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists telemedicine_usage_ledger_clinic_idx on telemedicine_usage_ledger (clinic_id, created_at desc);
create index if not exists telemedicine_usage_ledger_feature_idx on telemedicine_usage_ledger (clinic_id, feature_key, created_at desc);

alter table telemedicine_usage_ledger enable row level security;
DO $$ BEGIN
  EXECUTE 'drop policy if exists tenant_select on telemedicine_usage_ledger';
  EXECUTE 'drop policy if exists tenant_insert on telemedicine_usage_ledger';
  EXECUTE 'drop policy if exists tenant_update on telemedicine_usage_ledger';
  EXECUTE 'drop policy if exists tenant_delete on telemedicine_usage_ledger';
  EXECUTE 'create policy tenant_select on telemedicine_usage_ledger for select using (app_has_any_role(clinic_id, array[''clinic_admin'',''doctor'',''receptionist'',''finance'']::text[]))';
  EXECUTE 'create policy tenant_insert on telemedicine_usage_ledger for insert with check (app_has_any_role(clinic_id, array[''clinic_admin'',''doctor'',''receptionist'']::text[]))';
  EXECUTE 'create policy tenant_update on telemedicine_usage_ledger for update using (app_has_any_role(clinic_id, array[''clinic_admin'']::text[])) with check (app_has_any_role(clinic_id, array[''clinic_admin'']::text[]))';
  EXECUTE 'create policy tenant_delete on telemedicine_usage_ledger for delete using (app_has_any_role(clinic_id, array[''clinic_admin'']::text[]))';
END $$;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='clinicos_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE telemedicine_usage_ledger TO clinicos_app;
  END IF;
END $$;
DO $$ BEGIN
  EXECUTE 'drop trigger if exists trg_audit_telemedicine_usage_ledger on telemedicine_usage_ledger';
  EXECUTE 'create trigger trg_audit_telemedicine_usage_ledger after insert or update or delete on telemedicine_usage_ledger for each row execute function fn_audit_row()';
END $$;

-- modulo/add-on universal access (catalogo)
insert into modules (key, name, description, category, audience, icon, route, is_core, is_plan, is_active, sort_order)
values ('universal_access','Universal Access','Acessibilidade: legendas, tradução e Libras (add-on/fundação).','relacionamento','clinica','globe','/app/telemedicina', false, true, true, 36)
on conflict (key) do update set name=excluded.name, description=excluded.description, is_active=excluded.is_active;

insert into plan_modules (plan_id, module_id)
select p.id, m.id from plans p join modules m on m.key='universal_access' where p.slug='enterprise'
on conflict (plan_id, module_id) do nothing;

insert into schema_migrations (version) values ('055_universal_access_entitlements_usage')
on conflict (version) do nothing;
