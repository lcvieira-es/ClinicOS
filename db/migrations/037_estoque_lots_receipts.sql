-- =============================================================================
-- ClinicOS - 037 - Estoque: lotes e entrada por compra/NF (aditivo)
-- =============================================================================

create table if not exists inventory_lots (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  item_id     uuid not null references inventory_items(id) on delete cascade,
  lot_code    text not null,
  expires_at  date,
  quantity    numeric(14,3) not null default 0,
  unit_cost   numeric(14,2),
  supplier_id uuid references inventory_suppliers(id) on delete set null,
  notes       text,
  created_by  uuid references users(id) on delete set null,
  updated_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint inventory_lots_quantity_check check (quantity >= 0)
);
create unique index if not exists inventory_lots_uidx on inventory_lots (clinic_id, item_id, lot_code);
create index if not exists inventory_lots_clinic_item_idx on inventory_lots (clinic_id, item_id);
create index if not exists inventory_lots_expires_idx on inventory_lots (clinic_id, expires_at) where expires_at is not null;

create table if not exists inventory_receipts (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references clinics(id) on delete cascade,
  supplier_id  uuid references inventory_suppliers(id) on delete set null,
  location_id  uuid references inventory_locations(id) on delete set null,
  document_number text,
  issue_date   date,
  received_at  timestamptz not null default now(),
  notes        text,
  created_by   uuid references users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists inventory_receipts_clinic_idx on inventory_receipts (clinic_id, received_at desc);

create table if not exists inventory_receipt_items (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  receipt_id  uuid not null references inventory_receipts(id) on delete cascade,
  item_id     uuid not null references inventory_items(id) on delete restrict,
  lot_id      uuid references inventory_lots(id) on delete set null,
  quantity    numeric(14,3) not null,
  unit_cost   numeric(14,2),
  lot_code    text,
  expires_at  date,
  created_at  timestamptz not null default now(),
  constraint inventory_receipt_items_qty_check check (quantity > 0)
);
create index if not exists inventory_receipt_items_receipt_idx on inventory_receipt_items (clinic_id, receipt_id);

alter table inventory_movements
  add column if not exists lot_id uuid references inventory_lots(id) on delete set null,
  add column if not exists receipt_id uuid references inventory_receipts(id) on delete set null;

alter table inventory_lots enable row level security;
alter table inventory_receipts enable row level security;
alter table inventory_receipt_items enable row level security;

drop policy if exists inventory_lots_select on inventory_lots;
create policy inventory_lots_select on inventory_lots for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_lots_write on inventory_lots;
create policy inventory_lots_write on inventory_lots for all using (app_has_any_role(clinic_id, array['clinic_admin','finance'])) with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

drop policy if exists inventory_receipts_select on inventory_receipts;
create policy inventory_receipts_select on inventory_receipts for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_receipts_write on inventory_receipts;
create policy inventory_receipts_write on inventory_receipts for all using (app_has_any_role(clinic_id, array['clinic_admin','finance'])) with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

drop policy if exists inventory_receipt_items_select on inventory_receipt_items;
create policy inventory_receipt_items_select on inventory_receipt_items for select using (app_has_any_role(clinic_id, array['clinic_admin','doctor','receptionist','finance']));
drop policy if exists inventory_receipt_items_write on inventory_receipt_items;
create policy inventory_receipt_items_write on inventory_receipt_items for all using (app_has_any_role(clinic_id, array['clinic_admin','finance'])) with check (app_has_any_role(clinic_id, array['clinic_admin','finance']));

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_lots') then
    create trigger trg_audit_inventory_lots after insert or update or delete on inventory_lots for each row execute function fn_audit_row();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_receipts') then
    create trigger trg_audit_inventory_receipts after insert or update or delete on inventory_receipts for each row execute function fn_audit_row();
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_audit_inventory_receipt_items') then
    create trigger trg_audit_inventory_receipt_items after insert or update or delete on inventory_receipt_items for each row execute function fn_audit_row();
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant usage on schema public to clinicos_app;
    grant select, insert, update, delete on inventory_lots, inventory_receipts, inventory_receipt_items to clinicos_app;
  end if;
end $$;

insert into schema_migrations (version) values ('037_estoque_lots_receipts')
on conflict (version) do nothing;
