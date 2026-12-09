-- =============================================================================
-- ClinicOS - 043 - Financeiro Etapa 6: indices para relatorios (DRE e fluxo de caixa)
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

-- Realizado (caixa): consultas de DRE e fluxo filtram por periodo de pagamento.
create index if not exists financial_transactions_paid_idx
  on financial_transactions (clinic_id, paid_at)
  where status = 'pago';

-- Projecao do fluxo: itens em aberto por vencimento no periodo.
create index if not exists financial_transactions_open_due_idx
  on financial_transactions (clinic_id, status, due_date)
  where status in ('pendente', 'atrasado');

insert into schema_migrations (version) values ('043_finance_stage6_reports')
on conflict (version) do nothing;
