-- =============================================================================
-- ClinicOS - 036 - Estoque: saldo por local (aditivo, compativel com saldo global)
-- =============================================================================

create table if not exists inventory_item_stocks (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  item_id     uuid not null references inventory_items(id) on delete cascade,
  location_id uuid not null references inventory_locations(id) on delete cascade,
  quantity    numeric(14,3) not null default 0,
  min_quantity numeric(14,3),
  max_quantity numeric(14,3),
  updated_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint inventory_item_stocks_quantity_check check (quantity >= 0),
  constraint inventory_item_stocks_min_check check (min_quantity is null or min_quantity >= 0),
  constraint inventory_item_stocks_max_check check (max_quantity is null or max_quantity >= 0)
);

create unique index if not exists inventory_item_stocks_uidx
  on inventory_item_stocks (clinic_id, item_id, location_id);
create index if not exists inventory_item_stocks_clinic_item_idx
  on inventory_item_stocks (clinic_id, item_id);
create index if not exists inventory_item_stocks_clinic_location_idx
  on inventory_item_stocks (clinic_id, location_id);

alter table inventory_movements
  add column if not exists location_balance_before numeric(14,3),
  add column if not exists location_balance_after numeric(14,3);

alter table inventory_item_stocks enable row level security;

drop policy if exists inventory_item_stocks_select on inventory_item_stocks;
create policy inventory_item_stocks_select on inventory_item_stocks
  for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_item_stocks_write on inventory_item_stocks;
create policy inventory_item_stocks_write on inventory_item_stocks
  for all using (app_has_any_role(clinic_id, array['clinic_admin','finance']))
  with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_item_stocks') then
    create trigger trg_audit_inventory_item_stocks after insert or update or delete on inventory_item_stocks
      for each row execute function fn_audit_row();
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant usage on schema public to clinicos_app;
    grant select, insert, update, delete on inventory_item_stocks to clinicos_app;
  end if;
end $$;

insert into schema_migrations (version) values ('036_estoque_stock_by_location')
on conflict (version) do nothing;
