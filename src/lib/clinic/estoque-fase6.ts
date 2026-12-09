import 'server-only';
import { withTenant, type Queryable } from '@/lib/db';
import { ActionError } from '@/lib/clinic/validation';

export interface InventoryCycleRow {
  id: string;
  clinic_id: string;
  unit_id: string | null;
  status: string;
  notes: string | null;
  opened_at: string;
  closed_at: string | null;
  counted_items: number;
  adjusted_items: number;
}

export interface InventoryCountRow {
  id: string;
  cycle_id: string;
  item_id: string;
  expected_qty: number;
  counted_qty: number;
  difference: number;
  counted_at: string;
}

export async function startInventoryCycle(
  userId: string,
  clinicId: string,
  opts: { unitId?: string | null; notes?: string | null },
): Promise<string> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<{ id: string }>(
      `insert into inventory_cycles (clinic_id, unit_id, status, notes, opened_by)
       values ($1, $2, 'aberto', $3, $4)
       returning id`,
      [clinicId, opts.unitId, opts.notes ?? null, userId],
    );
    return rows[0].id;
  });
}

export async function listInventoryCycles(
  userId: string,
  clinicId: string,
  opts: { status?: string; limit?: number } = {},
): Promise<InventoryCycleRow[]> {
  const limit = Math.min(50, Math.max(1, opts.limit ?? 20));
  return withTenant({ userId, clinicId }, async (tx) => {
    const status = opts.status && ['aberto', 'fechado'].includes(opts.status) ? opts.status : null;
    const rows = await tx.query<InventoryCycleRow>(
      status
        ? `select c.id, c.clinic_id, c.unit_id, c.status, c.notes, c.opened_at::text as opened_at, c.closed_at::text as closed_at,
                  coalesce((select count(*) from inventory_counts ic where ic.cycle_id = c.id), 0) as counted_items,
                  coalesce((select count(*) from inventory_movements m where m.clinic_id = c.clinic_id and m.reason like 'inventario_ciclico:' || c.id::text), 0) as adjusted_items
             from inventory_cycles c
            where c.clinic_id = $1 and c.status = $2
            order by c.opened_at desc
            limit $3`
        : `select c.id, c.clinic_id, c.unit_id, c.status, c.notes, c.opened_at::text as opened_at, c.closed_at::text as closed_at,
                  coalesce((select count(*) from inventory_counts ic where ic.cycle_id = c.id), 0) as counted_items,
                  coalesce((select count(*) from inventory_movements m where m.clinic_id = c.clinic_id and m.reason like 'inventario_ciclico:' || c.id::text), 0) as adjusted_items
             from inventory_cycles c
            where c.clinic_id = $1
            order by c.opened_at desc
            limit $2`,
      status ? [clinicId, status, limit] : [clinicId, limit],
    );
    return rows;
  });
}

export async function getInventoryCycle(
  userId: string,
  clinicId: string,
  cycleId: string,
): Promise<InventoryCycleRow | null> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<InventoryCycleRow>(
      `select id, clinic_id, unit_id, status, notes, opened_at::text as opened_at, closed_at::text as closed_at
         from inventory_cycles
        where id = $1 and clinic_id = $2`,
      [cycleId, clinicId],
    );
    return rows[0] ?? null;
  });
}

export async function getOpenInventoryCycle(
  userId: string,
  clinicId: string,
): Promise<InventoryCycleRow | null> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<InventoryCycleRow>(
      `select id, clinic_id, unit_id, status, notes, opened_at::text as opened_at, closed_at::text as closed_at
         from inventory_cycles
        where clinic_id = $1 and status = 'aberto'
        order by opened_at desc
        limit 1`,
      [clinicId],
    );
    return rows[0] ?? null;
  });
}

/** Estoque atual do item (saldo global controlado em inventory_items). */
async function currentStock(tx: Queryable, clinicId: string, itemId: string): Promise<number> {
  const rows = await tx.query<{ qty: string }>(
    `select quantity::text as qty from inventory_items where id = $1 and clinic_id = $2`,
    [itemId, clinicId],
  );
  return Number(rows[0]?.qty ?? 0);
}

