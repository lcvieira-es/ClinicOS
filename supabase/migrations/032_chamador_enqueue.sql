-- =============================================================================
-- ClinicOS · 032 · Enfileiramento atômico de notificação de chamada
-- =============================================================================
-- A transição de chamada/rechamada apenas grava um registro pendente na mesma
-- transação. Nenhuma chamada HTTP acontece nesse caminho: falhas do provedor
-- nunca interrompem a chamada presencial no painel.
-- =============================================================================

create or replace function app_chamador_enqueue_notification(
  p_clinic uuid,
  p_ticket uuid,
  p_call uuid,
  p_recall boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ticket       queue_tickets%rowtype;
  v_settings     queue_notification_settings%rowtype;
  v_consent      queue_notification_consents%rowtype;
  v_pref         queue_patient_preferences%rowtype;
  v_language     text;
  v_template     text;
  v_body         text;
  v_idem         text;
  v_log_id       uuid;
begin
  if not app_is_member_of_clinic(p_clinic) then
    return null;
  end if;

  select * into v_ticket from queue_tickets
   where id = p_ticket and clinic_id = p_clinic and deleted_at is null;
  if not found then
    return null;
  end if;

  -- A configuração por unidade tem precedência quando habilitada.
  select * into v_settings from queue_notification_settings
   where clinic_id = p_clinic and unit_id = v_ticket.unit_id and enabled
   limit 1;
  if not found then
    select * into v_settings from queue_notification_settings
     where clinic_id = p_clinic and unit_id is null and enabled
     limit 1;
  end if;
  if v_settings.id is null or not v_settings.enabled then
    return null;
  end if;
  if p_recall and not v_settings.send_on_recall then
    return null;
  end if;
  if not p_recall and not v_settings.send_on_first_call then
    return null;
  end if;

  select * into v_pref from queue_patient_preferences
   where clinic_id = p_clinic and patient_id = v_ticket.patient_id;
  if v_pref.id is not null and not v_pref.whatsapp_notify then
    return null;
  end if;

  select * into v_consent from queue_notification_consents
   where clinic_id = p_clinic and patient_id = v_ticket.patient_id
     and channel = 'whatsapp' and granted and revoked_at is null
   order by created_at desc limit 1;
  if v_consent.id is null or coalesce(v_consent.phone_e164,'') = '' then
    return null;
  end if;

  v_language := app_chamador_resolve_language(v_ticket.patient_id, v_ticket.unit_id, p_clinic);
  v_template := coalesce(
    (select template_name from queue_whatsapp_templates
      where clinic_id = p_clinic and language_code = v_language and key = 'called' and approved limit 1),
    ''
  );
  v_body := app_chamador_translate(p_clinic, v_language, 'whatsapp.called');
  v_body := replace(
    replace(
      replace(v_body, '{patient}', case
        when coalesce(v_pref.display_visual, true)
          then coalesce((select full_name from patients where id = v_ticket.patient_id), 'paciente')
        else 'paciente'
      end),
      '{ticket}', v_ticket.ticket),
    '{room}', coalesce(v_ticket.room, 'consultório'));

  v_idem := coalesce(p_call::text, p_ticket::text) || ':whatsapp';

  insert into queue_notification_logs
    (clinic_id, patient_id, ticket_id, call_id, channel, idempotency_key,
     language_code, phone_e164, body, template_key, status)
  values
    (p_clinic, v_ticket.patient_id, v_ticket.id, p_call, 'whatsapp', v_idem,
     v_language, v_consent.phone_e164, v_body, v_template, 'pending')
  on conflict (clinic_id, idempotency_key) do nothing
  returning id into v_log_id;

  return v_log_id;
end;
$$;

revoke all on function app_chamador_enqueue_notification(uuid,uuid,uuid,boolean) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant execute on function app_chamador_enqueue_notification(uuid,uuid,uuid,boolean) to clinicos_app;
  end if;
end $$;

insert into schema_migrations (version) values ('032_chamador_enqueue')
on conflict (version) do nothing;
