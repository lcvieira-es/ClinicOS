-- =============================================================================
-- ClinicOS · 030 · Chamador multilíngue e notificações (WhatsApp)
-- =============================================================================
-- Catálogo extensível de idiomas/traduções, preferências individuais do
-- paciente, consentimento, configuração de notificações e log de mensagens.
-- Nenhuma migration antiga é alterada. Todo dado é tenant-scoped, exceto o
-- catálogo global de idiomas/traduções base.
-- =============================================================================

-- Catálogo de idiomas (extensível pelo administrador) ------------------------
create table if not exists queue_languages (
  code          text primary key,
  name          text not null,
  english_name  text,
  active        boolean not null default true,
  built_in      boolean not null default false,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

insert into queue_languages (code, name, english_name, built_in) values
  ('pt-BR','Português (Brasil)','Portuguese (Brazil)',true),
  ('en-US','English (United States)','English (United States)',true),
  ('es-ES','Español (España)','Spanish (Spain)',true),
  ('fr-FR','Français (France)','French (France)',true),
  ('de-DE','Deutsch (Deutschland)','German (Germany)',true),
  ('it-IT','Italiano (Italia)','Italian (Italy)',true),
  ('ja-JP','日本語 (日本)','Japanese (Japan)',true),
  ('zh-CN','中文 (中国)','Chinese (China)',true)
on conflict (code) do update set name=excluded.name, english_name=excluded.english_name, built_in=true;

-- Traduções: clinic_id nulo = base global; valores por clínica sobrepõem ------
create table if not exists queue_translations (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid references clinics(id) on delete cascade,
  language_code text not null references queue_languages(code) on delete cascade,
  key           text not null,
  value         text not null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
-- clinic_id nulo (base global) também precisa ser único
delete from queue_translations a using queue_translations b
 where a.clinic_id is null and b.clinic_id is null
   and a.language_code = b.language_code and a.key = b.key
   and a.ctid > b.ctid;
create unique index if not exists queue_translations_scope_idx
  on queue_translations (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), language_code, key);
create index if not exists queue_translations_lookup_idx
  on queue_translations (language_code, key) where clinic_id is null;

insert into queue_translations (clinic_id, language_code, key, value) values
  (null,'pt-BR','panel.room','Dirija-se ao consultório {room}.'),
  (null,'en-US','panel.room','Please proceed to consultation room {room}.'),
  (null,'es-ES','panel.room','Diríjase al consultorio número {room}.'),
  (null,'fr-FR','panel.room','Veuillez vous rendre en salle de consultation {room}.'),
  (null,'de-DE','panel.room','Bitte begeben Sie sich in Behandlungsraum {room}.'),
  (null,'it-IT','panel.room','Si prega di recarsi in sala di consultazione {room}.'),
  (null,'ja-JP','panel.room','診察室 {room} へお越しください。'),
  (null,'zh-CN','panel.room','请前往诊室 {room}。'),
  (null,'pt-BR','whatsapp.called','Olá, {patient}! Sua senha {ticket} foi chamada. Por favor, dirija-se ao {room}. Sua equipe está aguardando você.'),
  (null,'en-US','whatsapp.called','Hello, {patient}! Your ticket {ticket} has been called. Please proceed to {room}. Your team is waiting for you.'),
  (null,'es-ES','whatsapp.called','¡Hola, {patient}! Su senha {ticket} ha sido llamada. Por favor, diríjase al {room}. Su equipo está esperando.'),
  (null,'fr-FR','whatsapp.called','Bonjour {patient} ! Votre ticket {ticket} a été appelé. Veuillez vous rendre en salle {room}. Votre équipe vous attend.'),
  (null,'de-DE','whatsapp.called','Hallo {patient}! Ihre Nummer {ticket} wurde aufgerufen. Bitte begeben Sie sich in Raum {room}. Ihr Team wartet auf Sie.'),
  (null,'it-IT','whatsapp.called','Ciao {patient}! Il tuo ticket {ticket} è stato chiamato. Recati in sala {room}. Il team ti aspetta.'),
  (null,'ja-JP','whatsapp.called','{patient} 様、整理券 {ticket} をお呼びしています。{room} へお越しください。'),
  (null,'zh-CN','whatsapp.called','您好 {patient}！您的号码 {ticket} 已被呼叫。请前往 {room}。')
on conflict (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), language_code, key) do nothing;

