-- =============================================================================
-- ClinicOS · 057 · Notificacoes de agendamento (confirmacao e lembrete)
-- =============================================================================
-- Aditiva/compativel. Nenhuma migration antiga e alterada.
--
-- A transacao de agendamento apenas GRAVA um registro pendente nesta tabela
-- (idempotente). Nenhuma chamada HTTP acontece nesse caminho: falhas do
-- provedor nunca interrompem o fluxo clinico. O envio ocorre depois do commit
-- (after) e/ou pelo cron diario, com retentativa.
--
-- Chaves de idempotencia:
--   confirmacao -> <appointment_id>:confirmacao
--   lembrete    -> <appointment_id>:lembrete:<AAAA-MM-DD da consulta>
-- =============================================================================

-- 1) Fila de notificacoes de agendamento -------------------------------------
create table if not exists appointment_notifications (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references clinics(id) on delete cascade,
  appointment_id  uuid not null references appointments(id) on delete cascade,
  patient_id      uuid not null references patients(id) on delete cascade,
  unit_id         uuid references clinic_units(id) on delete set null,
  kind            text not null check (kind in ('confirmacao', 'lembrete')),
  channel         text not null default 'whatsapp' check (channel = 'whatsapp'),
  status          text not null default 'pendente'
    check (status in ('pendente', 'enviando', 'enviada', 'erro', 'ignorada')),
  send_after      timestamptz not null default now(),
  phone_e164      text,
  template_name   text,
  language_code   text,
  body_preview    text,
  idempotency_key text not null,
  attempts        integer not null default 0,
  last_error      text,
  sent_at         timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (clinic_id, idempotency_key)
);

create index if not exists appointment_notifications_due_idx
  on appointment_notifications (send_after, created_at)
  where status in ('pendente', 'enviando');
create index if not exists appointment_notifications_clinic_idx
  on appointment_notifications (clinic_id, created_at desc);
create index if not exists appointment_notifications_appointment_idx
  on appointment_notifications (appointment_id);

