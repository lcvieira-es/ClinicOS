-- =============================================================================
-- ClinicOS - 044 - Convenios: guias completas e glosas (contestacao/recuperacao)
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

create table if not exists claim_glosas (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references clinics(id) on delete cascade,
  claim_id          uuid not null references insurance_claims(id) on delete cascade,
  glosa_type        text not null default 'parcial'
    check (glosa_type in ('total', 'parcial')),
  amount            numeric(12,2) not null check (amount > 0),
  reason_category   text not null
    check (reason_category in (
      'cadastro', 'auditoria_tecnica', 'prazo', 'valor', 'duplicidade',
      'documentacao', 'falta_autorizacao', 'outra'
    )),
  reason            text,
  status            text not null default 'aberta'
    check (status in ('aberta', 'contestada', 'recuperada', 'perdida', 'aceita', 'cancelada')),
  contest_deadline  date,
  contested_at      date,
  resolved_at       date,
  recovered_amount  numeric(12,2) not null default 0 check (recovered_amount >= 0),
  resolution_notes  text,
  created_by        uuid references users(id) on delete set null,
  updated_by        uuid references users(id) on delete set null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  check (recovered_amount <= amount)
);

create index if not exists claim_glosas_claim_idx on claim_glosas (clinic_id, claim_id);
create index if not exists claim_glosas_status_idx on claim_glosas (clinic_id, status, created_at desc);
create index if not exists claim_glosas_deadline_idx on claim_glosas (clinic_id, contest_deadline)
  where status in ('aberta', 'contestada');

-- Guias: apoio aos filtros e consultas de faturamento.
create index if not exists insurance_claims_clinic_status_idx on insurance_claims (clinic_id, status);
create index if not exists insurance_claims_clinic_paid_idx on insurance_claims (clinic_id, paid_at);

-- Permissao exclusiva de glosas (financeiro/contratual).
insert into permissions (module_id, key, action, description)
select m.id, 'convenios:glosas', 'glosas', 'Gerenciar glosas de convenio'
  from modules m
 where m.key = 'convenios'
on conflict (key) do update set module_id = excluded.module_id,
                                action = excluded.action,
                                description = excluded.description;

insert into role_permissions (role, permission_id)
select r.role::app_role, p.id
  from (values ('clinic_admin'), ('finance')) as r(role)
  join permissions p on p.key = 'convenios:glosas'
on conflict do nothing;

alter table claim_glosas enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('claim_glosas', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','finance'], array['clinic_admin'])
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
    grant select, insert, update, delete on table claim_glosas to clinicos_app;
  end if;
end $$;

do $$
begin
  drop trigger if exists trg_audit_claim_glosas on claim_glosas;
  create trigger trg_audit_claim_glosas after insert or update or delete on claim_glosas
    for each row execute function fn_audit_row();
end $$;

insert into schema_migrations (version) values ('044_convenios_glosas')
on conflict (version) do nothing;
