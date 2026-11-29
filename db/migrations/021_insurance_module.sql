-- =============================================================================
-- ClinicOS · 021 · Módulo Convênios (gestão completa por clínica)
-- =============================================================================
-- Todas as tabelas desta migration são tenant-scoped (clinic_id) e protegidas
-- por RLS. O catálogo global `insurance_providers` permanece intacto — as
-- operadoras aqui são o cadastro operacional da clínica, opcionalmente
-- vinculadas ao catálogo via `provider_id`.
-- =============================================================================

-- Operadoras da clínica ------------------------------------------------------
create table insurers (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  provider_id       uuid references insurance_providers(id) on delete set null,
  code              text not null,
  name              text not null,
  legal_name        text,
  trade_name        text,
  cnpj              text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  ans_registration  text,
  entity_type       text not null default 'operadora_saude'
    check (entity_type in (
      'operadora_saude','seguradora_saude','cooperativa_medica','medicina_grupo',
      'autogestao','filantropica','administradora_beneficios','operadora_odontologica','outra'
    )),
  category          text,
  segment           text,
  website           text,
  logo_url          text,
  status            text not null default 'ativo' check (status in ('ativo','inativo')),
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users(id) on delete set null,
  updated_by        uuid references users(id) on delete set null,
  deleted_at        timestamptz,
  unique (clinic_id, code),
  unique (clinic_id, cnpj)
);

create table insurer_addresses (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  insurer_id  uuid not null references insurers(id) on delete cascade,
  kind        text not null default 'principal'
    check (kind in ('principal','correspondencia','faturamento')),
  cep         text,
  street      text,
  number      text,
  complement  text,
  neighborhood text,
  city        text,
  state       text,
  country     text not null default 'Brasil',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references users(id) on delete set null
);

create table insurer_contacts (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  insurer_id  uuid not null references insurers(id) on delete cascade,
  name        text not null,
  department  text
    check (department is null or department in (
      'comercial','credenciamento','autorizacoes','auditoria_medica',
      'faturamento','financeiro','atendimento_prestador','suporte_tecnico','outro'
    )),
  role        text,
  phone       text,
  whatsapp    text,
  email       text,
  extension   text,
  is_primary  boolean not null default false,
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references users(id) on delete set null
);
create unique index insurer_contacts_primary_idx
  on insurer_contacts (insurer_id) where is_primary;

create table insurer_documents (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  insurer_id          uuid references insurers(id) on delete cascade,
  contract_id         uuid,
  patient_insurance_id uuid,
  name                text not null,
  category            text not null
    check (category in (
      'contrato','aditivo','comprovante_cadastral','registro_ans',
      'tabela_precos','manual_faturamento','manual_autorizacao','carteirinha','outro'
    )),
  file_name           text not null,
  mime_type           text not null,
  content             bytea not null,
  issued_at           date,
  expires_at          date,
  version             integer not null default 1 check (version > 0),
  notes               text,
  created_at          timestamptz not null default now(),
  created_by          uuid references users(id) on delete set null
);

-- Contratos -----------------------------------------------------------------
create table insurance_contracts (
  id                    uuid primary key default gen_random_uuid(),
  clinic_id             uuid not null references clinics(id) on delete cascade,
  insurer_id            uuid not null references insurers(id) on delete restrict,
  unit_id               uuid references clinic_units(id) on delete set null,
  number                text not null,
  status                text not null default 'elaboracao'
    check (status in ('elaboracao','aguardando_assinatura','ativo','suspenso','renovacao','encerrado','cancelado')),
  signed_at             date,
  start_date            date not null,
  end_date              date,
  contract_type         text,
  payment_term_days     integer not null default 30 check (payment_term_days >= 0),
  billing_periodicity   text not null default 'mensal'
    check (billing_periodicity in ('semanal','quinzenal','mensal','bimestral','trimestral','semestral','anual')),
  adjustment_index      text,
  adjustment_base_date  date,
  adjustment_percent    numeric(6,3) not null default 0,
  owner_user_id         uuid references users(id) on delete set null,
  document_id           uuid,
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users(id) on delete set null,
  updated_by            uuid references users(id) on delete set null,
  deleted_at            timestamptz,
  unique (clinic_id, insurer_id, number),
  check (end_date is null or end_date >= start_date)
);
alter table insurance_contracts
  add constraint insurance_contracts_document_fk
  foreign key (document_id) references insurer_documents(id) on delete set null;
