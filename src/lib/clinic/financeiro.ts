import 'server-only';

import { withTenant } from '@/lib/db';
import { ActionError, isUuid } from '@/lib/clinic/validation';

export type FinanceOriginType =
  | 'manual'
  | 'consulta'
  | 'procedimento'
  | 'convenio'
  | 'estoque'
  | 'contrato'
  | 'integracao_externa';

export type FinanceStatus = 'pendente' | 'pago' | 'atrasado' | 'cancelado';
export type FinanceType = 'receita' | 'despesa';

export interface TransactionItem {
  id: string;
  type: FinanceType;
  description: string;
  amount: string;
  due_date: string;
  competence_date: string | null;
  paid_at: string | null;
  status: FinanceStatus;
  payment_method: string | null;
  category_id: string | null;
  category_name: string | null;
  patient_id: string | null;
  patient_name: string | null;
  professional_id: string | null;
  professional_name: string | null;
  unit_id: string | null;
  unit_name: string | null;
  origin_type: FinanceOriginType | string;
  origin_id: string | null;
  notes: string | null;
  created_by: string | null;
  created_by_name: string | null;
  updated_by: string | null;
  updated_by_name: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancelled_by_name: string | null;
  cancel_reason: string | null;
  cancel_type: 'cancelamento' | 'estorno' | 'nota_credito' | null;
  reversal_of_id: string | null;
  reversed_by_id: string | null;
  idempotency_key: string | null;
  paid_amount: string;
  discount_amount: string;
  interest_amount: string;
  penalty_amount: string;
  parent_transaction_id: string | null;
  installment_number: number | null;
  installment_total: number | null;
  supplier_name: string | null;
  document_number: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinancialSummary {
  revenueMonth: number;
  expenseMonth: number;
  receivableOpen: number;
  payableOpen: number;
  overdueReceivable: number;
  overduePayable: number;
  balanceMonth: number;
}

export interface TransactionFilters {
  type?: string;
  status?: string;
  from?: string;
  to?: string;
  unitId?: string;
  categoryId?: string;
  patientId?: string;
  professionalId?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface TransactionListResult {
  items: TransactionItem[];
  page: number;
  pageSize: number;
  total: number;
}

const TX_SELECT = `
  select ft.id,
         ft.type::text as type,
         ft.description,
         ft.amount::text as amount,
         ft.due_date::text as due_date,
         ft.competence_date::text as competence_date,
         ft.paid_at::text as paid_at,
         ft.status::text as status,
         ft.payment_method::text as payment_method,
         ft.category_id::text as category_id,
         fc.name as category_name,
         ft.patient_id::text as patient_id,
         p.full_name as patient_name,
         ft.professional_id::text as professional_id,
         pr.full_name as professional_name,
         ft.unit_id::text as unit_id,
         u.name as unit_name,
         coalesce(ft.origin_type, 'manual') as origin_type,
         ft.origin_id::text as origin_id,
         ft.notes,
         ft.created_by::text as created_by,
         cb.full_name as created_by_name,
         ft.updated_by::text as updated_by,
         ub.full_name as updated_by_name,
         ft.cancelled_at::text as cancelled_at,
         ft.cancelled_by::text as cancelled_by,
         can.full_name as cancelled_by_name,
         ft.cancel_reason,
         ft.cancel_type,
         ft.reversal_of_id::text as reversal_of_id,
         ft.reversed_by_id::text as reversed_by_id,
         ft.idempotency_key,
         coalesce(ft.paid_amount,0)::text as paid_amount,
         coalesce(ft.discount_amount,0)::text as discount_amount,
         coalesce(ft.interest_amount,0)::text as interest_amount,
         coalesce(ft.penalty_amount,0)::text as penalty_amount,
         ft.parent_transaction_id::text as parent_transaction_id,
         ft.installment_number,
         ft.installment_total,
         ft.supplier_name,
         ft.document_number,
         ft.created_at::text as created_at,
         ft.updated_at::text as updated_at
    from financial_transactions ft
    left join financial_categories fc on fc.id = ft.category_id
    left join patients p on p.id = ft.patient_id
    left join professionals pr on pr.id = ft.professional_id
    left join clinic_units u on u.id = ft.unit_id and u.clinic_id = ft.clinic_id
    left join users cb on cb.id = ft.created_by
    left join users ub on ub.id = ft.updated_by
    left join users can on can.id = ft.cancelled_by
`;

function normalizeDate(value?: string): string | null {
  const v = (value ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

function normalizeUuid(value?: string): string | null {
  const v = (value ?? '').trim();
  return isUuid(v) ? v : null;
}

function pushParam(params: unknown[], value: unknown): string {
  params.push(value);
  return `$${params.length}`;
}

export function normalizeMoneyInput(value: string): number {
  const normalized = value.replace(/\./g, '').replace(',', '.').trim();
  const number = Number(normalized);
  if (!Number.isFinite(number) || number <= 0) {
    throw new ActionError('Valor inválido.');
  }
  return Math.round(number * 100) / 100;
}

export function parseIsoDateStrict(value: string, field: string): string {
  const v = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ActionError(`${field} inválida.`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
    throw new ActionError(`${field} inválida.`);
  }
  return v;
}

export function normalizeOriginType(value?: string | null): FinanceOriginType {
  const v = (value ?? 'manual').trim() as FinanceOriginType;
  const allowed: FinanceOriginType[] = ['manual', 'consulta', 'procedimento', 'convenio', 'estoque', 'contrato', 'integracao_externa'];
  return allowed.includes(v) ? v : 'manual';
}

export async function assertClinicReference(
  tx: { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> },
  clinicId: string,
  table: 'patients' | 'professionals' | 'clinic_units' | 'financial_categories' | 'appointments' | 'insurance_contracts' | 'insurance_plans',
  id: string | null | undefined,
  label: string,
): Promise<string | null> {
  const value = (id ?? '').trim();
  if (!value) return null;
  if (!isUuid(value)) throw new ActionError(`${label} inválido.`);
  if (table === 'financial_categories') {
    const rows = await tx.query<{ id: string }>(
      `select id from financial_categories where id = $1 and (clinic_id is null or clinic_id = $2) limit 1`,
      [value, clinicId],
    );
    if (!rows[0]) throw new ActionError(`${label} não pertence a esta clínica.`);
    return value;
  }
  const rows = await tx.query<{ id: string }>(
    `select id from ${table} where id = $1 and clinic_id = $2 limit 1`,
    [value, clinicId],
  );
  if (!rows[0]) throw new ActionError(`${label} não pertence a esta clínica.`);
  return value;
}

export async function getTransactionById(
  userId: string,
  clinicId: string,
  transactionId: string,
): Promise<TransactionItem | null> {
  if (!isUuid(transactionId)) return null;
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<TransactionItem>(
      `${TX_SELECT} where ft.id = $1 and ft.clinic_id = $2 limit 1`,
      [transactionId, clinicId],
    );
    return rows[0] ?? null;
  });
}

export interface TransactionWhere {
  where: string;
  params: unknown[];
}

/**
 * Monta o WHERE de lançamentos a partir dos filtros da tela (tipos, datas,
 * unidade, categoria, paciente, profissional e busca). Compartilhado entre a
 * listagem paginada e a exportação CSV.
 */
export function buildTransactionWhere(clinicId: string, filters?: TransactionFilters): TransactionWhere {
  const params: unknown[] = [clinicId];
  const conditions: string[] = ['ft.clinic_id = $1'];

  const type = (filters?.type ?? '').trim();
  if (type === 'receita' || type === 'despesa') {
    conditions.push(`ft.type = ${pushParam(params, type)}::transaction_type`);
  }

  const status = (filters?.status ?? '').trim();
  if (['pendente', 'pago', 'atrasado', 'cancelado'].includes(status)) {
    conditions.push(`ft.status = ${pushParam(params, status)}::transaction_status`);
  }

  const from = normalizeDate(filters?.from);
  if (from) conditions.push(`ft.due_date >= ${pushParam(params, from)}::date`);

  const to = normalizeDate(filters?.to);
  if (to) conditions.push(`ft.due_date <= ${pushParam(params, to)}::date`);

  const unitId = normalizeUuid(filters?.unitId);
  if (unitId) conditions.push(`ft.unit_id = ${pushParam(params, unitId)}::uuid`);

  const categoryId = normalizeUuid(filters?.categoryId);
  if (categoryId) conditions.push(`ft.category_id = ${pushParam(params, categoryId)}::uuid`);

  const patientId = normalizeUuid(filters?.patientId);
  if (patientId) conditions.push(`ft.patient_id = ${pushParam(params, patientId)}::uuid`);

  const professionalId = normalizeUuid(filters?.professionalId);
  if (professionalId) conditions.push(`ft.professional_id = ${pushParam(params, professionalId)}::uuid`);

  const q = (filters?.q ?? '').trim();
  if (q) {
    conditions.push(`(ft.description ilike ${pushParam(params, `%${q}%`)} or coalesce(ft.notes,'') ilike ${pushParam(params, `%${q}%`)})`);
  }

  return { where: `where ${conditions.join(' and ')}`, params };
}

export async function listTransactionsPage(
  userId: string,
  clinicId: string,
  filters?: TransactionFilters,
): Promise<TransactionListResult> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const { where, params } = buildTransactionWhere(clinicId, filters);
    const pageSize = Math.min(100, Math.max(10, Math.floor(filters?.pageSize ?? 20)));
    const page = Math.max(1, Math.floor(filters?.page ?? 1));
    const offset = (page - 1) * pageSize;

