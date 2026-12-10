import 'server-only';
import { withTenant } from '@/lib/db';

interface QueryTx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

const number = (v: unknown) => Number(v ?? 0) || 0;
const fix = (n: number) => Math.round(n * 100) / 100;

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function maxIso(...values: Array<string | null>): string {
  let out = '';
  for (const v of values) if (v && v > out) out = v;
  return out;
}

// ---------------------------------------------------------------------------
// Margem por profissional (mesmas bases da DRE: caixa / competência)
// ---------------------------------------------------------------------------

export type MarginBasis = 'caixa' | 'competencia';

export interface ProfessionalMarginRow {
  professional_id: string | null;
  professional_name: string;
  count: number;
  revenue: number;
  expense: number;
  result: number;
  margin: number;
}

export interface ProfessionalMarginReport {
  from: string;
  to: string;
  basis: MarginBasis;
  rows: ProfessionalMarginRow[];
  totals: { count: number; revenue: number; expense: number; result: number; margin: number };
  unattributed: { revenue: number; expense: number };
}

const NET_EXPR = `case when $4 = 'caixa'
                       then coalesce(ft.paid_amount, ft.amount)
                       else ft.amount - coalesce(ft.discount_amount, 0)
                            + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
                  end`;

/**
 * Margem por profissional no período: receita − despesa vinculadas ao
 * profissional, com as mesmas regras da DRE (exclui estornos/compensatórios e
 * cancelados conforme a base). Lançamentos sem profissional aparecem como
 * "Sem profissional" e são separados em `unattributed`.
 */
export async function getProfessionalMarginReport(
  userId: string,
  clinicId: string,
  opts: { from: string; to: string; basis: MarginBasis },
): Promise<ProfessionalMarginReport> {
  const { from, to, basis } = opts;
  return withTenant({ userId, clinicId }, async (tx) => {
    const params: unknown[] = [clinicId, from, to, basis];
    const conds =
      basis === 'caixa'
        ? [`ft.status = 'pago'`, `ft.paid_at between $2::date and $3::date`]
        : [`ft.status <> 'cancelado'`, `ft.competence_date between $2::date and $3::date`];
    conds.push(`ft.reversal_of_id is null`);

    const rows = await tx.query<{
      professional_id: string | null;
      professional_name: string;
      count: number;
      revenue: string;
      expense: string;
    }>(
      `select ft.professional_id::text as professional_id,
              coalesce(pr.full_name, 'Sem profissional') as professional_name,
              count(*)::int as count,
              coalesce(sum(case when ft.type = 'receita' then ${NET_EXPR} else 0 end), 0)::text as revenue,
              coalesce(sum(case when ft.type = 'despesa' then ${NET_EXPR} else 0 end), 0)::text as expense
         from financial_transactions ft
         left join professionals pr on pr.id = ft.professional_id
        where ft.clinic_id = $1
          and ${conds.join(' and ')}
        group by 1, 2`,
      params,
    );

    const mapped: ProfessionalMarginRow[] = rows.map((r) => {
      const revenue = fix(number(r.revenue));
      const expense = fix(number(r.expense));
      const result = fix(revenue - expense);
      return {
        professional_id: r.professional_id,
        professional_name: r.professional_name,
        count: number(r.count),
        revenue,
        expense,
        result,
        margin: revenue > 0 ? fix((result / revenue) * 100) : 0,
      };
    });
    mapped.sort((a, b) => b.revenue - a.revenue || b.expense - a.expense);

    const totals = mapped.reduce(
      (acc, r) => ({
        count: acc.count + r.count,
        revenue: fix(acc.revenue + r.revenue),
        expense: fix(acc.expense + r.expense),
        result: fix(acc.result + r.result),
        margin: 0,
      }),
      { count: 0, revenue: 0, expense: 0, result: 0, margin: 0 },
    );
    totals.margin = totals.revenue > 0 ? fix((totals.result / totals.revenue) * 100) : 0;

    const unattributedRow = mapped.find((r) => !r.professional_id);
    const unattributed = unattributedRow
      ? { revenue: unattributedRow.revenue, expense: unattributedRow.expense }
      : { revenue: 0, expense: 0 };

    return { from, to, basis, rows: mapped, totals, unattributed };
  });
}

// ---------------------------------------------------------------------------
// Despesas fixas recorrentes: listagem e próxima ocorrência
// ---------------------------------------------------------------------------

export interface RecurringRuleItem {
  id: string;
  type: string;
  description: string;
  amount: string;
  day_of_month: number;
  payment_method: string | null;
  supplier_name: string | null;
  professional_id: string | null;
  professional_name: string | null;
  category_id: string | null;
  category_name: string | null;
  unit_id: string | null;
  unit_name: string | null;
  start_date: string;
  end_date: string | null;
  active: boolean;
  last_generated_date: string | null;
  notes: string | null;
  created_at: string;
  next_occurrence: string | null;
}