alter table insurer_documents
  add constraint insurer_documents_contract_fk
  foreign key (contract_id) references insurance_contracts(id) on delete cascade;

-- Planos --------------------------------------------------------------------
create table insurance_plans (
  id                      uuid primary key default gen_random_uuid(),
  clinic_id               uuid not null references clinics(id) on delete cascade,
  insurer_id              uuid not null references insurers(id) on delete restrict,
  name                    text not null,
  code                    text not null,
  ans_product_registration text,
  contracting_type        text not null default 'coletivo_empresarial'
    check (contracting_type in ('individual_familiar','coletivo_empresarial','coletivo_adesao')),
  segmentation            text not null default 'ambulatorial',
  geographic_coverage     text,
  accommodation           text,
  has_coparticipation     boolean not null default false,
  coparticipation_value   numeric(12,2),
  coparticipation_percent numeric(6,3),
  grace_rules             text,
  specialties             text[] not null default '{}',
  procedures              text[] not null default '{}',
  commercialization_start date,
  status                  text not null default 'ativo' check (status in ('ativo','inativo')),
  notes                   text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  created_by              uuid references users(id) on delete set null,
  updated_by              uuid references users(id) on delete set null,
  deleted_at              timestamptz,
  unique (clinic_id, insurer_id, code)
);

create table contract_plans (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  contract_id uuid not null references insurance_contracts(id) on delete cascade,
  plan_id     uuid not null references insurance_plans(id) on delete cascade,
  created_at  timestamptz not null default now(),
  created_by  uuid references users(id) on delete set null,
  unique (contract_id, plan_id)
);

-- Coberturas e procedimentos -------------------------------------------------
create table plan_coverages (
  id                    uuid primary key default gen_random_uuid(),
  clinic_id             uuid not null references clinics(id) on delete cascade,
  insurer_id            uuid not null references insurers(id) on delete restrict,
  contract_id           uuid references insurance_contracts(id) on delete cascade,
  plan_id               uuid not null references insurance_plans(id) on delete cascade,
  tuss_code             text,
  description           text not null,
  specialty             text,
  attendance_type       text,
  coverage              text not null default 'coberto'
    check (coverage in ('coberto','parcial','nao_coberto')),
  requires_authorization boolean not null default false,
  requires_audit        boolean not null default false,
  usage_limit           integer check (usage_limit is null or usage_limit >= 0),
  grace_period_days     integer check (grace_period_days is null or grace_period_days >= 0),
  valid_from            date,
  valid_until           date,
  status                text not null default 'ativo' check (status in ('ativo','inativo')),
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users(id) on delete set null,
  updated_by            uuid references users(id) on delete set null,
  deleted_at            timestamptz,
  check (valid_until is null or valid_from is null or valid_until >= valid_from)
);
create index plan_coverages_lookup_idx
  on plan_coverages (clinic_id, plan_id, tuss_code) where deleted_at is null;

-- Tabelas de preços ----------------------------------------------------------
create table price_tables (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  insurer_id  uuid not null references insurers(id) on delete restrict,
  contract_id uuid references insurance_contracts(id) on delete cascade,
  plan_id     uuid references insurance_plans(id) on delete cascade,
  name        text not null,
  version     text not null default '1',
  valid_from  date not null,
  valid_until date,
  status      text not null default 'ativo' check (status in ('ativo','inativo')),
  notes       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references users(id) on delete set null,
  updated_by  uuid references users(id) on delete set null,
  deleted_at  timestamptz,
  check (valid_until is null or valid_until >= valid_from)
);

create table price_items (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  table_id          uuid not null references price_tables(id) on delete cascade,
  tuss_code         text,
  procedure         text not null,
  reference_amount  numeric(12,2) not null default 0,
  contracted_amount numeric(12,2) not null default 0,
  adjustment_percent numeric(6,3) not null default 0,
  valid_from        date,
  valid_until       date,
  status            text not null default 'ativo' check (status in ('ativo','inativo')),
  notes             text,
  created_at        timestamptz not null default now(),
  created_by        uuid references users(id) on delete set null,
  unique (table_id, tuss_code, procedure)
);
create index price_items_lookup_idx on price_items (clinic_id, table_id);

