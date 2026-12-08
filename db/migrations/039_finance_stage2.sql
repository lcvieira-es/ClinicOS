-- =============================================================================
-- ClinicOS - 039 - Financeiro Etapa 2: parcelas, liquidacoes, caixa e fornecedores
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

alter table financial_transactions
  add column if not exists parent_transaction_id uuid references financial_transactions(id) on delete restrict,
  add column if not exists installment_number integer,
  add column if not exists installment_total integer,
  add column if not exists discount_amount numeric(12,2) not null default 0,
  add column if not exists interest_amount numeric(12,2) not null default 0,
  add column if not exists penalty_amount numeric(12,2) not null default 0,
  add column if not exists paid_amount numeric(12,2) not null default 0,
  add column if not exists supplier_name text,
  add column if not exists document_number text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'financial_transactions_installment_chk') then
    alter table financial_transactions
      add constraint financial_transactions_installment_chk
      check (
        (installment_number is null and installment_total is null)
        or (installment_number > 0 and installment_total > 0 and installment_number <= installment_total)
      );
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'financial_transactions_amount_parts_chk') then
    alter table financial_transactions
      add constraint financial_transactions_amount_parts_chk
      check (discount_amount >= 0 and interest_amount >= 0 and penalty_amount >= 0 and paid_amount >= 0);
  end if;
end $$;

-- Backfill: lancamentos pagos antigos = valor totalmente liquidado.
update financial_transactions
   set paid_amount = amount
 where status = 'pago' and coalesce(paid_amount, 0) = 0;

-- Cancelados nao recebem saldo aberto.
update financial_transactions
   set paid_amount = 0
 where status = 'cancelado' and paid_amount <> 0 and reversal_of_id is null and cancel_type = 'cancelamento';

create index if not exists financial_transactions_parent_idx
  on financial_transactions (clinic_id, parent_transaction_id);

create table if not exists financial_suppliers (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  name        text not null,
  document    text,
  email       text,
  phone       text,
  notes       text,
  is_active   boolean not null default true,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (clinic_id, name)
);

create table if not exists financial_payments (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  transaction_id  uuid not null references financial_transactions(id) on delete cascade,
  amount          numeric(12,2) not null check (amount > 0),
  paid_at         date not null default current_date,
  payment_method  payment_method,
  notes           text,
  idempotency_key text,
  created_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now()
);

create unique index if not exists financial_payments_idempotency_uidx
  on financial_payments (clinic_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists financial_payments_tx_idx
  on financial_payments (clinic_id, transaction_id, paid_at);

create table if not exists cash_sessions (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  unit_id        uuid references clinic_units(id) on delete set null,
  name           text not null,
  status         text not null default 'aberto' check (status in ('aberto','fechado')),
  opening_amount numeric(12,2) not null default 0 check (opening_amount >= 0),
  closing_amount numeric(12,2) check (closing_amount is null or closing_amount >= 0),
  opened_at      timestamptz not null default now(),
  closed_at      timestamptz,
  opened_by      uuid references users(id) on delete set null,
  closed_by      uuid references users(id) on delete set null,
  notes          text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists cash_sessions_clinic_idx on cash_sessions (clinic_id, opened_at desc);

create table if not exists cash_movements (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  session_id      uuid not null references cash_sessions(id) on delete cascade,
  transaction_id  uuid references financial_transactions(id) on delete set null,
  payment_id      uuid references financial_payments(id) on delete set null,
  type            text not null check (type in ('suprimento','sangria','entrada','saida')),
  amount          numeric(12,2) not null check (amount > 0),
  occurred_at     timestamptz not null default now(),
  payment_method  payment_method,
  description     text,
  created_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now()
);

create index if not exists cash_movements_session_idx on cash_movements (clinic_id, session_id, occurred_at desc);

-- RLS
alter table financial_suppliers enable row level security;
alter table financial_payments enable row level security;
alter table cash_sessions enable row level security;
alter table cash_movements enable row level security;

do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('financial_suppliers', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('financial_payments',  array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin','finance']),
      ('cash_sessions',       array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('cash_movements',      array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin'])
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

-- Grants
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant select, insert, update, delete on table financial_suppliers, financial_payments, cash_sessions, cash_movements to clinicos_app;
  end if;
end $$;

-- Audit triggers
do $$
declare t text;
begin
  foreach t in array array['financial_suppliers','financial_payments','cash_sessions','cash_movements'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('039_finance_stage2')
on conflict (version) do nothing;
