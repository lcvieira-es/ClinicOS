import 'server-only';
import { withTenant } from '@/lib/db';

interface QueryTx {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

const number = (v: unknown) => Number(v ?? 0) || 0;
const fix2 = (n: number) => Math.round(n * 100) / 100;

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

/** Data-base dos relatórios snapshot (padrão: hoje). */
export function normalizeDataBase(value?: string): string {
  return validIso(value) ?? todayIso();
}

/** Valor restante de um título em aberto (mesma régua da projeção de fluxo). */
const OPEN_AMOUNT = `greatest(ft.amount - coalesce(ft.discount_amount, 0)
    + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
    - coalesce(ft.paid_amount, 0), 0)`;

export type AgingBucketKey = 'a_vencer' | 'd1_30' | 'd31_60' | 'd61_90' | 'd91_mais';

export interface AgingBucket {
  key: AgingBucketKey;
  label: string;
  count: number;
  amount: number;
  percent: number;
}

export interface AgingCategoryLine {
  category_name: string;
  count: number;
  amount: number;
  oldest_due: string | null;
}

export interface AgingReport {
  dataBase: string;
  buckets: AgingBucket[];
  openCount: number;
  totalOpen: number;
  overdueCount: number;
  totalOverdue: number;
  byCategory: AgingCategoryLine[];
}

export interface InadimplenciaPatient {
  patient_id: string | null;
  patient_name: string;
  count: number;
  amount: number;
  oldest_due: string | null;
  days_overdue: number;
}

export interface InadimplenciaReport {
  dataBase: string;
  openCount: number;
  overdueCount: number;
  patientCount: number;
  totalOverdue: number;
  totalUpcoming: number;
  avgTicket: number;
  rate: number;
  patients: InadimplenciaPatient[];
}

const BUCKET_LABELS: Array<{ key: AgingBucketKey; label: string }> = [
  { key: 'a_vencer', label: 'A vencer' },
  { key: 'd1_30', label: 'Vencidos 1–30 dias' },
  { key: 'd31_60', label: 'Vencidos 31–60 dias' },
  { key: 'd61_90', label: 'Vencidos 61–90 dias' },
  { key: 'd91_mais', label: 'Vencidos 90+ dias' },
];

/**
 * Aging de contas a receber (snapshot na data-base): títulos em aberto
 * (pendente/atrasado) fatiados por faixa de vencimento + vencidos por categoria.
 */
export async function getAgingReport(
  userId: string,
  clinicId: string,
  opts: { dataBase: string },
): Promise<AgingReport> {
  const { dataBase } = opts;
  return withTenant({ userId, clinicId }, async (tx) => {
    const [bucketRows, categoryRows] = await Promise.all([
      tx.query<{ bucket: string; count: number; amount: string }>(
        `select case
                  when ft.due_date > $2::date then 'a_vencer'
                  when ft.due_date >= $2::date - 30 then 'd1_30'
                  when ft.due_date >= $2::date - 60 then 'd31_60'
                  when ft.due_date >= $2::date - 90 then 'd61_90'
                  else 'd91_mais'
                end as bucket,
                count(*)::int as count,
                coalesce(sum(${OPEN_AMOUNT}), 0)::text as amount
           from financial_transactions ft
          where ft.clinic_id = $1
            and ft.type = 'receita'
            and ft.status in ('pendente', 'atrasado')
          group by 1`,
        [clinicId, dataBase],
      ),
      tx.query<{ category_name: string; count: number; amount: string; oldest_due: string | null }>(
        `select coalesce(fc.name, 'Sem categoria') as category_name,
                count(*)::int as count,
                coalesce(sum(${OPEN_AMOUNT}), 0)::text as amount,
                min(ft.due_date)::text as oldest_due
           from financial_transactions ft
           left join financial_categories fc on fc.id = ft.category_id
          where ft.clinic_id = $1
            and ft.type = 'receita'
            and ft.status in ('pendente', 'atrasado')
            and ft.due_date < $2::date
          group by 1
          order by sum(${OPEN_AMOUNT}) desc
          limit 30`,
        [clinicId, dataBase],
      ),
    ]);

    const byKey = new Map<string, { count: number; amount: number }>();
    for (const r of bucketRows) byKey.set(r.bucket, { count: number(r.count), amount: number(r.amount) });

    let openCount = 0;
    let totalOpen = 0;
    for (const r of bucketRows) {
      openCount += number(r.count);
      totalOpen += number(r.amount);
    }
    const overdueCount = BUCKET_LABELS.filter((b) => b.key !== 'a_vencer')
      .reduce((s, b) => s + (byKey.get(b.key)?.count ?? 0), 0);
    const totalOverdue = BUCKET_LABELS.filter((b) => b.key !== 'a_vencer')
      .reduce((s, b) => s + (byKey.get(b.key)?.amount ?? 0), 0);

    const buckets: AgingBucket[] = BUCKET_LABELS.map((b) => {
      const row = byKey.get(b.key) ?? { count: 0, amount: 0 };
      return {
        key: b.key,
        label: b.label,
        count: row.count,
        amount: fix2(row.amount),
        percent: totalOpen > 0 ? fix2((row.amount / totalOpen) * 100) : 0,
      };
    });

    return {
      dataBase,
      buckets,
      openCount,
      totalOpen: fix2(totalOpen),
      overdueCount,
      totalOverdue: fix2(totalOverdue),
      byCategory: categoryRows.map((r) => ({
        category_name: r.category_name,
        count: number(r.count),
        amount: number(r.amount),
        oldest_due: r.oldest_due,
      })),
    };
  });
}

/**
 * Inadimplência de contas a receber: títulos de receita vencidos na data-base,
 * agregados por paciente (top 50 por valor) com métricas globais.
 */
export async function getInadimplenciaReport(
  userId: string,
  clinicId: string,
  opts: { dataBase: string },
): Promise<InadimplenciaReport> {
  const { dataBase } = opts;
  return withTenant({ userId, clinicId }, async (tx) => {
    const [summaryRows, patientRows] = await Promise.all([
      tx.query<{
        open_count: number;
        overdue_count: number;
        patient_count: number;
        overdue_total: string;
        upcoming_total: string;
      }>(
        `select count(*)::int as open_count,
                count(*) filter (where ft.due_date < $2::date)::int as overdue_count,
                count(distinct coalesce(ft.patient_id::text, '_sem_paciente')) filter (where ft.due_date < $2::date)::int as patient_count,
                coalesce(sum(${OPEN_AMOUNT}) filter (where ft.due_date < $2::date), 0)::text as overdue_total,
                coalesce(sum(${OPEN_AMOUNT}) filter (where ft.due_date >= $2::date), 0)::text as upcoming_total
           from financial_transactions ft
          where ft.clinic_id = $1
            and ft.type = 'receita'
            and ft.status in ('pendente', 'atrasado')`,
        [clinicId, dataBase],
      ),
      tx.query<{
        patient_id: string | null;
        patient_name: string;
        count: number;
        amount: string;
        oldest_due: string | null;
        days_overdue: number;
      }>(
        `select ft.patient_id::text as patient_id,
                coalesce(p.full_name, 'Não identificado') as patient_name,
                count(*)::int as count,
                coalesce(sum(${OPEN_AMOUNT}), 0)::text as amount,
                min(ft.due_date)::text as oldest_due,
                greatest($2::date - min(ft.due_date), 0)::int as days_overdue
           from financial_transactions ft
           left join patients p on p.id = ft.patient_id and p.clinic_id = ft.clinic_id
          where ft.clinic_id = $1
            and ft.type = 'receita'
            and ft.status in ('pendente', 'atrasado')
            and ft.due_date < $2::date
          group by 1, 2
          order by sum(${OPEN_AMOUNT}) desc
          limit 50`,
        [clinicId, dataBase],
      ),
    ]);

    const s = summaryRows[0];
    const totalOverdue = number(s?.overdue_total);
    const totalUpcoming = number(s?.upcoming_total);
    const overdueCount = number(s?.overdue_count);

    return {
      dataBase,
      openCount: number(s?.open_count),
      overdueCount,
      patientCount: number(s?.patient_count),
      totalOverdue: fix2(totalOverdue),
      totalUpcoming: fix2(totalUpcoming),
      avgTicket: overdueCount > 0 ? fix2(totalOverdue / overdueCount) : 0,
      rate:
        totalOverdue + totalUpcoming > 0
          ? fix2((totalOverdue / (totalOverdue + totalUpcoming)) * 100)
          : 0,
      patients: patientRows.map((r) => ({
        patient_id: r.patient_id,
        patient_name: r.patient_name,
        count: number(r.count),
        amount: number(r.amount),
        oldest_due: r.oldest_due,
        days_overdue: number(r.days_overdue),
      })),
    };
  });
}