-- Regras de autorização ------------------------------------------------------
create table authorization_rules (
  id                  uuid primary key default gen_random_uuid(),
  clinic_id           uuid not null references clinics(id) on delete cascade,
  insurer_id          uuid not null references insurers(id) on delete restrict,
  contract_id         uuid references insurance_contracts(id) on delete cascade,
  plan_id             uuid references insurance_plans(id) on delete cascade,
  coverage_id         uuid references plan_coverages(id) on delete cascade,
  requires_authorization boolean not null default true,
  guide_type          text,
  validity_days       integer check (validity_days is null or validity_days > 0),
  usage_limit         integer check (usage_limit is null or usage_limit >= 0),
  required_documents  text[] not null default '{}',
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  created_by          uuid references users(id) on delete set null,
  updated_by          uuid references users(id) on delete set null,
  deleted_at          timestamptz
);

create table insurance_authorizations (
  id                    uuid primary key default gen_random_uuid(),
  clinic_id             uuid not null references clinics(id) on delete cascade,
  patient_insurance_id  uuid,
  insurer_id            uuid not null references insurers(id) on delete restrict,
  contract_id           uuid references insurance_contracts(id) on delete set null,
  plan_id               uuid references insurance_plans(id) on delete set null,
  coverage_id           uuid references plan_coverages(id) on delete set null,
  appointment_id        uuid references appointments(id) on delete set null,
  guide_number          text not null,
  tuss_code             text,
  procedure             text,
  status                text not null default 'solicitada'
    check (status in ('solicitada','aguardando_analise','autorizada','parcialmente_autorizada','negada','expirada','cancelada')),
  authorization_number  text,
  password              text,
  valid_until           date,
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  created_by            uuid references users(id) on delete set null,
  updated_by            uuid references users(id) on delete set null,
  unique (clinic_id, guide_number)
);

-- Vínculos de convênio dos pacientes ----------------------------------------
create table patient_insurance (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  patient_id        uuid not null references patients(id) on delete cascade,
  insurer_id        uuid not null references insurers(id) on delete restrict,
  plan_id           uuid references insurance_plans(id) on delete restrict,
  card_number       text,
  beneficiary_code  text,
  holder_type       text not null default 'titular' check (holder_type in ('titular','dependente')),
  holder_name       text,
  holder_cpf        text check (holder_cpf is null or holder_cpf ~ '^[0-9]{11}$'),
  relationship      text,
  adhesion_date     date,
  expiry_date       date,
  is_primary        boolean not null default false,
  status            text not null default 'ativo'
    check (status in ('ativo','inativo','suspenso','expirado')),
  notes             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid references users(id) on delete set null,
  updated_by        uuid references users(id) on delete set null,
  deleted_at        timestamptz,
  check (expiry_date is null or adhesion_date is null or expiry_date >= adhesion_date)
);
create unique index patient_insurance_primary_idx
  on patient_insurance (patient_id) where is_primary and deleted_at is null;
create index patient_insurance_lookup_idx
  on patient_insurance (clinic_id, patient_id) where deleted_at is null;

alter table insurance_authorizations
  add constraint insurance_authorizations_patient_insurance_fk
  foreign key (patient_insurance_id) references patient_insurance(id) on delete set null;
alter table insurer_documents
  add constraint insurer_documents_patient_insurance_fk
  foreign key (patient_insurance_id) references patient_insurance(id) on delete cascade;

-- Extensões não destrutivas em guias existentes ------------------------------
alter table insurance_claims add column if not exists contract_id uuid;
alter table insurance_claims add column if not exists plan_id uuid;
alter table insurance_claims add column if not exists authorization_id uuid;
alter table insurance_claims add column if not exists unit_id uuid;
alter table insurance_claims add column if not exists guide_type text;
alter table insurance_claims add column if not exists updated_by uuid;
alter table insurance_claims
  add constraint insurance_claims_contract_fk
  foreign key (contract_id) references insurance_contracts(id) on delete set null;
alter table insurance_claims
  add constraint insurance_claims_plan_fk
  foreign key (plan_id) references insurance_plans(id) on delete set null;
alter table insurance_claims
  add constraint insurance_claims_authorization_fk
  foreign key (authorization_id) references insurance_authorizations(id) on delete set null;

