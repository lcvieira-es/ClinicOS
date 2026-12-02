-- =============================================================================
-- ClinicOS · 029 · Histórico do painel sem duplicar a senha atual
-- =============================================================================
-- O snapshot montava "history" com as últimas chamadas incluindo a senha que
-- estava em SENHA ATUAL. Rechamadas do mesmo ticket ainda gerava entradas
-- repetidas. Agora o histórico:
--   · exclui todas as chamadas do ticket atualmente em SENHA ATUAL;
--   · mantém apenas a chamada mais recente de cada ticket (sem repetição);
--   · devolve até 4 chamadas anteriores.
-- `callKey` identifica a chamada mais recente do painel, para que uma
-- rechamada da mesma senha volte a disparar destaque e voz no navegador.
-- =============================================================================

create or replace function app_chamador_public_snapshot(p_token_hash text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  v_panel queue_panels%rowtype;
  v_ticket record;
  v_history jsonb;
  v_call_key text;
begin
  select p.* into v_panel
    from queue_panel_tokens t
    join queue_panels p on p.id = t.panel_id and p.clinic_id = t.clinic_id
   where t.token_hash = p_token_hash
     and t.revoked_at is null
     and t.expires_at > now()
     and p.active
     and p.deleted_at is null;
  if not found then return null; end if;

  update queue_panel_tokens set last_used_at = now() where token_hash = p_token_hash;
  update queue_panels set last_seen_at = now() where id = v_panel.id;

  select t.*, p.full_name as patient_name into v_ticket
    from queue_tickets t
    join patients p on p.id = t.patient_id
   where t.clinic_id = v_panel.clinic_id
     and (v_panel.unit_id is null or t.unit_id = v_panel.unit_id)
     and (v_panel.specialty is null or t.specialty = v_panel.specialty)
     and t.status = 'called'
     and t.deleted_at is null
   order by t.called_at desc nulls last
   limit 1;

  select coalesce(jsonb_agg(jsonb_build_object(
    'ticket', c.ticket_text, 'patient', c.patient_name,
    'room', c.room, 'at', to_char(c.called_at at time zone 'America/Sao_Paulo', 'HH24:MI')
  ) order by c.called_at desc), '[]'::jsonb)
    into v_history
    from (
      select x.*
        from (
          select distinct on (y.ticket_id) y.*
            from queue_calls y
           where y.clinic_id = v_panel.clinic_id
             and (v_panel.unit_id is null or y.unit_id = v_panel.unit_id)
             and (v_panel.specialty is null or y.specialty = v_panel.specialty)
             and (v_ticket.id is null or y.ticket_id <> v_ticket.id)
           order by y.ticket_id, y.called_at desc
        ) x
       order by x.called_at desc
       limit 4
    ) c;

  select c.id::text into v_call_key
    from queue_calls c
   where c.clinic_id = v_panel.clinic_id
     and (v_panel.unit_id is null or c.unit_id = v_panel.unit_id)
     and (v_panel.specialty is null or c.specialty = v_panel.specialty)
   order by c.called_at desc
   limit 1;

  return jsonb_build_object(
    'clinic', (select display_name from clinics where id = v_panel.clinic_id),
    'panel', v_panel.name,
    'panelId', v_panel.id::text,
    'format', v_panel.display_format,
    'soundEnabled', v_panel.sound_enabled,
    'volume', v_panel.volume,
    'voiceName', v_panel.voice_name,
    'rate', v_panel.speech_rate,
    'alertDelayMs', v_panel.alert_delay_ms,
    'repeatCount', v_panel.repeat_count,
    'ticket', case when v_ticket.id is null then null else v_ticket.ticket end,
    'patient', case when v_ticket.id is null then null else v_ticket.patient_name end,
    'room', case when v_ticket.id is null then null else v_ticket.room end,
    'specialty', case when v_ticket.id is null then null else v_ticket.specialty end,
    'history', v_history,
    'callKey', coalesce(v_call_key, ''),
    'videoSource', v_panel.video_source,
    'videoUrl', v_panel.video_url,
    'videoFileName', v_panel.video_file_name,
    'videoHasContent', v_panel.video_content is not null,
    'spotlightSeconds', v_panel.spotlight_seconds,
    'serverTime', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI:SS')
  );
end;
$$;

insert into schema_migrations (version) values ('029_chamador_history')
on conflict (version) do nothing;
