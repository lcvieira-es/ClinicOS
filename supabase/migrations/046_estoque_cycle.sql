-- =============================================================================
-- ClinicOS - 046 - Estoque: inventario ciclico (aditivo/compativel)
-- =============================================================================

create table if not exists inventory_cycles (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  unit_id     uuid references clinic_units(id) on delete set null,
  status      text not null default 'aberto' check (status in ('aberto', 'fechado')),
  notes       text,
  opened_by   uuid references users(id) on delete set null,
  closed_by   uuid references users(id) on delete set null,
  opened_at   timestamptz not null default now(),
  closed_at   timestamptz
);

create index if not exists inventory_cycles_clinic_idx
  on inventory_cycles (clinic_id, opened_at desc);
create index if not exists inventory_cycles_open_idx
  on inventory_cycles (clinic_id) where status = 'aberto';

create table if not exists inventory_counts (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  cycle_id    uuid not null references inventory_cycles(id) on delete cascade,
  item_id     uuid not null references inventory_items(id) on delete cascade,
  expected_qty numeric(14,3) not null,
  counted_qty numeric(14,3) not null check (counted_qty >= 0),
  difference  numeric(14,3) not null,
  counted_by  uuid references users(id) on delete set null,
  counted_at  timestamptz not null default now(),
  unique (cycle_id, item_id)
);

create index if not exists inventory_counts_cycle_idx
  on inventory_counts (cycle_id, item_id);
create index if not exists inventory_counts_clinic_idx
  on inventory_counts (clinic_id, counted_at desc);

alter table inventory_cycles enable row level security;
alter table inventory_counts enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('inventory_cycles', array['clinic_admin','finance','receptionist'], array['clinic_admin','finance'], array['clinic_admin']),
      ('inventory_counts', array['clinic_admin','finance','receptionist'], array['clinic_admin','finance'], array['clinic_admin'])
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
    grant select, insert, update, delete on table inventory_cycles, inventory_counts to clinicos_app;
  end if;
end $$;

do $$
declare t text;
begin
  foreach t in array array['inventory_cycles','inventory_counts'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('046_estoque_cycle')
on conflict (version) do nothing;
