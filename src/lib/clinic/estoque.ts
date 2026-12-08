import 'server-only';

import { withTenant } from '@/lib/db';

export interface InventoryItem {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  category_id: string | null;
  category_name: string | null;
  sku: string | null;
  internal_code: string | null;
  gtin: string | null;
  brand: string | null;
  quantity: string;
  minimum_quantity: string;
  maximum_quantity: string | null;
  unit_of_measure: string;
  purchase_unit: string | null;
  consumption_unit: string | null;
  conversion_factor: string;
  unit_cost: string;
  sale_price: string | null;
  supplier: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  batch: string | null;
  expires_at: string | null;
  location: string | null;
  status: string;
  is_active: boolean;
  control_lot: boolean;
  control_expiry: boolean;
  notes: string | null;
  created_at: string;
  is_low: boolean;
}

export interface InventoryMovement {
  id: string;
  item_id: string;
  item_name: string;
  type: string;
  quantity: string;
  balance_before: string | null;
  balance_after: string | null;
  location_balance_before: string | null;
  location_balance_after: string | null;
  unit_cost: string | null;
  reason: string | null;
  reference: string | null;
  notes: string | null;
  location_name: string | null;
  lot_code: string | null;
  performed_by_name: string | null;
  created_at: string;
}

export interface InventoryStockByLocation {
  id: string;
  item_id: string;
  item_name: string;
  location_id: string;
  location_name: string;
  quantity: string;
  min_quantity: string | null;
}

export interface InventoryBarcode {
  id: string;
  product_id: string;
  item_name: string;
  code: string;
  code_type: string;
  is_primary: boolean;
  created_at: string;
}

export interface InventoryLot {
  id: string;
  item_id: string;
  item_name: string;
  lot_code: string;
  expires_at: string | null;
  quantity: string;
  unit_cost: string | null;
  supplier_name: string | null;
}

export async function listInventoryItems(
  userId: string,
  clinicId: string,
): Promise<InventoryItem[]> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<InventoryItem>(
      `select i.id,
              i.name,
              i.description,
              i.category,
              i.category_id::text as category_id,
              c.name as category_name,
              i.sku,
              i.internal_code,
              i.gtin,
              i.brand,
              i.quantity::text as quantity,
              i.minimum_quantity::text as minimum_quantity,
              i.maximum_quantity::text as maximum_quantity,
              i.unit_of_measure,
              i.purchase_unit,
              i.consumption_unit,
              i.conversion_factor::text as conversion_factor,
              i.unit_cost::text as unit_cost,
              i.sale_price::text as sale_price,
              i.supplier,
              i.supplier_id::text as supplier_id,
              s.name as supplier_name,
              i.batch,
              to_char(i.expires_at, 'DD/MM/YYYY') as expires_at,
              i.location,
              i.status::text as status,
              coalesce(i.is_active, true) as is_active,
              coalesce(i.control_lot, false) as control_lot,
              coalesce(i.control_expiry, false) as control_expiry,
              i.notes,
              to_char(i.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as created_at,
              (i.quantity < i.minimum_quantity) as is_low
         from inventory_items i
         left join inventory_categories c on c.id = i.category_id and c.clinic_id = i.clinic_id
         left join inventory_suppliers s on s.id = i.supplier_id and s.clinic_id = i.clinic_id
        where i.clinic_id = $1 and i.deleted_at is null
        order by i.name`,
      [clinicId],
    ),
  );
}

export async function listInventoryUnits(
  userId: string,
  clinicId: string,
): Promise<Array<{ id: string; name: string }>> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<{ id: string; name: string }>(
      `select id, name from clinic_units where clinic_id = $1 and status = 'ativa' order by name`,
      [clinicId],
    ),
  );
}

export async function listInventoryCategories(
  userId: string,
  clinicId: string,
): Promise<Array<{ id: string; name: string }>> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<{ id: string; name: string }>(
      `select id, name from inventory_categories where clinic_id = $1 and deleted_at is null and active order by name`,
      [clinicId],
    ),
  );
}