-- Dígitos para leitura fonética (extensível pela interface de traduções) -----
insert into queue_translations (clinic_id, language_code, key, value) values
  (null,'pt-BR','digit.0','zero'),(null,'pt-BR','digit.1','um'),(null,'pt-BR','digit.2','dois'),(null,'pt-BR','digit.3','três'),(null,'pt-BR','digit.4','quatro'),(null,'pt-BR','digit.5','cinco'),(null,'pt-BR','digit.6','seis'),(null,'pt-BR','digit.7','sete'),(null,'pt-BR','digit.8','oito'),(null,'pt-BR','digit.9','nove'),
  (null,'en-US','digit.0','zero'),(null,'en-US','digit.1','one'),(null,'en-US','digit.2','two'),(null,'en-US','digit.3','three'),(null,'en-US','digit.4','four'),(null,'en-US','digit.5','five'),(null,'en-US','digit.6','six'),(null,'en-US','digit.7','seven'),(null,'en-US','digit.8','eight'),(null,'en-US','digit.9','nine'),
  (null,'es-ES','digit.0','cero'),(null,'es-ES','digit.1','uno'),(null,'es-ES','digit.2','dos'),(null,'es-ES','digit.3','tres'),(null,'es-ES','digit.4','cuatro'),(null,'es-ES','digit.5','cinco'),(null,'es-ES','digit.6','seis'),(null,'es-ES','digit.7','siete'),(null,'es-ES','digit.8','ocho'),(null,'es-ES','digit.9','nueve'),
  (null,'fr-FR','digit.0','zéro'),(null,'fr-FR','digit.1','un'),(null,'fr-FR','digit.2','deux'),(null,'fr-FR','digit.3','trois'),(null,'fr-FR','digit.4','quatre'),(null,'fr-FR','digit.5','cinq'),(null,'fr-FR','digit.6','six'),(null,'fr-FR','digit.7','sept'),(null,'fr-FR','digit.8','huit'),(null,'fr-FR','digit.9','neuf'),
  (null,'de-DE','digit.0','null'),(null,'de-DE','digit.1','eins'),(null,'de-DE','digit.2','zwei'),(null,'de-DE','digit.3','drei'),(null,'de-DE','digit.4','vier'),(null,'de-DE','digit.5','fünf'),(null,'de-DE','digit.6','sechs'),(null,'de-DE','digit.7','sieben'),(null,'de-DE','digit.8','acht'),(null,'de-DE','digit.9','neun'),
  (null,'it-IT','digit.0','zero'),(null,'it-IT','digit.1','uno'),(null,'it-IT','digit.2','due'),(null,'it-IT','digit.3','tre'),(null,'it-IT','digit.4','quattro'),(null,'it-IT','digit.5','cinque'),(null,'it-IT','digit.6','sei'),(null,'it-IT','digit.7','sette'),(null,'it-IT','digit.8','otto'),(null,'it-IT','digit.9','nove'),
  (null,'ja-JP','digit.0','ゼロ'),(null,'ja-JP','digit.1','イチ'),(null,'ja-JP','digit.2','ニ'),(null,'ja-JP','digit.3','サン'),(null,'ja-JP','digit.4','ヨン'),(null,'ja-JP','digit.5','ゴ'),(null,'ja-JP','digit.6','ロク'),(null,'ja-JP','digit.7','ナナ'),(null,'ja-JP','digit.8','ハチ'),(null,'ja-JP','digit.9','キュウ'),
  (null,'zh-CN','digit.0','零'),(null,'zh-CN','digit.1','一'),(null,'zh-CN','digit.2','二'),(null,'zh-CN','digit.3','三'),(null,'zh-CN','digit.4','四'),(null,'zh-CN','digit.5','五'),(null,'zh-CN','digit.6','六'),(null,'zh-CN','digit.7','七'),(null,'zh-CN','digit.8','八'),(null,'zh-CN','digit.9','九')
on conflict (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), language_code, key) do nothing;

-- Preferências individuais do paciente ---------------------------------------
create table if not exists queue_patient_preferences (
  id                      uuid primary key default gen_random_uuid(),
  clinic_id               uuid not null references clinics(id) on delete cascade,
  patient_id              uuid not null references patients(id) on delete cascade,
  language_code           text references queue_languages(code),
  announce_voice          boolean not null default true,
  display_visual          boolean not null default true,
  whatsapp_notify         boolean not null default false,
  pronunciation_override  text,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (clinic_id, patient_id)
);

