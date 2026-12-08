-- =============================================================================
-- ClinicOS - 035 - Estoque: fundacao (cadastro mestre, categorias, fornecedores, locais, codigos)
-- =============================================================================
-- Evolucao aditiva do modulo Estoque. Preserva inventory_items/inventory_movements.
-- =============================================================================

-- 1) Extensao do cadastro mestre (inventory_items) ----------------------------
alter table inventory_items
  add column if not exists description text,
  add column if not exists brand text,
  add column if not exists internal_code text,
  add column if not exists gtin text,
  add column if not exists purchase_unit text,
  add column if not exists consumption_unit text,
  add column if not exists conversion_factor numeric(14,6) not null default 1,
  add column if not exists maximum_quantity numeric(14,3),
  add column if not exists control_lot boolean not null default false,
  add column if not exists control_expiry boolean not null default false,
  add column if not exists is_active boolean not null default true,
  add column if not exists notes text,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references users(id) on delete set null,
  add column if not exists updated_by uuid references users(id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inventory_items_conversion_factor_check') then
    alter table inventory_items add constraint inventory_items_conversion_factor_check check (conversion_factor > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inventory_items_maximum_quantity_check') then
    alter table inventory_items add constraint inventory_items_maximum_quantity_check check (maximum_quantity is null or maximum_quantity >= 0);
  end if;
end $$;

create index if not exists inventory_items_clinic_name_idx on inventory_items (clinic_id, lower(name)) where deleted_at is null;
create index if not exists inventory_items_clinic_active_idx on inventory_items (clinic_id, is_active) where deleted_at is null;

-- 2) Categorias ---------------------------------------------------------------
create table if not exists inventory_categories (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  parent_id   uuid references inventory_categories(id) on delete set null,
  name        text not null,
  description text,
  active      boolean not null default true,
  deleted_at  timestamptz,
  created_by  uuid references users(id) on delete set null,
  updated_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists inventory_categories_clinic_idx on inventory_categories (clinic_id, active) where deleted_at is null;
create unique index if not exists inventory_categories_name_uidx
  on inventory_categories (clinic_id, lower(name), coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where deleted_at is null;

alter table inventory_items
  add column if not exists category_id uuid references inventory_categories(id) on delete set null;
create index if not exists inventory_items_category_idx on inventory_items (clinic_id, category_id) where deleted_at is null;

-- 3) Fornecedores -------------------------------------------------------------
create table if not exists inventory_suppliers (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references clinics(id) on delete cascade,
  name         text not null,
  legal_name   text,
  document     text,
  contact_name text,
  phone        text,
  email        text,
  address      text,
  notes        text,
  active       boolean not null default true,
  deleted_at   timestamptz,
  created_by   uuid references users(id) on delete set null,
  updated_by   uuid references users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists inventory_suppliers_clinic_idx on inventory_suppliers (clinic_id, active) where deleted_at is null;
create unique index if not exists inventory_suppliers_name_uidx
  on inventory_suppliers (clinic_id, lower(name)) where deleted_at is null;

alter table inventory_items
  add column if not exists supplier_id uuid references inventory_suppliers(id) on delete set null;
create index if not exists inventory_items_supplier_idx on inventory_items (clinic_id, supplier_id) where deleted_at is null;

-- 4) Locais de estoque --------------------------------------------------------
create table if not exists inventory_locations (
  id         uuid primary key default gen_random_uuid(),
  clinic_id  uuid not null references clinics(id) on delete cascade,
  unit_id    uuid references clinic_units(id) on delete set null,
  name       text not null,
  type       text not null default 'setor',
  notes      text,
  active     boolean not null default true,
  deleted_at timestamptz,
  created_by uuid references users(id) on delete set null,
  updated_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inventory_locations_type_check check (type in ('setor','sala','armario','gaveta','deposito','farmacia','outro'))
);
create index if not exists inventory_locations_clinic_idx on inventory_locations (clinic_id, active) where deleted_at is null;
create unique index if not exists inventory_locations_name_uidx
  on inventory_locations (clinic_id, coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name))
  where deleted_at is null;

-- 5) Codigos de barras / identificadores --------------------------------------
create table if not exists inventory_product_barcodes (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  product_id  uuid not null references inventory_items(id) on delete cascade,
  code        text not null,
  code_type   text not null default 'internal',
  is_primary  boolean not null default false,
  notes       text,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint inventory_product_barcodes_type_check check (code_type in ('ean8','ean13','upc','code128','qrcode','gs1_datamatrix','internal','other'))
);
create index if not exists inventory_product_barcodes_product_idx on inventory_product_barcodes (clinic_id, product_id);
create unique index if not exists inventory_product_barcodes_code_uidx on inventory_product_barcodes (clinic_id, code);
create unique index if not exists inventory_product_barcodes_primary_uidx
  on inventory_product_barcodes (clinic_id, product_id) where is_primary;