interface RuleRow {
  id: string;
  type: string;
  description: string;
  amount: string;
  day_of_month: number;
  payment_method: string | null;
  supplier_name: string | null;
  professional_id: string | null;
  professional_name: string | null;
  category_id: string | null;
  category_name: string | null;
  unit_id: string | null;
  unit_name: string | null;
  start_date: string;
  end_date: string | null;
  active: boolean;
  last_generated_date: string | null;
  notes: string | null;
  created_at: string;
}

/** Próxima data de ocorrência ainda não gerada (clamped para o fim do mês). */
function nextOccurrence(rule: Pick<RuleRow, 'active' | 'start_date' | 'end_date' | 'day_of_month' | 'last_generated_date'>): string | null {
  if (!rule.active) return null;
  const today = todayIso();
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));
  for (let i = 0; i < 25; i += 1) {
    const day = Math.min(rule.day_of_month, daysInMonth(year, month));
    const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const afterStart = iso >= rule.start_date;
    const beforeEnd = !rule.end_date || iso <= rule.end_date;
    const notGenerated = !rule.last_generated_date || iso > rule.last_generated_date;
    if (afterStart && beforeEnd && notGenerated) return iso;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return null;
}

export async function listRecurringRules(userId: string, clinicId: string): Promise<RecurringRuleItem[]> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<RuleRow>(
      `select r.id,
              r.type::text as type,
              r.description,
              r.amount::text as amount,
              r.day_of_month,
              r.payment_method::text as payment_method,
              r.supplier_name,
              r.professional_id::text as professional_id,
              pr.full_name as professional_name,
              r.category_id::text as category_id,
              fc.name as category_name,
              r.unit_id::text as unit_id,
              u.name as unit_name,
              r.start_date::text as start_date,
              r.end_date::text as end_date,
              r.active,
              r.last_generated_date::text as last_generated_date,
              r.notes,
              r.created_at::text as created_at
         from financial_recurring_rules r
         left join professionals pr on pr.id = r.professional_id
         left join financial_categories fc on fc.id = r.category_id
         left join clinic_units u on u.id = r.unit_id and u.clinic_id = r.clinic_id
        where r.clinic_id = $1
          and r.deleted_at is null
        order by r.active desc, r.day_of_month, r.description`,
      [clinicId],
    );
    return rows.map((r) => ({ ...r, next_occurrence: nextOccurrence(r) }));
  });
}

// ---------------------------------------------------------------------------
// Geração de ocorrências (idempotente) — usada por action e pelo cron
// ---------------------------------------------------------------------------

export interface RecurringGenerateResult {
  rules: number;
  created: number;
  skipped: number;
}

/**
 * Gera lançamentos para as ocorrências vencidas/até `asOf` de cada regra
 * ativa da clínica. Idempotente por `recurring:<ruleId>:<date>`; retroage no
 * máximo 24 meses para evitar backfills descontrolados.
 */