-- Consentimento de comunicação (separado do LGPD clínico) --------------------
create table if not exists queue_notification_consents (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references clinics(id) on delete cascade,
  patient_id  uuid not null references patients(id) on delete cascade,
  channel     text not null default 'whatsapp' check (channel = 'whatsapp'),
  granted     boolean not null,
  phone_e164  text,
  source      text not null,
  granted_at  timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists queue_notification_consents_idx
  on queue_notification_consents (clinic_id, patient_id, created_at desc);

-- Configuração de notificações por clínica/unidade (segredos por referência) --
create table if not exists queue_notification_settings (
  id                       uuid primary key default gen_random_uuid(),
  clinic_id                uuid not null references clinics(id) on delete cascade,
  unit_id                  uuid references clinic_units(id) on delete cascade,
  enabled                  boolean not null default false,
  language_code            text references queue_languages(code),
  send_on_first_call       boolean not null default true,
  send_on_recall           boolean not null default false,
  phone_number_id          text,
  business_account_id      text,
  api_version              text not null default 'v21.0',
  access_token_ref         text,
  webhook_verify_token_ref text,
  app_secret_ref           text,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
create unique index if not exists queue_notification_settings_scope_idx
  on queue_notification_settings (clinic_id, coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Templates por idioma -------------------------------------------------------
create table if not exists queue_whatsapp_templates (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references clinics(id) on delete cascade,
  language_code  text not null references queue_languages(code) on delete cascade,
  key            text not null,
  template_name  text not null,
  body           text not null,
  approved       boolean not null default false,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (clinic_id, language_code, key)
);

-- Log de notificações (idempotência + estados) -------------------------------
create table if not exists queue_notification_logs (
  id                 uuid primary key default gen_random_uuid(),
  clinic_id          uuid not null references clinics(id) on delete cascade,
  patient_id         uuid references patients(id) on delete set null,
  ticket_id          uuid references queue_tickets(id) on delete set null,
  call_id            uuid references queue_calls(id) on delete set null,
  channel            text not null default 'whatsapp' check (channel = 'whatsapp'),
  idempotency_key    text not null,
  language_code      text,
  phone_e164         text,
  body               text,
  template_key       text,
  status             text not null default 'pending'
    check (status in ('pending','queued','sent','delivered','read','failed','cancelled')),
  provider_message_id text,
  error              text,
  attempts           integer not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (clinic_id, idempotency_key)
);
create index if not exists queue_notification_logs_pending_idx
  on queue_notification_logs (status, created_at) where status = 'pending';
create index if not exists queue_notification_logs_clinic_idx
  on queue_notification_logs (clinic_id, created_at desc);

-- Triggers de auditoria/atualização ------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'queue_translations','queue_patient_preferences','queue_notification_consents',
    'queue_notification_settings','queue_whatsapp_templates','queue_notification_logs'
  ]
  loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

-- RLS -------------------------------------------------------------------------
do $$
declare r record;
begin
  for r in
    select * from (values
      ('queue_translations',          array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin'], array['clinic_admin']),
      ('queue_patient_preferences',   array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','receptionist','doctor'], array['clinic_admin']),
      ('queue_notification_consents', array['clinic_admin','doctor','receptionist','finance'], array['clinic_admin','receptionist','doctor'], array['clinic_admin']),
      ('queue_notification_settings', array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin'], array['clinic_admin']),
      ('queue_whatsapp_templates',    array['clinic_admin','receptionist','doctor','finance'], array['clinic_admin'], array['clinic_admin']),
      ('queue_notification_logs',     array['clinic_admin','finance','receptionist','doctor'], array['clinic_admin','receptionist','doctor'], array['clinic_admin'])
    ) as t(tbl, read_roles, write_roles, delete_roles)
  loop
    execute format('alter table %I enable row level security', r.tbl);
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

alter table queue_languages enable row level security;
drop policy if exists languages_select on queue_languages;
drop policy if exists languages_write on queue_languages;
create policy languages_select on queue_languages for select using (true);
create policy languages_write on queue_languages for all
  using (app_has_any_role(app_current_clinic_id(), array['clinic_admin']))
  with check (app_has_any_role(app_current_clinic_id(), array['clinic_admin']));

alter table queue_translations enable row level security;
drop policy if exists translations_global_select on queue_translations;
create policy translations_global_select on queue_translations
  for select using (clinic_id is null);

-- Grants do papel de runtime --------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant usage on schema public to clinicos_app;
    grant select, insert, update, delete on
      queue_languages, queue_translations, queue_patient_preferences,
      queue_notification_consents, queue_notification_settings,
      queue_whatsapp_templates, queue_notification_logs to clinicos_app;
  end if;
end $$;

-- Serviços SQL de idioma/tradução/pronúncia ----------------------------------
create or replace function app_chamador_translate(p_clinic uuid, p_lang text, p_key text)
returns text language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(
    (select value from queue_translations where clinic_id = p_clinic and language_code = p_lang and key = p_key),
    (select value from queue_translations where clinic_id is null and language_code = p_lang and key = p_key),
    (select value from queue_translations where clinic_id is null and language_code = 'pt-BR' and key = p_key),
    ''
  )
$$;

create or replace function app_chamador_resolve_language(p_patient uuid, p_unit uuid, p_clinic uuid)
returns text language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce(
    (select language_code from queue_patient_preferences
      where clinic_id = p_clinic and patient_id = p_patient and language_code is not null),
    (select language_code from queue_notification_settings
      where clinic_id = p_clinic and unit_id = p_unit and language_code is not null),
    (select language_code from queue_notification_settings
      where clinic_id = p_clinic and unit_id is null and language_code is not null),
    'pt-BR'
  )
$$;

create or replace function app_chamador_speak_ticket(p_ticket text, p_lang text, p_override text)
returns text language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_out text := '';
  v_i int;
  v_ch text;
  v_word text;
begin
  if p_override is not null and btrim(p_override) <> '' then
    return p_override;
  end if;
  if p_ticket is null then
    return '';
  end if;
  for v_i in 1..length(p_ticket) loop
    v_ch := upper(substring(p_ticket from v_i for 1));
    if v_ch ~ '^[0-9]$' then
      v_word := app_chamador_translate(null, p_lang, 'digit.' || v_ch);
    else
      v_word := app_chamador_translate(null, p_lang, 'letter.' || v_ch);
    end if;
    if v_word = '' then
      v_word := v_ch;
    end if;
    v_out := v_out || case when v_out = '' then '' else ', ' end || v_word;
  end loop;
  return v_out;
end;
$$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant execute on function
      app_chamador_translate(uuid,text,text),
      app_chamador_resolve_language(uuid,uuid,uuid),
      app_chamador_speak_ticket(text,text,text) to clinicos_app;
  end if;
end $$;

-- Catálogo comercial: adicionais de assinatura -------------------------------
insert into modules
  (key, name, description, category, audience, icon, route, is_core, is_plan, is_active, sort_order)
values
  ('clinic_chamador_i18n','Chamador multilíngue','Anúncios e instruções no idioma preferencial do paciente.','operacao','clinica','languages','/app/chamador/idiomas',false,true,true,36),
  ('clinic_chamador_whatsapp','Chamador WhatsApp','Notificações de chamada pelo WhatsApp Business Platform.','operacao','clinica','message-circle','/app/chamador/notificacoes',false,true,true,37)
on conflict (key) do update set
  name = excluded.name, description = excluded.description, category = excluded.category,
  audience = excluded.audience, icon = excluded.icon, route = excluded.route,
  is_plan = excluded.is_plan, is_active = excluded.is_active, sort_order = excluded.sort_order;

insert into plan_modules (plan_id, module_id)
select pl.id, m.id
  from plans pl cross join modules m
 where m.key in ('clinic_chamador_i18n','clinic_chamador_whatsapp')
   and pl.slug in ('professional','enterprise')
on conflict do nothing;

insert into clinic_modules (clinic_id, module_id, enabled, source, activated_at)
select s.clinic_id, m.id, true, 'plano', now()
  from subscriptions s
  join plans pl on pl.id = s.plan_id
  cross join modules m
 where m.key in ('clinic_chamador_i18n','clinic_chamador_whatsapp')
   and pl.slug in ('professional','enterprise')
   and s.status <> 'cancelada'
on conflict (clinic_id, module_id) do update set
  enabled = true, source = 'plano', activated_at = coalesce(clinic_modules.activated_at, now());

insert into schema_migrations (version) values ('030_chamador_global')
on conflict (version) do nothing;
