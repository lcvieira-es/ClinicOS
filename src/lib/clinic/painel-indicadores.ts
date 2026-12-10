import 'server-only';

import { withTenant } from '@/lib/db';

export interface PreviousMonthSummary {
  revenue: number;
  expense: number;
  balance: number;
}

/**
 * Realizado do mês anterior (por `paid_at`) para o comparativo do painel.
 * Espelha a regra de `getFinancialSummaryTx` sem filtros: lançamentos pagos
 * dentro do mês calendário anterior, excluindo cancelados.
 */
export async function getPreviousMonthSummary(
  userId: string,
  clinicId: string,
): Promise<PreviousMonthSummary> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<{ revenue: string; expense: string }>(
      `select
         coalesce(sum(coalesce(paid_amount, amount)) filter (
           where status = 'pago' and type = 'receita'
             and paid_at >= date_trunc('month', current_date - interval '1 month')
             and paid_at < date_trunc('month', current_date)
         ), 0)::text as revenue,
         coalesce(sum(coalesce(paid_amount, amount)) filter (
           where status = 'pago' and type = 'despesa'
             and paid_at >= date_trunc('month', current_date - interval '1 month')
             and paid_at < date_trunc('month', current_date)
         ), 0)::text as expense
       from financial_transactions
      where clinic_id = $1 and status <> 'cancelado'`,
      [clinicId],
    );
    const revenue = Number(rows[0]?.revenue ?? 0);
    const expense = Number(rows[0]?.expense ?? 0);
    return { revenue, expense, balance: revenue - expense };
  });
}

export interface LowStockResult {
  /** Total de itens abaixo do mínimo (para o alerta unificado). */
  count: number;
  /** Os itens mais críticos (maior déficit), para a descrição do alerta. */
  items: Array<{
    id: string;
    name: string;
    quantity: string;
    minimum_quantity: string;
    unit_of_measure: string | null;
  }>;
}

/** Itens com estoque abaixo do mínimo (mesma regra do flag `is_low` do estoque). */
export async function getLowStockItems(
  userId: string,
  clinicId: string,
  limit = 4,
): Promise<LowStockResult> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<{ total: number }>(
      `select count(*)::int as total
         from inventory_items
        where clinic_id = $1
          and deleted_at is null
          and quantity < minimum_quantity`,
      [clinicId],
    );
    const items = await tx.query<LowStockResult['items'][number]>(
      `select id,
              name,
              quantity::text as quantity,
              minimum_quantity::text as minimum_quantity,
              unit_of_measure
         from inventory_items
        where clinic_id = $1
          and deleted_at is null
          and quantity < minimum_quantity
        order by (quantity - minimum_quantity) asc, name
        limit $2`,
      [clinicId, limit],
    );
    return { count: rows[0]?.total ?? 0, items };
  });
}

export interface ChamadorWaitStats {
  /** Espera média (min) entre emissão e chamada das senhas de hoje. */
  avgWaitMinutes: number | null;
  /** Maior espera atual (min) entre as senhas ainda na fila. */
  longestWaitMinutes: number | null;
}

/** Estatísticas de espera do Chamador para os indicadores do painel. */
export async function getChamadorWaitStats(
  userId: string,
  clinicId: string,
): Promise<ChamadorWaitStats> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<{ avg_wait: string | null; longest_wait: string | null }>(
      `select
         (select extract(epoch from avg(called_at - created_at)) / 60
            from queue_tickets
           where clinic_id = $1
             and deleted_at is null
             and ticket_day = current_date
             and called_at is not null)::text as avg_wait,
         (select extract(epoch from (now() - min(created_at))) / 60
            from queue_tickets
           where clinic_id = $1
             and deleted_at is null
             and ticket_day = current_date
             and status = 'waiting')::text as longest_wait`,
      [clinicId],
    );
    const avg = rows[0]?.avg_wait ? Number(rows[0].avg_wait) : null;
    const longest = rows[0]?.longest_wait ? Number(rows[0].longest_wait) : null;
    return {
      avgWaitMinutes: avg === null || Number.isNaN(avg) ? null : Math.round(avg),
      longestWaitMinutes:
        longest === null || Number.isNaN(longest) ? null : Math.round(longest),
    };
  });
}
