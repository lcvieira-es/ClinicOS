-- =============================================================================
-- ClinicOS - 042 - Financeiro Etapa 5: regras de comissao por procedimento,
-- itens detalhados de repasse, descontos e impostos
-- =============================================================================

create table if not exists payout_rules (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null references clinics(id) on delete cascade,
  professional_id    uuid references professionals(id) on delete cascade,
  appointment_type   text check (appointment_type is null or appointment_type in ('consulta','retorno','procedimento','teleconsulta','avaliacao')),
  category_id        uuid references financial_categories(id) on delete cascade,
  procedure_match    text,
  commission_percent numeric(7,3) not null default 0 check (commission_percent >= 0 and commission_percent <= 100),
  priority           integer not null default 0,
  is_active          boolean not null default true,
  valid_from         date,
  valid_until        date,
  notes              text,
  created_by         uuid references users(id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (valid_until is null or valid_from is null or valid_until >= valid_from)
);

-- Totais do repasse: comissao bruta, desconto, imposto retido e liquido.
alter table medical_payouts
  add column if not exists commission_amount numeric(12,2) not null default 0,
  add column if not exists discount_amount    numeric(12,2) not null default 0,
  add column if not exists tax_amount         numeric(12,2) not null default 0;

-- Repasses da Etapa 4 nao tinham desconto/imposto: a comissao bruta e o liquido.
update medical_payouts
   set commission_amount = payout_amount
 where commission_amount = 0
   and discount_amount = 0
   and tax_amount = 0
   and payout_amount > 0;

-- Itens detalhados: base, percentual e comissao calculada por item.
alter table medical_payout_items
  add column if not exists commission_percent numeric(7,3) not null default 0,
  add column if not exists commission_amount  numeric(12,2) not null default 0,
  add column if not exists rule_id            uuid references payout_rules(id) on delete set null,
  add column if not exists source             text not null default 'transacao' check (source in ('transacao','manual'));

create index if not exists payout_rules_clinic_idx on payout_rules (clinic_id, is_active, priority desc);
create index if not exists medical_payout_items_tx_idx on medical_payout_items (transaction_id);
create index if not exists medical_payout_items_rule_idx on medical_payout_items (rule_id);

alter table payout_rules enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('payout_rules', array['clinic_admin','finance'], array['clinic_admin','finance'], array['clinic_admin'])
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
    grant select, insert, update, delete on table payout_rules to clinicos_app;
  end if;
end $$;

do $$
begin
  drop trigger if exists trg_audit_payout_rules on payout_rules;
  create trigger trg_audit_payout_rules after insert or update or delete on payout_rules
    for each row execute function fn_audit_row();
end $$;

insert into schema_migrations (version) values ('042_finance_stage5_payouts')
on conflict (version) do nothing;
