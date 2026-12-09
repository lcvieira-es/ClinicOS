-- =============================================================================
-- ClinicOS - 045 - Gateway de pagamento: cobrancas Pix/cartao, eventos e conciliacao
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

create table if not exists payment_charges (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references clinics(id) on delete cascade,
  provider         text not null default 'mock',
  provider_ref     text,
  method           payment_method not null check (method in ('pix', 'cartao_credito')),
  status           text not null default 'pendente'
    check (status in ('pendente', 'processando', 'paga', 'falhou', 'expirada', 'estornada', 'cancelada')),
  amount           numeric(12,2) not null check (amount > 0),
  fee_amount       numeric(12,2) not null default 0 check (fee_amount >= 0),
  net_amount       numeric(12,2) generated always as (amount - fee_amount) stored,
  transaction_id   uuid references financial_transactions(id) on delete set null,
  patient_id       uuid references patients(id) on delete set null,
  description      text,
  qr_code_text     text,
  expires_at       timestamptz,
  paid_at          timestamptz,
  refunded_amount  numeric(12,2) not null default 0
    check (refunded_amount >= 0 and refunded_amount <= amount),
  provider_payload jsonb,
  idempotency_key  text,
  created_by       uuid references users(id) on delete set null,
  updated_by       uuid references users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (fee_amount <= amount)
);

-- `provider` sem check de valores: novos provedores plugados sem nova migration.
create unique index if not exists payment_charges_idempotency_uidx
  on payment_charges (clinic_id, idempotency_key)
  where idempotency_key is not null;
create index if not exists payment_charges_clinic_status_idx
  on payment_charges (clinic_id, status, created_at desc);
create index if not exists payment_charges_paid_idx
  on payment_charges (clinic_id, paid_at)
  where paid_at is not null;
create index if not exists payment_charges_transaction_idx
  on payment_charges (clinic_id, transaction_id)
  where transaction_id is not null;
create index if not exists payment_charges_provider_ref_idx
  on payment_charges (provider, provider_ref)
  where provider_ref is not null;

create table if not exists payment_events (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  charge_id         uuid not null references payment_charges(id) on delete cascade,
  provider          text not null,
  provider_event_id text not null,
  event_type        text not null
    check (event_type in ('paid', 'refunded', 'failed', 'expired', 'cancelled')),
  payload           jsonb,
  status            text not null default 'processado'
    check (status in ('processado', 'ignorado', 'erro')),
  error             text,
  received_at       timestamptz not null default now(),
  processed_at      timestamptz,
  unique (provider, provider_event_id)
);

create index if not exists payment_events_charge_idx
  on payment_events (clinic_id, charge_id, received_at desc);

-- Permissao de cobrancas no modulo financeiro.
insert into permissions (module_id, key, action, description)
select m.id, 'financeiro:cobrancas', 'cobrancas', 'Gerenciar cobrancas de pagamento'
  from modules m
 where m.key = 'financeiro'
on conflict (key) do update set module_id = excluded.module_id,
                                action = excluded.action,
                                description = excluded.description;

insert into role_permissions (role, permission_id)
select r.role::app_role, p.id
  from (values ('clinic_admin'), ('finance'), ('receptionist')) as r(role)
  join permissions p on p.key = 'financeiro:cobrancas'
on conflict do nothing;

alter table payment_charges enable row level security;
alter table payment_events enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('payment_charges', array['clinic_admin','finance','receptionist'], array['clinic_admin','finance','receptionist'], array['clinic_admin']),
      ('payment_events',  array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin'])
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
    grant select, insert, update, delete on table payment_charges, payment_events to clinicos_app;
  end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['payment_charges','payment_events'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('045_payments_gateway')
on conflict (version) do nothing;