-- Permissões -----------------------------------------------------------------
insert into permissions (module_id, key, action, description)
select m.id, v.key, split_part(v.key, ':', 2) as action, v.description
  from modules m
  cross join (values
    ('convenios:operadoras','Cadastrar operadoras da clínica'),
    ('convenios:contratos','Gerenciar contratos'),
    ('convenios:planos','Gerenciar planos de saúde'),
    ('convenios:coberturas','Configurar coberturas e procedimentos'),
    ('convenios:tabelas_precos','Gerenciar tabelas de preços'),
    ('convenios:autorizacoes','Gerenciar regras e autorizações'),
    ('convenios:documentos','Gerenciar documentos'),
    ('convenios:relatorios','Visualizar relatórios de convênios'),
    ('convenios:inativar','Inativar registros de convênios')
  ) as v(key, description)
 where m.key = 'convenios'
on conflict (key) do update set module_id = excluded.module_id, action = excluded.action, description = excluded.description;

-- clinic_admin: todas as permissões do módulo
insert into role_permissions (role, permission_id)
select 'clinic_admin', p.id
  from permissions p where p.key like 'convenios:%'
on conflict do nothing;
-- finance: operação financeira e contratual
insert into role_permissions (role, permission_id)
select 'finance', p.id
  from permissions p
 where p.key in (
   'convenios:view','convenios:create','convenios:edit','convenios:approve',
   'convenios:operadoras','convenios:contratos','convenios:planos',
   'convenios:coberturas','convenios:tabelas_precos','convenios:autorizacoes',
   'convenios:documentos','convenios:relatorios'
 )
on conflict do nothing;
-- recepção: consulta, vínculos e autorizações operacionais
insert into role_permissions (role, permission_id)
select 'receptionist', p.id
  from permissions p
 where p.key in ('convenios:view','convenios:autorizacoes','convenios:documentos')
on conflict do nothing;
-- médico: somente leitura
insert into role_permissions (role, permission_id)
select 'doctor', p.id from permissions p where p.key = 'convenios:view'
on conflict do nothing;

-- RLS ------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select * from (values
      ('insurers',              array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('insurer_addresses',     array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('insurer_contacts',      array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('insurer_documents',     array['clinic_admin','finance'],                          array['clinic_admin','finance'], array['clinic_admin']),
      ('insurance_contracts',   array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('insurance_plans',       array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('contract_plans',        array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('plan_coverages',        array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('price_tables',          array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('price_items',           array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('authorization_rules',   array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin']),
      ('insurance_authorizations', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance','receptionist'], array['clinic_admin']),
      ('patient_insurance',     array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','receptionist','finance'], array['clinic_admin'])
    ) as t(tbl, read_roles, write_roles, delete_roles)
  loop
    execute format('alter table %I enable row level security', r.tbl);
    execute format('drop policy if exists tenant_select on %I', r.tbl);
    execute format('drop policy if exists tenant_insert on %I', r.tbl);
    execute format('drop policy if exists tenant_update on %I', r.tbl);
    execute format('drop policy if exists tenant_delete on %I', r.tbl);
    execute format(
      'create policy tenant_select on %I for select using (app_has_any_role(clinic_id, %L::text[]))',
      r.tbl, r.read_roles
    );
    execute format(
      'create policy tenant_insert on %I for insert with check (app_has_any_role(clinic_id, %L::text[]))',
      r.tbl, r.write_roles
    );
    execute format(
      'create policy tenant_update on %I for update using (app_has_any_role(clinic_id, %L::text[])) with check (app_has_any_role(clinic_id, %L::text[]))',
      r.tbl, r.write_roles, r.write_roles
    );
    execute format(
      'create policy tenant_delete on %I for delete using (app_has_any_role(clinic_id, %L::text[]))',
      r.tbl, r.delete_roles
    );
  end loop;
end $$;

-- Grants do papel de runtime (010 granting só cobria as tabelas anteriores)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant usage on schema public to clinicos_app;
    grant select, insert, update, delete on
      insurers, insurer_addresses, insurer_contacts, insurer_documents,
      insurance_contracts, insurance_plans, contract_plans, plan_coverages,
      price_tables, price_items, authorization_rules, insurance_authorizations,
      patient_insurance, insurance_claims
      to clinicos_app;
  end if;
end $$;

-- Auditoria das novas tabelas ------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'insurers','insurer_addresses','insurer_contacts','insurer_documents',
    'insurance_contracts','insurance_plans','contract_plans','plan_coverages',
    'price_tables','price_items','authorization_rules','insurance_authorizations','patient_insurance'
  ]
  loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format(
      'create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()',
      t, t
    );
  end loop;
end $$;

-- Registro da migration (idempotente) ---------------------------------------
insert into schema_migrations (version) values ('021_insurance_module')
on conflict (version) do nothing;
