-- =============================================================================
-- ClinicOS - 052 - Telemedicina: modulo, permissoes e plano
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

-- 1) Modulo -----------------------------------------------------------------
insert into modules
  (key, name, description, category, audience, icon, route, is_core, is_plan, is_active, sort_order)
values
  ('telemedicina', 'Telemedicina', 'Consultas por video, sala de espera, sessao remota e indicadores.', 'operacao', 'clinica', 'video', '/app/telemedicina', false, true, true, 35)
on conflict (key) do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  audience = excluded.audience,
  icon = excluded.icon,
  route = excluded.route,
  is_core = excluded.is_core,
  is_plan = excluded.is_plan,
  is_active = excluded.is_active,
  sort_order = excluded.sort_order;

-- 2) Funcionalidades ---------------------------------------------------------
insert into module_features (module_id, key, name, description, sort_order)
select m.id, v.feature_key, v.name, v.description, v.sort_order
from (
  values
    ('telemedicina', 'sala-espera-virtual', 'Sala de espera virtual', 'Checklist, identidade e entrada segura.', 10),
    ('telemedicina', 'videoconsulta', 'Videoconsulta', 'Sessao de atendimento remoto integrada a consulta.', 20),
    ('telemedicina', 'consentimento-remoto', 'Consentimento remoto', 'Registro de consentimento antes do atendimento.', 30),
    ('telemedicina', 'convites-links', 'Convites e links', 'Links individuais para paciente e equipe.', 40),
    ('telemedicina', 'indicadores-telemedicina', 'Indicadores', 'Sessoes, tempo de espera e comparecimento.', 50)
) as v(module_key, feature_key, name, description, sort_order)
join modules m on m.key = v.module_key
on conflict (module_id, key) do update set
  name = excluded.name,
  description = excluded.description,
  sort_order = excluded.sort_order;

-- 3) Permissoes --------------------------------------------------------------
insert into permissions (module_id, key, action, description)
select m.id, v.key, v.action, v.description
from (
  values
    ('telemedicina', 'telemedicina:view', 'view', 'Visualizar telemedicina'),
    ('telemedicina', 'telemedicina:create', 'create', 'Criar sessao de telemedicina'),
    ('telemedicina', 'telemedicina:edit', 'edit', 'Editar sessao/sala de espera'),
    ('telemedicina', 'telemedicina:start', 'start', 'Iniciar e encerrar sessao'),
    ('telemedicina', 'telemedicina:join', 'join', 'Entrar na sala de telemedicina'),
    ('telemedicina', 'telemedicina:cancel', 'cancel', 'Cancelar sessao de telemedicina'),
    ('telemedicina', 'telemedicina:settings', 'settings', 'Configurar telemedicina da clinica'),
    ('telemedicina', 'telemedicina:metrics', 'metrics', 'Visualizar indicadores de telemedicina')
) as v(module_key, key, action, description)
join modules m on m.key = v.module_key
on conflict (key) do update set
  module_id = excluded.module_id,
  action = excluded.action,
  description = excluded.description;

-- 4) Papel -> permissoes -----------------------------------------------------
-- clinic_admin recebe automaticamente por regra existente? (012 concede audience clinica ao admin). Mas para seguranca/idempotencia:
insert into role_permissions (role, permission_id)
select 'clinic_admin', p.id
from permissions p
where p.key like 'telemedicina:%'
on conflict do nothing;

insert into role_permissions (role, permission_id)
select 'doctor', p.id
from permissions p
where p.key = any (array[
  'telemedicina:view', 'telemedicina:create', 'telemedicina:edit', 'telemedicina:start', 'telemedicina:join', 'telemedicina:metrics'
])
on conflict do nothing;

insert into role_permissions (role, permission_id)
select 'receptionist', p.id
from permissions p
where p.key = any (array[
  'telemedicina:view', 'telemedicina:create', 'telemedicina:edit', 'telemedicina:cancel'
])
on conflict do nothing;

insert into role_permissions (role, permission_id)
select 'finance', p.id
from permissions p
where p.key = any (array[
  'telemedicina:view', 'telemedicina:metrics'
])
on conflict do nothing;

-- 5) Plano Enterprise inclui telemedicina por padrao ------------------------
insert into plan_modules (plan_id, module_id)
select p.id, m.id
from plans p
join modules m on m.key = 'telemedicina'
where p.slug = 'enterprise'
on conflict (plan_id, module_id) do nothing;

insert into schema_migrations (version) values ('052_telemedicine_permissions_catalog')
on conflict (version) do nothing;