    const countRows = await tx.query<{ total: number | string }>(
      `select count(*)::int as total from financial_transactions ft ${where}`,
      params,
    );
    const total = Number(countRows[0]?.total ?? 0);

    const items = await tx.query<TransactionItem>(
      `${TX_SELECT} ${where}
        order by ft.due_date desc, ft.created_at desc
        limit ${pushParam(params, pageSize)}
       offset ${pushParam(params, offset)}`,
      params,
    );

    return { items, page, pageSize, total };
  });
}

export async function listTransactions(
  userId: string,
  clinicId: string,
  filters?: TransactionFilters,
): Promise<TransactionItem[]> {
  const result = await listTransactionsPage(userId, clinicId, { ...filters, page: 1, pageSize: filters?.pageSize ?? 200 });
  return result.items;
}

export async function listFinancialCategories(
  userId: string,
  clinicId: string,
  type?: string,
): Promise<Array<{ id: string; name: string; type: string }>> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const params: unknown[] = [clinicId];
    const conditions = ['(clinic_id is null or clinic_id = $1)'];
    if (type === 'receita' || type === 'despesa') {
      params.push(type);
      conditions.push(`type = $${params.length}::transaction_type`);
    }
    return tx.query<{ id: string; name: string; type: string }>(
      `select id, name, type::text as type
         from financial_categories
        where ${conditions.join(' and ')}
        order by name`,
      params,
    );
  });
}