export async function generateRecurringOccurrencesTx(
  tx: QueryTx,
  clinicId: string,
  opts: { asOf: string; createdBy: string | null },
): Promise<RecurringGenerateResult> {
  const { asOf, createdBy } = opts;
  const floorDate = new Date(`${asOf}T00:00:00Z`);
  floorDate.setUTCMonth(floorDate.getUTCMonth() - 23);
  const windowFloor = `${floorDate.toISOString().slice(0, 7)}-01`;

  const rules = await tx.query<RuleRow>(
    `select r.id,
            r.type::text as type,
            r.description,
            r.amount::text as amount,
            r.day_of_month,
            r.payment_method::text as payment_method,
            r.supplier_name,
            r.professional_id::text as professional_id,
            r.category_id::text as category_id,
            r.unit_id::text as unit_id,
            r.start_date::text as start_date,
            r.end_date::text as end_date,
            r.last_generated_date::text as last_generated_date,
            r.notes
       from financial_recurring_rules r
      where r.clinic_id = $1
        and r.active
        and r.deleted_at is null
        and r.start_date <= $2::date
      order by r.day_of_month, r.id`,
    [clinicId, asOf],
  );

  let created = 0;
  let skipped = 0;

  for (const rule of rules) {
    const lower = maxIso(rule.start_date, rule.last_generated_date ? addDaysIso(rule.last_generated_date, 1) : null, windowFloor);
    if (!lower || lower > asOf) continue;

    let year = Number(lower.slice(0, 4));
    let month = Number(lower.slice(5, 7));
    const endYear = Number(asOf.slice(0, 4));
    const endMonth = Number(asOf.slice(5, 7));
    let maxDate: string | null = null;

    while (year < endYear || (year === endYear && month <= endMonth)) {
      const day = Math.min(rule.day_of_month, daysInMonth(year, month));
      const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
      if (date < lower || date > asOf) continue;
      if (date < rule.start_date) continue;
      if (rule.end_date && date > rule.end_date) continue;

      const inserted = await tx.query<{ id: string }>(
        `insert into financial_transactions
           (clinic_id, unit_id, category_id, type, description, amount, due_date, competence_date,
            status, payment_method, professional_id, supplier_name, notes, created_by, updated_by,
            origin_type, origin_id, idempotency_key)
         values
           ($1, $2::uuid, $3::uuid, $4::transaction_type, $5, $6, $7::date, $7::date,
            $8::transaction_status, $9::payment_method, $10::uuid, $11, $12, $13::uuid, $13::uuid,
            'contrato', $14::uuid, $15)
         on conflict (clinic_id, idempotency_key) where idempotency_key is not null
         do nothing
         returning id`,
        [
          clinicId,
          rule.unit_id || null,
          rule.category_id || null,
          rule.type,
          rule.description,
          rule.amount,
          date,
          date < asOf ? 'atrasado' : 'pendente',
          rule.payment_method || null,
          rule.professional_id || null,
          rule.supplier_name || null,
          rule.notes || null,
          createdBy,
          rule.id,
          `recurring:${rule.id}:${date}`,
        ],
      );
      if (inserted[0]) created += 1;
      else skipped += 1;
      // Ocorrências são geradas em ordem crescente: a última é sempre a maior.
      maxDate = date;
    }

    if (maxDate && (!rule.last_generated_date || maxDate > rule.last_generated_date)) {
      await tx.query(
        `update financial_recurring_rules
            set last_generated_date = $2::date,
                updated_at = now()
          where id = $1 and clinic_id = $3 and deleted_at is null`,
        [rule.id, maxDate, clinicId],
      );
    }
  }

  return { rules: rules.length, created, skipped };
}

/** Geração sob demanda (botão na tela), no contexto do usuário (RLS ativa). */
export async function generateRecurringNow(userId: string, clinicId: string): Promise<RecurringGenerateResult> {
  const asOf = todayIso();
  return withTenant({ userId, clinicId }, (tx) => generateRecurringOccurrencesTx(tx, clinicId, { asOf, createdBy: userId }));
}

// ---------------------------------------------------------------------------
// Notas de crédito: relatório/listagem
// ---------------------------------------------------------------------------

export interface CreditNoteItem {
  id: string;
  note_number: number;
  amount: string;
  reason: string;
  issued_at: string;
  issued_by_name: string | null;
  transaction_id: string;
  transaction_description: string;
  status: string;
  patient_name: string | null;
  professional_name: string | null;
}

export interface CreditNoteListResult {
  from: string;
  to: string;
  count: number;
  total: number;
  items: CreditNoteItem[];
}

export async function listCreditNotes(
  userId: string,
  clinicId: string,
  opts: { from: string; to: string },
): Promise<CreditNoteListResult> {
  const { from, to } = opts;
  return withTenant({ userId, clinicId }, async (tx) => {
    const [agg, rows] = await Promise.all([
      tx.query<{ count: number; total: string }>(
        `select count(*)::int as count, coalesce(sum(cn.amount), 0)::text as total
           from financial_credit_notes cn
          where cn.clinic_id = $1
            and cn.issued_at >= $2::date
            and cn.issued_at < ($3::date + 1)`,
        [clinicId, from, to],
      ),
      tx.query<CreditNoteItem>(
        `select cn.id,
                cn.note_number,
                cn.amount::text as amount,
                cn.reason,
                cn.issued_at::text as issued_at,
                u.full_name as issued_by_name,
                cn.transaction_id::text as transaction_id,
                t.description as transaction_description,
                t.status::text as status,
                p.full_name as patient_name,
                pr.full_name as professional_name
           from financial_credit_notes cn
           join financial_transactions t on t.id = cn.transaction_id
           left join users u on u.id = cn.issued_by
           left join patients p on p.id = cn.patient_id
           left join professionals pr on pr.id = cn.professional_id
          where cn.clinic_id = $1
            and cn.issued_at >= $2::date
            and cn.issued_at < ($3::date + 1)
          order by cn.note_number desc
          limit 500`,
        [clinicId, from, to],
      ),
    ]);

    return {
      from,
      to,
      count: number(agg[0]?.count),
      total: fix(number(agg[0]?.total)),
      items: rows,
    };
  });
}
