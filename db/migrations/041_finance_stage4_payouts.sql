-- =============================================================================
-- ClinicOS - 041 - Financeiro Etapa 4: faturamento clinico, convenios e repasses
-- =============================================================================

create table if not exists medical_payouts (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  professional_id uuid not null references professionals(id) on delete restrict,
  period_start   date not null,
  period_end     date not null,
  gross_amount   numeric(12,2) not null default 0 check (gross_amount >= 0),
  commission_percent numeric(7,3) not null default 0 check (commission_percent >= 0),
  payout_amount  numeric(12,2) not null default 0 check (payout_amount >= 0),
  status         text not null default 'aberto' check (status in ('aberto','pago','cancelado')),
  paid_at        date,
  notes          text,
  created_by     uuid references users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (period_end >= period_start)
);

create table if not exists medical_payout_items (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  payout_id       uuid not null references medical_payouts(id) on delete cascade,
  appointment_id  uuid references appointments(id) on delete set null,
  transaction_id  uuid references financial_transactions(id) on delete set null,
  description     text,
  amount          numeric(12,2) not null default 0,
  created_at      timestamptz not null default now()
);

create index if not exists medical_payouts_clinic_idx on medical_payouts (clinic_id, period_end desc);
create index if not exists medical_payout_items_payout_idx on medical_payout_items (clinic_id, payout_id);

alter table medical_payouts enable row level security;
alter table medical_payout_items enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('medical_payouts', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('medical_payout_items', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin'])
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

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant select, insert, update, delete on table medical_payouts, medical_payout_items to clinicos_app;
  end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['medical_payouts','medical_payout_items'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('041_finance_stage4_payouts')
on conflict (version) do nothing;
