-- =============================================================================
-- ClinicOS - 038 - Fundacao financeira: competencia, origem, rastreio e idempotencia
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

alter table financial_transactions
  add column if not exists competence_date date,
  add column if not exists origin_type text not null default 'manual',
  add column if not exists origin_id uuid,
  add column if not exists updated_by uuid references users(id) on delete set null,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references users(id) on delete set null,
  add column if not exists cancel_reason text,
  add column if not exists cancel_type text,
  add column if not exists reversal_of_id uuid references financial_transactions(id) on delete restrict,
  add column if not exists reversed_by_id uuid references financial_transactions(id) on delete restrict,
  add column if not exists idempotency_key text;

update financial_transactions
   set competence_date = due_date
 where competence_date is null;

alter table financial_transactions
  alter column competence_date set default current_date;

-- Backfill seguro: so torna NOT NULL se nao houver nulos.
do $$
begin
  if not exists (select 1 from financial_transactions where competence_date is null) then
    alter table financial_transactions alter column competence_date set not null;
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'financial_transactions_cancel_type_chk'
  ) then
    alter table financial_transactions
      add constraint financial_transactions_cancel_type_chk
      check (cancel_type is null or cancel_type in ('cancelamento', 'estorno'));
  end if;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'financial_transactions_origin_type_chk'
  ) then
    alter table financial_transactions
      add constraint financial_transactions_origin_type_chk
      check (origin_type in ('manual', 'consulta', 'procedimento', 'convenio', 'estoque', 'contrato', 'integracao_externa'));
  end if;
end $$;

create unique index if not exists financial_transactions_idempotency_uidx
  on financial_transactions (clinic_id, idempotency_key)
  where idempotency_key is not null;

create index if not exists financial_transactions_unit_idx
  on financial_transactions (clinic_id, unit_id);
create index if not exists financial_transactions_category_idx
  on financial_transactions (clinic_id, category_id);
create index if not exists financial_transactions_patient_idx
  on financial_transactions (clinic_id, patient_id);
create index if not exists financial_transactions_professional_idx
  on financial_transactions (clinic_id, professional_id);
create index if not exists financial_transactions_origin_idx
  on financial_transactions (clinic_id, origin_type, origin_id);
create index if not exists financial_transactions_competence_idx
  on financial_transactions (clinic_id, competence_date);

insert into schema_migrations (version) values ('038_finance_foundation')
on conflict (version) do nothing;