-- 6) Extensao de movimentos (rastreabilidade/auditoria) -----------------------
alter table inventory_movements
  add column if not exists balance_before numeric(14,3),
  add column if not exists balance_after numeric(14,3),
  add column if not exists location_id uuid references inventory_locations(id) on delete set null,
  add column if not exists counterparty text,
  add column if not exists notes text,
  add column if not exists reversal_of_id uuid references inventory_movements(id) on delete restrict,
  add column if not exists source_module text,
  add column if not exists source_id text;

create index if not exists inventory_movements_item_created_idx on inventory_movements (clinic_id, item_id, created_at desc);
create index if not exists inventory_movements_reversal_idx on inventory_movements (clinic_id, reversal_of_id) where reversal_of_id is not null;

-- 7) RLS ----------------------------------------------------------------------
alter table inventory_categories enable row level security;
alter table inventory_suppliers enable row level security;
alter table inventory_locations enable row level security;
alter table inventory_product_barcodes enable row level security;

drop policy if exists inventory_categories_select on inventory_categories;
create policy inventory_categories_select on inventory_categories
  for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_categories_write on inventory_categories;
create policy inventory_categories_write on inventory_categories
  for all using (app_has_any_role(clinic_id, array['clinic_admin','finance']))
  with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

drop policy if exists inventory_suppliers_select on inventory_suppliers;
create policy inventory_suppliers_select on inventory_suppliers
  for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_suppliers_write on inventory_suppliers;
create policy inventory_suppliers_write on inventory_suppliers
  for all using (app_has_any_role(clinic_id, array['clinic_admin','finance']))
  with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

drop policy if exists inventory_locations_select on inventory_locations;
create policy inventory_locations_select on inventory_locations
  for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_locations_write on inventory_locations;
create policy inventory_locations_write on inventory_locations
  for all using (app_has_any_role(clinic_id, array['clinic_admin','finance']))
  with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

drop policy if exists inventory_product_barcodes_select on inventory_product_barcodes;
create policy inventory_product_barcodes_select on inventory_product_barcodes
  for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_product_barcodes_write on inventory_product_barcodes;
create policy inventory_product_barcodes_write on inventory_product_barcodes
  for all using (app_has_any_role(clinic_id, array['clinic_admin','finance']))
  with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

-- 8) Auditoria ----------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_categories') then
    create trigger trg_audit_inventory_categories after insert or update or delete on inventory_categories
      for each row execute function fn_audit_row();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_suppliers') then
    create trigger trg_audit_inventory_suppliers after insert or update or delete on inventory_suppliers
      for each row execute function fn_audit_row();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_locations') then
    create trigger trg_audit_inventory_locations after insert or update or delete on inventory_locations
      for each row execute function fn_audit_row();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_product_barcodes') then
    create trigger trg_audit_inventory_product_barcodes after insert or update or delete on inventory_product_barcodes
      for each row execute function fn_audit_row();
  end if;
end $$;

-- 9) Permissoes granulares (aditivas) -----------------------------------------
insert into permissions (module_id, key, action, description)
select m.id, m.key || ':' || v.action, v.action, v.description
from (
  values
    ('estoque', 'movements', 'Registrar movimentacoes de estoque'),
    ('estoque', 'reports',   'Visualizar relatorios de estoque'),
    ('estoque', 'audit',     'Visualizar auditoria de estoque')
) as v(module_key, action, description)
join modules m on m.key = v.module_key
on conflict (key) do update set
  module_id = excluded.module_id,
  action = excluded.action,
  description = excluded.description;

insert into role_permissions (role, permission_id)
select r.role::app_role, p.id
from (values ('clinic_admin'), ('finance')) as r(role)
join permissions p on p.key in ('estoque:movements', 'estoque:reports', 'estoque:audit')
on conflict do nothing;

-- 10) Grants (tabelas novas) --------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant usage on schema public to clinicos_app;
    grant select, insert, update, delete on
      inventory_categories,
      inventory_suppliers,
      inventory_locations,
      inventory_product_barcodes
    to clinicos_app;
  end if;
end $$;

insert into schema_migrations (version) values ('035_estoque_foundation')
on conflict (version) do nothing;