export async function listInventorySuppliers(
  userId: string,
  clinicId: string,
): Promise<Array<{ id: string; name: string }>> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<{ id: string; name: string }>(
      `select id, name from inventory_suppliers where clinic_id = $1 and deleted_at is null and active order by name`,
      [clinicId],
    ),
  );
}

export async function listInventoryLocations(
  userId: string,
  clinicId: string,
): Promise<Array<{ id: string; name: string; type: string }>> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<{ id: string; name: string; type: string }>(
      `select id, name, type from inventory_locations where clinic_id = $1 and deleted_at is null and active order by name`,
      [clinicId],
    ),
  );
}

export async function listInventoryStocksByLocation(
  userId: string,
  clinicId: string,
): Promise<InventoryStockByLocation[]> {
  try {
    return await withTenant({ userId, clinicId }, (tx) =>
      tx.query<InventoryStockByLocation>(
        `select s.id, s.item_id, i.name as item_name, s.location_id, l.name as location_name,
                s.quantity::text as quantity, s.min_quantity::text as min_quantity
           from inventory_item_stocks s
           join inventory_items i on i.id = s.item_id and i.clinic_id = s.clinic_id
           join inventory_locations l on l.id = s.location_id and l.clinic_id = s.clinic_id
          where s.clinic_id = $1
          order by l.name, i.name`,
        [clinicId],
      ),
    );
  } catch (e) {
    console.error('[estoque] listInventoryStocksByLocation:', e instanceof Error ? e.message : e);
    return [];
  }
}

export async function listInventoryMovements(
  userId: string,
  clinicId: string,
  options?: { limit?: number; itemId?: string; type?: string } | number,
): Promise<InventoryMovement[]> {
  const opts = typeof options === 'number' ? { limit: options } : (options ?? {});
  const limit = opts.limit ?? 50;
  const itemId = opts.itemId || null;
  const type = opts.type || null;
  return withTenant({ userId, clinicId }, async (tx) => {
    const where = ['m.clinic_id = $1'];
    const params: unknown[] = [clinicId];
    if (itemId) { params.push(itemId); where.push(`m.item_id = ${params.length}`); }
    if (type) { params.push(type); where.push(`m.type = ${params.length}`); }
    const lim = String(Number(limit) || 50);
    const sqlBase = (extraCols: string, lotCol: string, lotJoin: string) => `select m.id, m.item_id, i.name as item_name, m.type::text as type,
                m.quantity::text as quantity,
                m.balance_before::text as balance_before,
                m.balance_after::text as balance_after,
                ${extraCols}
                m.unit_cost::text as unit_cost,
                m.reason, m.reference, m.notes,
                l.name as location_name,
                ${lotCol}
                u.full_name as performed_by_name,
                to_char(m.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as created_at
           from inventory_movements m
           join inventory_items i on i.id = m.item_id and i.clinic_id = m.clinic_id
           left join inventory_locations l on l.id = m.location_id and l.clinic_id = m.clinic_id
           ${lotJoin}
           left join users u on u.id = m.performed_by
          where ${where.join(' and ')}
          order by m.created_at desc
          limit ${lim}`;
    try {
      return await tx.query<InventoryMovement>(
        sqlBase("m.location_balance_before::text as location_balance_before, m.location_balance_after::text as location_balance_after,", "lot.lot_code as lot_code,", "left join inventory_lots lot on lot.id = m.lot_id and lot.clinic_id = m.clinic_id"),
        params,
      );
    } catch (e) {
      // fallback seguro: não reutiliza tx abortada; executa em consulta nova
      const msg = e instanceof Error ? e.message : String(e);
      console.error('[estoque] listInventoryMovements fallback:', msg);
      return withTenant({ userId, clinicId }, (tx2) =>
        tx2.query<InventoryMovement>(
          sqlBase("null::text as location_balance_before, null::text as location_balance_after,", "null::text as lot_code,", ""),
          params,
        ),
      );
    }
  });
}

