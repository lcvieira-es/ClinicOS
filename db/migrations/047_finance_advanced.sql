-- =============================================================================
-- ClinicOS - 047 - Financeiro Etapa 14: recorrencias e notas de credito
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

-- 1) Amplia o cancel_type para aceitar nota de credito -----------------------
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'financial_transactions_cancel_type_chk') then
    alter table financial_transactions drop constraint financial_transactions_cancel_type_chk;
  end if;
  alter table financial_transactions
    add constraint financial_transactions_cancel_type_chk
    check (cancel_type is null or cancel_type in ('cancelamento', 'estorno', 'nota_credito'));
end $$;

-- 2) Regras de despesas/receitas fixas recorrentes ---------------------------
create table if not exists financial_recurring_rules (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null references clinics(id) on delete cascade,
  unit_id            uuid references clinic_units(id) on delete set null,
  category_id        uuid references financial_categories(id) on delete set null,
  type               transaction_type not null,
  description        text not null,
  amount             numeric(12,2) not null check (amount > 0),
  day_of_month       integer not null default 1 check (day_of_month between 1 and 31),
  payment_method     payment_method,
  supplier_name      text,
  professional_id    uuid references professionals(id) on delete set null,
  start_date         date not null,
  end_date           date,
  active             boolean not null default true,
  last_generated_date date,
  notes              text,
  created_by         uuid references users(id) on delete set null,
  updated_by         uuid references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  deleted_at         timestamptz,
  check (end_date is null or end_date >= start_date)
);

create index if not exists financial_recurring_rules_clinic_idx
  on financial_recurring_rules (clinic_id, active, day_of_month)
  where deleted_at is null;
create index if not exists financial_recurring_rules_category_idx
  on financial_recurring_rules (category_id) where deleted_at is null;

-- 3) Notas de credito (documento numerado por clinica) -----------------------
create table if not exists financial_credit_notes (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  note_number     integer not null check (note_number > 0),
  transaction_id  uuid not null references financial_transactions(id) on delete restrict,
  reversal_id     uuid not null references financial_transactions(id) on delete restrict,
  type            text not null default 'nota_credito',
  amount          numeric(12,2) not null check (amount > 0),
  reason          text not null,
  patient_id      uuid references patients(id) on delete set null,
  professional_id uuid references professionals(id) on delete set null,
  issued_at       timestamptz not null default now(),
  issued_by       uuid references users(id) on delete set null,
  unique (clinic_id, note_number)
);

create index if not exists financial_credit_notes_clinic_idx
  on financial_credit_notes (clinic_id, issued_at desc);
create index if not exists financial_credit_notes_transaction_idx
  on financial_credit_notes (transaction_id);

-- 4) RLS (mesmo padrao do financial_transactions: clinic_admin + finance) ----
alter table financial_recurring_rules enable row level security;
alter table financial_credit_notes enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('financial_recurring_rules', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin','finance']),
      ('financial_credit_notes',    array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin','finance'])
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

-- 5) Grants para a role da aplicacao ----------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant select, insert, update, delete on table financial_recurring_rules, financial_credit_notes to clinicos_app;
  end if;
end $$;

-- 6) Auditoria por linha -----------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['financial_recurring_rules','financial_credit_notes'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('047_finance_advanced')
on conflict (version) do nothing;
