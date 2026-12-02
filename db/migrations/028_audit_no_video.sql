-- =============================================================================
-- ClinicOS · 028 · Auditoria sem conteúdo binário de vídeo
-- =============================================================================
-- A trigger de auditoria serializava a linha inteira de `queue_panels`,
-- incluindo `video_content` (bytea). Cada atualização de painel (token,
-- ativação, upload) copiava o vídeo completo para `audit_logs`, inflando o
-- banco local em dezenas de GB e esgotando o disco. O conteúdo binário passa
-- a ser substituído por um marcador; o restante dos dados continua auditado.
-- =============================================================================

create or replace function app_audit_row_data(p_row jsonb)
returns jsonb
language sql
immutable
as $$
  select case
    when p_row ? 'video_content'
      then (p_row - 'video_content')
           || jsonb_build_object('video_content', '[conteúdo de vídeo omitido na auditoria]')
    else p_row
  end
$$;

create or replace function fn_audit_row()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_clinic      uuid;
  v_before      jsonb;
  v_after       jsonb;
  v_entity_id   text;
  v_prev        text;
  v_hash        text;
  v_payload     text;
  v_actor       uuid := app_current_user_id();
  v_role        app_role;
  v_action      audit_action := lower(tg_op)::audit_action;
  v_created_at  timestamptz := clock_timestamp();
begin
  if tg_op = 'DELETE' then
    v_before := app_audit_row_data(to_jsonb(old));
    v_entity_id := coalesce(to_jsonb(old)->>'id', to_jsonb(old)->>'key');
    v_clinic := nullif(to_jsonb(old)->>'clinic_id', '')::uuid;
  elsif tg_op = 'UPDATE' then
    v_before := app_audit_row_data(to_jsonb(old));
    v_after := app_audit_row_data(to_jsonb(new));
    v_entity_id := coalesce(to_jsonb(new)->>'id', to_jsonb(new)->>'key');
    v_clinic := coalesce(
      nullif(to_jsonb(new)->>'clinic_id', '')::uuid,
      nullif(to_jsonb(old)->>'clinic_id', '')::uuid
    );
  else
    v_after := app_audit_row_data(to_jsonb(new));
    v_entity_id := coalesce(to_jsonb(new)->>'id', to_jsonb(new)->>'key');
    v_clinic := nullif(to_jsonb(new)->>'clinic_id', '')::uuid;
  end if;

  select m.role into v_role
  from clinic_memberships m
  where m.clinic_id = v_clinic
    and m.user_id = v_actor
    and m.status = 'ativo';

  if v_role is null and app_is_platform_admin() then
    v_role := 'platform_admin';
  end if;

  perform pg_advisory_xact_lock(
    hashtext(coalesce(v_clinic::text, 'platform'))::bigint
  );

  select al.hash into v_prev
  from audit_logs al
  where al.clinic_id is not distinct from v_clinic
  order by al.created_at desc, al.id desc
  limit 1;

  v_payload :=
    coalesce(v_prev, '') || '|' ||
    tg_table_name || '|' ||
    v_action::text || '|' ||
    coalesce(v_clinic::text, '') || '|' ||
    coalesce(v_actor::text, '') || '|' ||
    coalesce(v_entity_id, '') || '|' ||
    coalesce(v_before::text, '') || '|' ||
    coalesce(v_after::text, '') || '|' ||
    ((extract(epoch from v_created_at) * 1000000)::bigint)::text;

  v_hash := encode(sha256(convert_to(v_payload, 'UTF8')), 'hex');

  insert into audit_logs (
    clinic_id, actor_user_id, actor_role, action, entity, entity_id,
    before_data, after_data, prev_hash, hash, created_at
  ) values (
    v_clinic, v_actor, v_role, v_action, tg_table_name, v_entity_id,
    v_before, v_after, v_prev, v_hash, v_created_at
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

insert into schema_migrations (version) values ('028_audit_no_video')
on conflict (version) do nothing;
