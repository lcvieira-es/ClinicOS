-- =============================================================================
-- ClinicOS - 040 - Financeiro Etapa 3: contas bancarias, extrato e conciliacao
-- =============================================================================
-- Aditiva/compativel. Sem integracao de gateway externo.

create table if not exists bank_accounts (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references clinics(id) on delete cascade,
  unit_id       uuid references clinic_units(id) on delete set null,
  name          text not null,
  bank_name     text,
  agency        text,
  account_number text,
  account_type  text not null default 'corrente' check (account_type in ('corrente','poupanca','caixa','carteira_digital','outro')),
  opening_balance numeric(12,2) not null default 0,
  current_balance numeric(12,2) not null default 0,
  is_active     boolean not null default true,
  notes         text,
  created_by    uuid references users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (clinic_id, name)
);

create table if not exists bank_transactions (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  bank_account_id   uuid not null references bank_accounts(id) on delete cascade,
  type              text not null check (type in ('credito','debito')),
  amount            numeric(12,2) not null check (amount > 0),
  occurred_at       date not null default current_date,
  description       text not null,
  document_number   text,
  counterpart_name  text,
  origin_type       text not null default 'manual' check (origin_type in ('manual','transferencia','pagamento','ajuste','importacao')),
  transfer_id       uuid,
  financial_transaction_id uuid references financial_transactions(id) on delete set null,
  financial_payment_id uuid references financial_payments(id) on delete set null,
  reconciled_at     timestamptz,
  reconciled_by     uuid references users(id) on delete set null,
  notes             text,
  created_by        uuid references users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists bank_transfers (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  from_account_id     uuid not null references bank_accounts(id) on delete restrict,
  to_account_id       uuid not null references bank_accounts(id) on delete restrict,
  amount              numeric(12,2) not null check (amount > 0),
  transfer_date       date not null default current_date,
  description         text,
  created_by          uuid references users(id) on delete set null,
  created_at          timestamptz not null default now(),
  check (from_account_id <> to_account_id)
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bank_transactions_transfer_fk') then
    alter table bank_transactions
      add constraint bank_transactions_transfer_fk
      foreign key (transfer_id) references bank_transfers(id) on delete cascade;
  end if;
end $$;

create index if not exists bank_accounts_clinic_idx on bank_accounts (clinic_id, is_active, name);
create index if not exists bank_transactions_account_idx on bank_transactions (clinic_id, bank_account_id, occurred_at desc);
create index if not exists bank_transactions_recon_idx on bank_transactions (clinic_id, reconciled_at);
create index if not exists bank_transfers_clinic_idx on bank_transfers (clinic_id, transfer_date desc);

alter table bank_accounts enable row level security;
alter table bank_transactions enable row level security;
alter table bank_transfers enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('bank_accounts', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('bank_transactions', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin','finance']),
      ('bank_transfers', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin'])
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
    grant select, insert, update, delete on table bank_accounts, bank_transactions, bank_transfers to clinicos_app;
  end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['bank_accounts','bank_transactions','bank_transfers'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('040_finance_stage3_bank')
on conflict (version) do nothing;
