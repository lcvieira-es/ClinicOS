import 'server-only';
import { withTenant } from '@/lib/db';

export type DreBasis = 'caixa' | 'competencia';

interface QueryTx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface DreLine {
  type: 'receita' | 'despesa';
  category_id: string | null;
  category_name: string;
  count: number;
  gross: number;
  discounts: number;
  interests: number;
  net: number;
}

export interface DreTotals {
  count: number;
  gross: number;
  discounts: number;
  interests: number;
  net: number;
}

export interface DreReport {
  from: string;
  to: string;
  basis: DreBasis;
  revenue: DreTotals;
  expense: DreTotals;
  result: number;
  margin: number;
  previous: { from: string; to: string; revenue: number; expense: number; result: number };
  lines: DreLine[];
}

export interface CashFlowMonth {
  month: string;
  inflow: number;
  outflow: number;
  projInflow: number;
  projOutflow: number;
  balanceRealized: number;
  balanceProjected: number;
}

export interface CashFlowReport {
  from: string;
  to: string;
  openingBalance: number;
  months: CashFlowMonth[];
  totals: { inflow: number; outflow: number; projInflow: number; projOutflow: number };
  finalRealized: number;
  finalProjected: number;
}

const MAX_RANGE_DAYS = 730; // 2 anos de horizonte por consulta.

