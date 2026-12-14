-- =============================================================================
-- ClinicOS - 056 - Telemedicina/Universal Access: enriquecimento de catalogo admin
-- =============================================================================
update modules
   set name = 'Telemedicina',
       description = 'Atendimento remoto por vídeo com sala de espera, consentimento, integração clínica e base Universal Access (legendas/tradução/Libras em evolução controlada).',
       is_active = true,
       is_plan = true,
       sort_order = 35
 where key = 'telemedicina';

update modules
   set name = 'Universal Access',
       description = 'Camada de acessibilidade para telemedicina: legendas, tradução assistiva e fundação Libras/avatar. Recurso nativo no Enterprise; pode ser aplicado como adicional em outros planos.',
       is_active = true,
       is_plan = true,
       sort_order = 36
 where key = 'universal_access';

-- garante features completas no módulo Telemedicina
insert into module_features (module_id, key, name, description, sort_order)
select m.id, v.feature_key, v.name, v.description, v.sort_order
from (
  values
    ('telemedicina', 'sala-espera-virtual', 'Sala de espera virtual', 'Checklist, identidade e entrada segura antes da videochamada.', 10),
    ('telemedicina', 'videoconsulta', 'Videoconsulta', 'Sessão de atendimento remoto integrada à consulta existente.', 20),
    ('telemedicina', 'consentimento-remoto', 'Consentimento remoto', 'Registro de consentimento antes do atendimento remoto.', 30),
    ('telemedicina', 'convites-links', 'Convites e links seguros', 'Links temporários para paciente/profissionais com token seguro.', 40),
    ('telemedicina', 'indicadores-telemedicina', 'Indicadores operacionais', 'Sessões, status, duração e acompanhamento operacional.', 50),
    ('telemedicina', 'universal-access-legendas', 'Universal Access - Legendas', 'Legendas/transcrição assistiva na sessão (base).', 60),
    ('telemedicina', 'universal-access-traducao', 'Universal Access - Tradução assistiva', 'Base para tradução multilíngue com aviso de não confirmação clínica automática.', 70),
    ('telemedicina', 'universal-access-libras', 'Universal Access - Libras/Avatar (fundação)', 'Fundação para avatar 3D e reconhecimento Libras, sem interpretação clínica automática.', 80)
) as v(module_key, feature_key, name, description, sort_order)
join modules m on m.key = v.module_key
on conflict (module_id, key) do update set
  name = excluded.name,
  description = excluded.description,
  sort_order = excluded.sort_order;

-- enterprise já nativo; demais planos sem inclusão automática
insert into plan_modules (plan_id, module_id)
select p.id, m.id from plans p join modules m on m.key='telemedicina' where p.slug='enterprise'
on conflict (plan_id, module_id) do nothing;

insert into plan_modules (plan_id, module_id)
select p.id, m.id from plans p join modules m on m.key='universal_access' where p.slug='enterprise'
on conflict (plan_id, module_id) do nothing;

delete from plan_modules pm
using plans p, modules m
where pm.plan_id = p.id and pm.module_id = m.id
  and p.slug in ('essential','professional')
  and m.key in ('telemedicina','universal_access');

insert into schema_migrations (version) values ('056_telemedicine_catalog_admin_enrichment')
on conflict (version) do nothing;
