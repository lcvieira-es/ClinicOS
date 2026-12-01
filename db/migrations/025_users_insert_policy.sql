-- =============================================================================
-- ClinicOS · 025 · Criação de usuários de acesso pelo administrador da clínica
-- =============================================================================
-- O cadastro de profissional cria, quando e-mail e senha de acesso são
-- informados, um registro em `users` antes de vincular o membership. A tabela
-- `users` não possuía policy de INSERT para o papel da clínica e, além disso,
-- o `INSERT ... RETURNING` exige uma policy de SELECT para a linha retornada
-- (o usuário recém-criado ainda não tem membership, então `users_select_admin`
-- não o enxerga). O resultado era "new row violates row-level security policy
-- for table users", exibido como "Seu perfil não tem permissão para esta
-- operação.".
--
-- A correção usa uma função SECURITY DEFINER que valida explicitamente que o
-- chamador é `clinic_admin` ativo da clínica atual (app.clinic_id, definido
-- pelo backend a partir da sessão autenticada) e cria o usuário com os
-- privilégios de owner, devolvendo o id sem exigir SELECT em `users`.
-- Isso preserva o isolamento multi-tenant e não amplia a leitura da tabela.

-- Defesa em profundidade: admite INSERT direto pelo admin da clínica ativa.
drop policy if exists users_insert_admin on users;
create policy users_insert_admin on users
  for insert with check (
    app_has_any_role(app_current_clinic_id(), array['clinic_admin'])
  );

-- Criação atômica do usuário com retorno de id (SECURITY DEFINER).
create or replace function app_create_clinic_user(
  p_email         text,
  p_password_hash text,
  p_full_name     text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if not app_has_any_role(app_current_clinic_id(), array['clinic_admin']) then
    raise exception 'perfil sem permissão para criar usuário de acesso';
  end if;

  insert into users (email, password_hash, full_name, status, email_verified_at)
  values (lower(p_email), p_password_hash, p_full_name, 'ativo', now())
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function app_create_clinic_user(text, text, text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'clinicos_app') then
    grant execute on function app_create_clinic_user(text, text, text) to clinicos_app;
  end if;
end $$;

insert into schema_migrations (version) values ('025_users_insert_policy')
on conflict (version) do nothing;