export async function countInventoryItem(
  userId: string,
  clinicId: string,
  cycleId: string,
  itemId: string,
  countedQty: number,
): Promise<InventoryCountRow> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const cycles = await tx.query<{ id: string; status: string }>(
      `select id, status from inventory_cycles where id = $1 and clinic_id = $2`,
      [cycleId, clinicId],
    );
    const cycle = cycles[0];
    if (!cycle) throw new ActionError('Ciclo de inventário não encontrado.');
    if (cycle.status !== 'aberto') throw new ActionError('Ciclo de inventário já fechado.');

    const items = await tx.query<{ id: string }>(
      `select id from inventory_items where id = $1 and clinic_id = $2 limit 1`,
      [itemId, clinicId],
    );
    if (!items[0]) throw new ActionError('Item de estoque não encontrado.');

    const expectedQty = await currentStock(tx, clinicId, itemId);
    const difference = Math.round((countedQty - expectedQty) * 100) / 100;
    const rows = await tx.query<InventoryCountRow>(
      `insert into inventory_counts (clinic_id, cycle_id, item_id, expected_qty, counted_qty, difference, counted_by)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (cycle_id, item_id)
       do update set expected_qty = excluded.expected_qty,
                   counted_qty = excluded.counted_qty,
                   difference = excluded.difference,
                   counted_by = excluded.counted_by,
                   counted_at = now()
       returning id, cycle_id, item_id, expected_qty::text as expected_qty, counted_qty::text as counted_qty, difference::text as difference, counted_at::text as counted_at`,
      [clinicId, cycleId, itemId, expectedQty, countedQty, difference, userId],
    );
    const row = rows[0];
    return {
      id: row.id,
      cycle_id: row.cycle_id,
      item_id: row.item_id,
      expected_qty: Number(row.expected_qty),
      counted_qty: Number(row.counted_qty),
      difference: Number(row.difference),
      counted_at: row.counted_at,
    };
  });
}

export async function listInventoryCounts(
  userId: string,
  clinicId: string,
  cycleId: string,
): Promise<InventoryCountRow[]> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<InventoryCountRow>(
      `select id, cycle_id, item_id, expected_qty::text as expected_qty, counted_qty::text as counted_qty, difference::text as difference, counted_at::text as counted_at
         from inventory_counts
        where cycle_id = $1 and clinic_id = $2
        order by counted_at desc`,
      [cycleId, clinicId],
    );
    return rows;
  });
}

export async function closeInventoryCycle(
  userId: string,
  clinicId: string,
  cycleId: string,
): Promise<{ cycleId: string; adjusted: number }> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const cycles = await tx.query<{ id: string; status: string }>(
      `select id, status from inventory_cycles where id = $1 and clinic_id = $2`,
      [cycleId, clinicId],
    );
    const cycle = cycles[0];
    if (!cycle) throw new ActionError('Ciclo de inventário não encontrado.');
    if (cycle.status !== 'aberto') throw new ActionError('Ciclo de inventário já fechado.');

    const counts = await tx.query<{ id: string; item_id: string; counted_qty: string; difference: string }>(
      `select id, item_id, counted_qty::text as counted_qty, difference::text as difference
         from inventory_counts
        where cycle_id = $1 and clinic_id = $2`,
      [cycleId, clinicId],
    );

    let adjusted = 0;
    for (const c of counts) {
      const countedQty = Number(c.counted_qty);
      const difference = Number(c.difference);
      if (Math.abs(difference) < 0.001) continue;
      adjusted += 1;
      const balanceBefore = await currentStock(tx, clinicId, c.item_id);
      const balanceAfter = countedQty;
      if (balanceAfter < 0) throw new ActionError('O saldo do inventário não pode ficar negativo.');
      await tx.query(
        `insert into inventory_movements (
           clinic_id, item_id, type, quantity, reason, reference, performed_by,
           balance_before, balance_after
         ) values ($1, $2, 'ajuste', $3, $4, $5, $6, $7, $8)`,
        [clinicId, c.item_id, countedQty, `inventario_ciclico:${cycleId}`, cycleId, userId, balanceBefore, balanceAfter],
      );
      await tx.query(
        `update inventory_items set quantity = $3, updated_at = now(), updated_by = $4::uuid
          where id = $1 and clinic_id = $2`,
        [c.item_id, clinicId, balanceAfter, userId],
      );
    }

    await tx.query(
      `update inventory_cycles set status = 'fechado', closed_by = $3, closed_at = now() where id = $1 and clinic_id = $2`,
      [cycleId, userId],
    );

    return { cycleId, adjusted };
  });
}
