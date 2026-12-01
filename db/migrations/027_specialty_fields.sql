-- =============================================================================
-- ClinicOS · 027 · Campos Prefixo e Origem no catálogo de especialidades
-- =============================================================================
-- Detalhes e Edição de especialidades passam a exibir/alterar os campos
-- Especialidade, Conteúdo, Prefixo e Origem. Prefixo e Origem antes eram apenas
-- derivados; agora são persistidos (com backfill dos valores já em uso).
-- =============================================================================

alter table queue_specialties
  add column if not exists prefix text
    check (prefix is null or prefix ~ '^[A-Z]{1,4}$'),
  add column if not exists origin text;

-- Backfill a partir das configurações e profissionais existentes --------------
update queue_specialties sp
   set prefix = coalesce((
         select s.prefix from queue_settings s
          where s.clinic_id = sp.clinic_id and s.specialty = sp.name
            and s.deleted_at is null
          order by (s.unit_id is null) desc, s.updated_at desc
          limit 1
       ), 'C'),
       origin = case
         when exists (select 1 from queue_settings s
           where s.clinic_id = sp.clinic_id and s.specialty = sp.name and s.deleted_at is null)
          and exists (select 1 from professionals p
           where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties))
           then 'Configuração + profissionais'
         when exists (select 1 from queue_settings s
           where s.clinic_id = sp.clinic_id and s.specialty = sp.name and s.deleted_at is null)
           then 'Configuração de senhas'
         when exists (select 1 from professionals p
           where p.clinic_id = sp.clinic_id and sp.name = any(p.specialties))
           then 'Profissionais'
         else 'Cadastro manual'
       end
 where sp.prefix is null or sp.origin is null;

insert into schema_migrations (version) values ('027_specialty_fields')
on conflict (version) do nothing;