export async function getFinancialSummary(
  userId: string,
  clinicId: string,
  filters?: { from?: string; to?: string; unitId?: string },
): Promise<FinancialSummary> {
  return withTenant({ userId, clinicId }, async (tx) => {
    return getFinancialSummaryTx(tx, clinicId, filters);
  });
}

export async function getFinancialSummaryTx(
  tx: { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> },
  clinicId: string,
  filters?: { from?: string; to?: string; unitId?: string },
): Promise<FinancialSummary> {
  const p: unknown[] = [clinicId];
  const base = [`clinic_id = $1`, `status <> 'cancelado'`];
  const uid = normalizeUuid(filters?.unitId);
  if (uid) base.push(`unit_id = ${pushParam(p, uid)}::uuid`);
  const f = normalizeDate(filters?.from);
  const t = normalizeDate(filters?.to);

  // Realizado: lançamentos pagos, por paid_at (período filtrado ou mês atual).
  const paidConds = [...base, `status = 'pago'`];
  if (f) paidConds.push(`paid_at >= ${pushParam(p, f)}::date`);
  else paidConds.push(`paid_at >= date_trunc('month', current_date)::date`);
  if (t) paidConds.push(`paid_at <= ${pushParam(p, t)}::date`);

  // Em aberto: pendente/atrasado (não cancelado), por vencimento no período quando filtrado.
  const openConds = [...base, `status in ('pendente','atrasado')`];
  if (f) openConds.push(`due_date >= ${pushParam(p, f)}::date`);
  if (t) openConds.push(`due_date <= ${pushParam(p, t)}::date`);

  // Vencido: em aberto com vencimento antes de hoje (global, não depende do filtro de período).
  const overdueConds = [...base, `status in ('pendente','atrasado')`, `due_date < current_date`];

  const r = await tx.query<{
    revenue_month: string;
    expense_month: string;
    receivable_open: string;
    payable_open: string;
    overdue_receivable: string;
    overdue_payable: string;
  }>(
    `select
       coalesce(sum(coalesce(paid_amount, amount)) filter (where ${paidConds.join(' and ')} and type='receita'), 0)::text as revenue_month,
       coalesce(sum(coalesce(paid_amount, amount)) filter (where ${paidConds.join(' and ')} and type='despesa'), 0)::text as expense_month,
       coalesce(sum(greatest(amount - coalesce(discount_amount,0) + coalesce(interest_amount,0) + coalesce(penalty_amount,0) - coalesce(paid_amount,0), 0)) filter (where ${openConds.join(' and ')} and type='receita'), 0)::text as receivable_open,
       coalesce(sum(greatest(amount - coalesce(discount_amount,0) + coalesce(interest_amount,0) + coalesce(penalty_amount,0) - coalesce(paid_amount,0), 0)) filter (where ${openConds.join(' and ')} and type='despesa'), 0)::text as payable_open,
       coalesce(sum(greatest(amount - coalesce(discount_amount,0) + coalesce(interest_amount,0) + coalesce(penalty_amount,0) - coalesce(paid_amount,0), 0)) filter (where ${overdueConds.join(' and ')} and type='receita'), 0)::text as overdue_receivable,
       coalesce(sum(greatest(amount - coalesce(discount_amount,0) + coalesce(interest_amount,0) + coalesce(penalty_amount,0) - coalesce(paid_amount,0), 0)) filter (where ${overdueConds.join(' and ')} and type='despesa'), 0)::text as overdue_payable
     from financial_transactions
     where clinic_id = $1`,
    p,
  );
  const row = r[0];
  const revenueMonth = Number(row?.revenue_month ?? 0);
  const expenseMonth = Number(row?.expense_month ?? 0);
  return {
    revenueMonth,
    expenseMonth,
    receivableOpen: Number(row?.receivable_open ?? 0),
    payableOpen: Number(row?.payable_open ?? 0),
    overdueReceivable: Number(row?.overdue_receivable ?? 0),
    overduePayable: Number(row?.overdue_payable ?? 0),
    balanceMonth: revenueMonth - expenseMonth,
  };
}

export function canEditTransaction(txRow: Pick<TransactionItem, 'status'>): boolean {
  return txRow.status === 'pendente' || txRow.status === 'atrasado';
}

export function canSettleTransaction(txRow: Pick<TransactionItem, 'status'>): boolean {
  return txRow.status === 'pendente' || txRow.status === 'atrasado';
}

export function canCancelTransaction(txRow: Pick<TransactionItem, 'status' | 'cancelled_at'>): boolean {
  return (txRow.status === 'pendente' || txRow.status === 'atrasado') && !txRow.cancelled_at;
}

export function canReverseTransaction(txRow: Pick<TransactionItem, 'status' | 'reversed_by_id' | 'cancel_type'>): boolean {
  return txRow.status === 'pago' && !txRow.reversed_by_id;
}
