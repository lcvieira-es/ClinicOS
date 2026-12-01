-- =============================================================================
-- ClinicOS · 026 · Catálogo de especialidades do chamador
-- =============================================================================
-- Especialidades passam a ter registro próprio (nome + conteúdo descritivo),
-- com detalhes, edição e exclusão. O backup abaixo converte as especialidades
-- já identificadas em profissionais e configurações de senha, sem perder dados.
-- =============================================================================

create table if not exists queue_specialties (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  name        text not null,
  content     text,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid references users(id) on delete set null,
  updated_by  uuid references users(id) on delete set null,
  unique (clinic_id, name)
);

-- Backfill das especialidades já em uso --------------------------------------
insert into queue_specialties (clinic_id, name, content)
select c.id, s.name, 'Especialidade identificada nos profissionais e configurações da clínica.'
from clinics c
cross join lateral (
  select distinct unnest(p.specialties) as name
    from professionals p where p.clinic_id = c.id and p.status = 'ativo'
  union
  select distinct q.specialty as name
    from queue_settings q where q.clinic_id = c.id and q.deleted_at is null and q.specialty <> ''
) s
where not exists (
  select 1 from queue_specialties qs where qs.clinic_id = c.id and qs.name = s.name
);

drop trigger if exists trg_queue_specialties_updated_at on queue_specialties;
create trigger trg_queue_specialties_updated_at
  before update on queue_specialties
  for each row execute function fn_set_updated_at();

drop trigger if exists trg_audit_queue_specialties on queue_specialties;
create trigger trg_audit_queue_specialties
  after insert or update or delete on queue_specialties
  for each row execute function fn_audit_row();

-- RLS -------------------------------------------------------------------------
alter table queue_specialties enable row level security;
drop policy if exists tenant_select on queue_specialties;
drop policy if exists tenant_insert on queue_specialties;
drop policy if exists tenant_update on queue_specialties;
drop policy if exists tenant_delete on queue_specialties;
create policy tenant_select on queue_specialties for select
  using (app_has_any_role(clinic_id, array['clinic_admin','receptionist','doctor','finance']));
create policy tenant_insert on queue_specialties for insert
  with check (app_has_any_role(clinic_id, array['clinic_admin']));
create policy tenant_update on queue_specialties for update
  using (app_has_any_role(clinic_id, array['clinic_admin']))
  with check (app_has_any_role(clinic_id, array['clinic_admin']));
create policy tenant_delete on queue_specialties for delete
  using (app_has_any_role(clinic_id, array['clinic_admin']));

-- Grants do papel de runtime ---------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant usage on schema public to clinicos_app;
    grant select, insert, update, delete on queue_specialties to clinicos_app;
  end if;
end $$;

insert into schema_migrations (version) values ('026_chamador_specialties')
on conflict (version) do nothing;