-- 2) Enfileiramento atomico (SECURITY DEFINER, sem HTTP) ----------------------
-- Retorna o id da notificacao criada ou NULL quando nada deve ser enviado
-- (sem consentimento, opt-out, template nao cadastrado/nao aprovado, consulta
-- cancelada/Passada ou registro ja existente — idempotencia).
create or replace function app_agenda_enqueue_notification(
  p_clinic uuid,
  p_appointment uuid,
  p_kind text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_appt      appointments%rowtype;
  v_pref      queue_patient_preferences%rowtype;
  v_consent   queue_notification_consents%rowtype;
  v_id        uuid;
  v_language  text;
  v_template  text;
  v_key       text;
  v_idem      text;
  v_localdate date;
  v_localtime text;
begin
  if p_kind not in ('confirmacao', 'lembrete') then
    return null;
  end if;

  select * into v_appt from appointments
   where id = p_appointment and clinic_id = p_clinic;
  if not found then
    return null;
  end if;

  -- Consulta cancelada/finalizada ou ja iniciada: nada a notificar.
  if v_appt.status not in ('agendada', 'confirmada', 'aguardando') then
    return null;
  end if;
  if v_appt.scheduled_start <= now() then
    return null;
  end if;

  -- Contexto identificado precisa ser membro da clinica ou dono do paciente
  -- (portal). Contexto sem usuario = caminho privilegiado do servidor (cron),
  -- que ja passou pela autenticacao do endpoint.
  if app_current_user_id() is not null
     and not app_is_member_of_clinic(p_clinic)
     and not app_owns_patient(v_appt.patient_id) then
    return null;
  end if;

  -- Opt-out individual do paciente (preferencia existente com whatsapp_notify=false).
  select * into v_pref from queue_patient_preferences
   where clinic_id = p_clinic and patient_id = v_appt.patient_id;
  if v_pref.id is not null and not v_pref.whatsapp_notify then
    return null;
  end if;

  -- Consentimento ativo de comunicacao por WhatsApp (LGPD) + telefone E.164.
  select * into v_consent from queue_notification_consents
   where clinic_id = p_clinic and patient_id = v_appt.patient_id
     and channel = 'whatsapp' and granted and revoked_at is null
   order by created_at desc limit 1;
  if v_consent.id is null or coalesce(v_consent.phone_e164, '') = '' then
    return null;
  end if;

  -- Template precisa estar cadastrado PARA A CLINICA e aprovado (Meta).
  v_key := case p_kind
             when 'confirmacao' then 'appointment_confirmation'
             else 'appointment_reminder'
           end;
  v_language := app_chamador_resolve_language(v_appt.patient_id, v_appt.unit_id, p_clinic);
  v_template := coalesce(
    (select template_name from queue_whatsapp_templates
      where clinic_id = p_clinic and language_code = v_language
        and key = v_key and approved limit 1),
    ''
  );
  if v_template = '' then
    return null;
  end if;

  -- Previa do corpo (apenas log/auditoria; o conteudo real e o template Meta).
  v_localdate := (v_appt.scheduled_start at time zone 'America/Sao_Paulo')::date;
  v_localtime := to_char(v_appt.scheduled_start at time zone 'America/Sao_Paulo', 'HH24:MI');
  v_idem := p_appointment::text || case p_kind
              when 'confirmacao' then ':confirmacao'
              else ':lembrete:' || to_char(v_localdate, 'YYYY-MM-DD')
            end;

  insert into appointment_notifications
    (clinic_id, appointment_id, patient_id, unit_id, kind, status, send_after,
     phone_e164, template_name, language_code, body_preview, idempotency_key)
  values
    (p_clinic, p_appointment, v_appt.patient_id, v_appt.unit_id, p_kind,
     'pendente', now(), v_consent.phone_e164, v_template, v_language,
     case p_kind
       when 'confirmacao'
         then 'Consulta marcada para ' || to_char(v_localdate, 'DD/MM/YYYY') || ' as ' || v_localtime || '.'
       else 'Lembrete de consulta: ' || to_char(v_localdate, 'DD/MM/YYYY') || ' as ' || v_localtime || '.'
     end,
     v_idem)
  on conflict (clinic_id, idempotency_key) do nothing
  returning id into v_id;

  return v_id; -- NULL quando ja existia (idempotencia) ou nada foi criado
end;
$$;

revoke all on function app_agenda_enqueue_notification(uuid,uuid,text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant execute on function app_agenda_enqueue_notification(uuid,uuid,text) to clinicos_app;
  end if;
end $$;

-- 2b) Claim das notificacoes vencidas (FOR UPDATE SKIP LOCKED) ---------------
-- Revalida no proprio claim: consulta ativa/futura, consentimento vigente
-- (opt-out revogado zera o envio) e preferencia do paciente. Enviado pelo
-- after() pos-commit e pelo cron diario; retentativas limitadas a 5.
create or replace function app_appointment_notifications_claim(p_limit integer)
returns table (
  id                uuid,
  clinic_id         uuid,
  appointment_id    uuid,
  patient_id        uuid,
  kind              text,
  phone_e164        text,
  template_name     text,
  language_code     text,
  idempotency_key   text,
  attempts          integer,
  scheduled_start   timestamptz,
  patient_name      text,
  professional_name text,
  unit_name         text
)
language sql
volatile
security definer
set search_path = public, pg_temp
as $$
  with picked as (
    select n.id
      from appointment_notifications n
      join appointments a on a.id = n.appointment_id
     where (n.status = 'pendente' and n.send_after <= now()
            or (n.status = 'enviando' and n.updated_at < now() - interval '10 minutes'))
       and n.attempts < 5
       and a.status in ('agendada', 'confirmada', 'aguardando')
       and a.scheduled_start > now()
       and exists (
         select 1 from queue_notification_consents c
          where c.id = (
                  select c3.id from queue_notification_consents c3
                   where c3.clinic_id = n.clinic_id
                     and c3.patient_id = n.patient_id
                     and c3.channel = 'whatsapp'
                   order by c3.created_at desc limit 1)
            and c.granted and c.revoked_at is null
            and coalesce(c.phone_e164, '') <> ''
       )
       and not exists (
         select 1 from queue_patient_preferences p
          where p.clinic_id = n.clinic_id
            and p.patient_id = n.patient_id
            and not p.whatsapp_notify
       )
     order by n.send_after, n.created_at
     for update of n skip locked
     limit p_limit
  ), claimed as (
    update appointment_notifications n
       set status = 'enviando',
           attempts = n.attempts + 1,
           updated_at = now()
      from picked
     where n.id = picked.id
    returning n.id, n.clinic_id, n.appointment_id, n.patient_id, n.kind,
              n.template_name, n.language_code, n.idempotency_key, n.attempts
  )
  select c.id,
         c.clinic_id,
         c.appointment_id,
         c.patient_id,
         c.kind,
         lc.phone_e164,
         c.template_name,
         c.language_code,
         c.idempotency_key,
         c.attempts,
         a.scheduled_start,
         p.full_name,
         pr.full_name,
         u.name
    from claimed c
    join appointments a on a.id = c.appointment_id
    left join patients p on p.id = c.patient_id
    left join professionals pr on pr.id = a.professional_id
    left join clinic_units u on u.id = a.unit_id
    left join lateral (
      select c2.phone_e164
        from queue_notification_consents c2
       where c2.clinic_id = c.clinic_id
         and c2.patient_id = c.patient_id
         and c2.channel = 'whatsapp'
       order by c2.created_at desc
       limit 1
    ) lc on true
   where lc.phone_e164 is not null and lc.phone_e164 <> ''
   order by c.id
$$;

revoke all on function app_appointment_notifications_claim(integer) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant execute on function app_appointment_notifications_claim(integer) to clinicos_app;
  end if;
end $$;

-- 3) RLS ---------------------------------------------------------------------
alter table appointment_notifications enable row level security;

do $$
declare r record;
begin
  for r in
    select * from (values
      ('appointment_notifications',
       array['clinic_admin','doctor','receptionist'],
       array['clinic_admin'],
       array['clinic_admin'])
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

-- 4) Grants ------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant select, insert, update, delete on table appointment_notifications to clinicos_app;
  end if;
end $$;

-- 5) Auditoria ---------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['appointment_notifications'] loop
    execute format('drop trigger if exists trg_audit_%I on %I', t, t);
    execute format('create trigger trg_audit_%I after insert or update or delete on %I for each row execute function fn_audit_row()', t, t);
  end loop;
end $$;

insert into schema_migrations (version) values ('057_appointment_notifications')
on conflict (version) do nothing;
