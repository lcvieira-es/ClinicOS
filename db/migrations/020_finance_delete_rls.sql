-- =============================================================================
-- ClinicOS · 020 · Alinha RLS de exclusão financeira à RBAC da aplicação
-- =============================================================================
-- A matriz de permissões (012) concede `financeiro:delete` aos papéis
-- clinic_admin e finance, mas a política tenant_delete criada em 007
-- permitia somente clinic_admin. Como o RLS filtra silenciosamente as linhas,
-- o botão "Excluir" aparecia para o papel finance, a action rodava e
-- redirecionava com "Lançamento excluído." sem remover nenhum registro.
drop policy if exists tenant_delete on financial_transactions;
create policy tenant_delete on financial_transactions
  for delete using (app_has_any_role(clinic_id, array['clinic_admin','finance']));

-- Registra a migration no controle de versão (idempotente).
insert into schema_migrations (version) values ('020_finance_delete_rls')
on conflict (version) do nothing;