export async function listInventoryBarcodes(
  userId: string,
  clinicId: string,
  limit = 50,
): Promise<InventoryBarcode[]> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<InventoryBarcode>(
      `select b.id, b.product_id, i.name as item_name, b.code, b.code_type, b.is_primary,
              to_char(b.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as created_at
         from inventory_product_barcodes b
         join inventory_items i on i.id = b.product_id and i.clinic_id = b.clinic_id
        where b.clinic_id = $1
        order by b.created_at desc
        limit $2`,
      [clinicId, limit],
    ),
  );
}


export async function listInventoryLots(
  userId: string,
  clinicId: string,
  limit = 50,
): Promise<InventoryLot[]> {
  try {
    return await withTenant({ userId, clinicId }, (tx) =>
      tx.query<InventoryLot>(
        `select l.id, l.item_id, i.name as item_name, l.lot_code,
                to_char(l.expires_at, 'DD/MM/YYYY') as expires_at,
                l.quantity::text as quantity, l.unit_cost::text as unit_cost,
                s.name as supplier_name
           from inventory_lots l
           join inventory_items i on i.id = l.item_id and i.clinic_id = l.clinic_id
           left join inventory_suppliers s on s.id = l.supplier_id and s.clinic_id = l.clinic_id
          where l.clinic_id = $1
          order by l.expires_at asc nulls last, l.created_at desc
          limit $2`,
        [clinicId, limit],
      ),
    );
  } catch (e) {
    console.error('[estoque] listInventoryLots:', e instanceof Error ? e.message : e);
    return [];
  }
}


export interface InventoryConsumptionSummary {
  item_name: string;
  total_out: string;
}

export async function listInventoryConsumptionSummary(
  userId: string,
  clinicId: string,
  days = 30,
): Promise<InventoryConsumptionSummary[]> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<InventoryConsumptionSummary>(
      `select i.name as item_name, sum(m.quantity)::text as total_out
         from inventory_movements m
         join inventory_items i on i.id = m.item_id and i.clinic_id = m.clinic_id
        where m.clinic_id = $1
          and m.type in ('saida','perda')
          and m.created_at >= now() - ($2::int * interval '1 day')
        group by i.name
        order by sum(m.quantity) desc
        limit 10`,
      [clinicId, days],
    ),
  );
}


export async function listInventoryMovementsBySource(
  userId: string,
  clinicId: string,
  sourceModule: string,
  sourceId: string,
): Promise<InventoryMovement[]> {
  try {
    return await withTenant({ userId, clinicId }, (tx) =>
      tx.query<InventoryMovement>(
        `select m.id, m.item_id, i.name as item_name, m.type::text as type,
                m.quantity::text as quantity,
                m.balance_before::text as balance_before,
                m.balance_after::text as balance_after,
                m.location_balance_before::text as location_balance_before,
                m.location_balance_after::text as location_balance_after,
                m.unit_cost::text as unit_cost,
                m.reason, m.reference, m.notes,
                l.name as location_name,
                lot.lot_code as lot_code,
                u.full_name as performed_by_name,
                to_char(m.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as created_at
           from inventory_movements m
           join inventory_items i on i.id = m.item_id and i.clinic_id = m.clinic_id
           left join inventory_locations l on l.id = m.location_id and l.clinic_id = m.clinic_id
           left join inventory_lots lot on lot.id = m.lot_id and lot.clinic_id = m.clinic_id
           left join users u on u.id = m.performed_by
          where m.clinic_id = $1 and m.source_module = $2 and m.source_id = $3
          order by m.created_at desc
          limit 50`,
        [clinicId, sourceModule, sourceId],
      ),
    );
  } catch (e) {
    console.error('[estoque] listInventoryMovementsBySource:', e instanceof Error ? e.message : e);
    return [];
  }
}