function validIso(value?: string | null): string | null {
  const v = (value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return null;
  return v;
}

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Normaliza filtros da tela de relatórios (de/ate/base) com padrões seguros. */
export function normalizeReportPeriod(opts?: { de?: string; ate?: string; base?: string }): {
  from: string;
  to: string;
  basis: DreBasis;
} {
  const today = todayIso();
  let from = validIso(opts?.de) ?? `${today.slice(0, 7)}-01`;
  let to = validIso(opts?.ate) ?? today;
  if (to < from) [from, to] = [to, from];
  if ((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86400000 > MAX_RANGE_DAYS) {
    from = addDaysIso(to, -MAX_RANGE_DAYS);
  }
  const basis: DreBasis = opts?.base === 'competencia' ? 'competencia' : 'caixa';
  return { from, to, basis };
}

const number = (v: unknown) => Number(v ?? 0) || 0;

function emptyTotals(): DreTotals {
  return { count: 0, gross: 0, discounts: 0, interests: 0, net: 0 };
}

function sumLines(lines: DreLine[], type: 'receita' | 'despesa'): DreTotals {
  const out = emptyTotals();
  for (const l of lines) {
    if (l.type !== type) continue;
    out.count += l.count;
    out.gross += l.gross;
    out.discounts += l.discounts;
    out.interests += l.interests;
    out.net += l.net;
  }
  const fix = (n: number) => Math.round(n * 100) / 100;
  return {
    count: out.count,
    gross: fix(out.gross),
    discounts: fix(out.discounts),
    interests: fix(out.interests),
    net: fix(out.net),
  };
}

async function queryDreLines(
  tx: QueryTx,
  clinicId: string,
  from: string,
  to: string,
  basis: DreBasis,
): Promise<DreLine[]> {
  const params: unknown[] = [clinicId, from, to, basis];
  const conds =
    basis === 'caixa'
      ? [`ft.status = 'pago'`, `ft.paid_at between $2::date and $3::date`]
      : [`ft.status <> 'cancelado'`, `ft.competence_date between $2::date and $3::date`];
  // Linhas de estorno (compensatórias) e originais cancelados não entram no resultado.
  conds.push(`ft.reversal_of_id is null`);

  const rows = await tx.query<{
    type: 'receita' | 'despesa';
    category_id: string | null;
    category_name: string;
    count: number;
    gross: string;
    discounts: string;
    interests: string;
    net: string;
  }>(
    `select ft.type::text as type,
            ft.category_id::text as category_id,
            coalesce(fc.name, 'Sem categoria') as category_name,
            count(*)::int as count,
            coalesce(sum(ft.amount), 0)::text as gross,
            coalesce(sum(coalesce(ft.discount_amount, 0)), 0)::text as discounts,
            coalesce(sum(coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)), 0)::text as interests,
            coalesce(sum(case when $4 = 'caixa'
                              then coalesce(ft.paid_amount, ft.amount)
                              else ft.amount - coalesce(ft.discount_amount, 0)
                                   + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
                         end), 0)::text as net
       from financial_transactions ft
       left join financial_categories fc on fc.id = ft.category_id
      where ft.clinic_id = $1
        and ${conds.join(' and ')}
      group by 1, 2, 3
      order by 1, 5 desc`,
    params,
  );

  return rows.map((r) => ({
    type: r.type,
    category_id: r.category_id,
    category_name: r.category_name,
    count: number(r.count),
    gross: number(r.gross),
    discounts: number(r.discounts),
    interests: number(r.interests),
    net: number(r.net),
  }));
}

/**
 * DRE simplificada por categoria.
 * - base `caixa`: lançamentos pagos no período (valor realizado).
 * - base `competência`: lançamentos não cancelados com competência no período.
 * Compara com o período imediatamente anterior de mesmo tamanho.
 */
export async function getDreReport(
  userId: string,
  clinicId: string,
  opts: { from: string; to: string; basis: DreBasis },
): Promise<DreReport> {
  const { from, to, basis } = opts;
  const days = Math.round((new Date(`${to}T00:00:00Z`).getTime() - new Date(`${from}T00:00:00Z`).getTime()) / 86400000) + 1;
  const prevTo = addDaysIso(from, -1);
  const prevFrom = addDaysIso(prevTo, -(days - 1));

  return withTenant({ userId, clinicId }, async (tx) => {
    const [lines, prevLines] = await Promise.all([
      queryDreLines(tx, clinicId, from, to, basis),
      queryDreLines(tx, clinicId, prevFrom, prevTo, basis),
    ]);

    const revenue = sumLines(lines, 'receita');
    const expense = sumLines(lines, 'despesa');
    const prevRevenue = sumLines(prevLines, 'receita');
    const prevExpense = sumLines(prevLines, 'despesa');
    const result = Math.round((revenue.net - expense.net) * 100) / 100;
    const margin = revenue.net > 0 ? Math.round((result / revenue.net) * 10000) / 100 : 0;

    return {
      from,
      to,
      basis,
      revenue,
      expense,
      result,
      margin,
      previous: {
        from: prevFrom,
        to: prevTo,
        revenue: prevRevenue.net,
        expense: prevExpense.net,
        result: Math.round((prevRevenue.net - prevExpense.net) * 100) / 100,
      },
      lines,
    };
  });
}

function monthKeys(from: string, to: string, cap = 24): string[] {
  const keys: string[] = [];
  const end = `${to.slice(0, 7)}-01`;
  let cur = `${from.slice(0, 7)}-01`;
  while (cur <= end && keys.length < cap) {
    keys.push(cur.slice(0, 7));
    const d = new Date(`${cur}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    cur = d.toISOString().slice(0, 10).slice(0, 7) + '-01';
  }
  return keys;
}

/**
 * Fluxo de caixa mensal: realizado (entradas/saídas pagas) + projeção dos
 * títulos em aberto com vencimento no período, sobre saldo inicial acumulado.
 * Títulos vencidos antes do início são somados ao primeiro mês.
 */
export async function getCashFlowReport(
  userId: string,
  clinicId: string,
  opts: { from: string; to: string },
): Promise<CashFlowReport> {
  const { from, to } = opts;
  return withTenant({ userId, clinicId }, async (tx) => {
    const [openingRow, realizedRows, projectedRows] = await Promise.all([
      tx.query<{ balance: string }>(
        `select coalesce(sum(case when ft.type = 'receita' then 1 else -1 end * coalesce(ft.paid_amount, ft.amount)), 0)::text as balance
           from financial_transactions ft
          where ft.clinic_id = $1
            and ft.status = 'pago'
            and ft.reversal_of_id is null
            and ft.paid_at < $2::date`,
        [clinicId, from],
      ),
      tx.query<{ month: string; inflow: string; outflow: string }>(
        `select to_char(date_trunc('month', ft.paid_at), 'YYYY-MM') as month,
                coalesce(sum(case when ft.type = 'receita' then coalesce(ft.paid_amount, ft.amount) else 0 end), 0)::text as inflow,
                coalesce(sum(case when ft.type = 'despesa' then coalesce(ft.paid_amount, ft.amount) else 0 end), 0)::text as outflow
           from financial_transactions ft
          where ft.clinic_id = $1
            and ft.status = 'pago'
            and ft.reversal_of_id is null
            and ft.paid_at between $2::date and $3::date
          group by 1`,
        [clinicId, from, to],
      ),
      tx.query<{ month: string; proj_inflow: string; proj_outflow: string }>(
        `select to_char(date_trunc('month', ft.due_date), 'YYYY-MM') as month,
                coalesce(sum(greatest(ft.amount - coalesce(ft.discount_amount, 0)
                          + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
                          - coalesce(ft.paid_amount, 0), 0)) filter (where ft.type = 'receita'), 0)::text as proj_inflow,
                coalesce(sum(greatest(ft.amount - coalesce(ft.discount_amount, 0)
                          + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
                          - coalesce(ft.paid_amount, 0), 0)) filter (where ft.type = 'despesa'), 0)::text as proj_outflow
           from financial_transactions ft
          where ft.clinic_id = $1
            and ft.status in ('pendente', 'atrasado')
            and ft.due_date <= $2::date
          group by 1`,
        [clinicId, to],
      ),
    ]);

    const keys = monthKeys(from, to);
    const firstMonth = keys[0];
    const realized = new Map<string, { inflow: number; outflow: number }>();
    for (const r of realizedRows) {
      realized.set(r.month, { inflow: number(r.inflow), outflow: number(r.outflow) });
    }

    // Vencidos anteriores ao período entram no primeiro mês (continuam em aberto).
    const projected = new Map<string, { inflow: number; outflow: number }>();
    for (const r of projectedRows) {
      const key = r.month < firstMonth ? firstMonth : r.month;
      const prev = projected.get(key) ?? { inflow: 0, outflow: 0 };
      projected.set(key, {
        inflow: prev.inflow + number(r.proj_inflow),
        outflow: prev.outflow + number(r.proj_outflow),
      });
    }

    let balanceRealized = number(openingRow[0]?.balance);
    const openingBalance = balanceRealized;
    let balanceProjected = balanceRealized;
    const totals = { inflow: 0, outflow: 0, projInflow: 0, projOutflow: 0 };

    const months: CashFlowMonth[] = keys.map((month) => {
      const r = realized.get(month) ?? { inflow: 0, outflow: 0 };
      const p = projected.get(month) ?? { inflow: 0, outflow: 0 };
      balanceRealized = Math.round((balanceRealized + r.inflow - r.outflow) * 100) / 100;
      balanceProjected = Math.round((balanceProjected + r.inflow - r.outflow + p.inflow - p.outflow) * 100) / 100;
      totals.inflow += r.inflow;
      totals.outflow += r.outflow;
      totals.projInflow += p.inflow;
      totals.projOutflow += p.outflow;
      return {
        month,
        inflow: Math.round(r.inflow * 100) / 100,
        outflow: Math.round(r.outflow * 100) / 100,
        projInflow: Math.round(p.inflow * 100) / 100,
        projOutflow: Math.round(p.outflow * 100) / 100,
        balanceRealized,
        balanceProjected,
      };
    });

    return {
      from,
      to,
      openingBalance,
      months,
      totals: {
        inflow: Math.round(totals.inflow * 100) / 100,
        outflow: Math.round(totals.outflow * 100) / 100,
        projInflow: Math.round(totals.projInflow * 100) / 100,
        projOutflow: Math.round(totals.projOutflow * 100) / 100,
      },
      finalRealized: balanceRealized,
      finalProjected: balanceProjected,
    };
  });
}
