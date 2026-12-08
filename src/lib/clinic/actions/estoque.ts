'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { withTenant } from '@/lib/db';
import { ActionError, isRedirectError, errorMessage } from '@/lib/clinic/validation';
import { requireModulePermission } from '@/lib/clinic/module-guard';

const optionalUuid = z.string().uuid().optional().or(z.literal(''));
const optionalDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal(''));

const inventoryItemSchema = z.object({
  id: optionalUuid,
  name: z.string().trim().min(2, 'Nome do item é obrigatório.'),
  description: z.string().trim().optional(),
  categoryId: optionalUuid,
  category: z.string().trim().optional(),
  sku: z.string().trim().optional(),
  internalCode: z.string().trim().optional(),
  gtin: z.string().trim().optional(),
  brand: z.string().trim().optional(),
  unitOfMeasure: z.string().trim().min(1, 'Unidade de medida é obrigatória.'),
  purchaseUnit: z.string().trim().optional(),
  consumptionUnit: z.string().trim().optional(),
  conversionFactor: z.string().trim().optional(),
  quantity: z.string().trim().optional(),
  minimumQuantity: z.string().trim().optional(),
  maximumQuantity: z.string().trim().optional(),
  unitCost: z.string().trim().optional(),
  salePrice: z.string().trim().optional(),
  supplierId: optionalUuid,
  supplier: z.string().trim().optional(),
  batch: z.string().trim().optional(),
  expiresAt: optionalDate,
  location: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  controlLot: z.string().optional(),
  controlExpiry: z.string().optional(),
  unitId: optionalUuid,
});

const movementSchema = z.object({
  itemId: z.string().uuid('Item inválido.'),
  type: z.enum(['entrada', 'saida', 'ajuste', 'perda']),
  quantity: z.string().trim().min(1, 'Quantidade é obrigatória.'),
  unitCost: z.string().trim().optional(),
  reason: z.string().trim().optional(),
  reference: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  locationId: optionalUuid,
  lotId: optionalUuid,
});

function clean(value: string | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed || null;
}

function parseNumber(value: string | undefined, fallback = 0): number {
  const raw = (value ?? '').trim().replace(',', '.');
  if (!raw) return fallback;
  const number = Number(raw);
  if (Number.isNaN(number) || number < 0) {
    throw new ActionError('Quantidade ou valor inválido.');
  }
  return number;
}

function parsePositiveNumber(value: string | undefined, fallback = 1): number {
  const n = parseNumber(value, fallback);
  if (n <= 0) throw new ActionError('O fator de conversão deve ser maior que zero.');
  return n;
}

export async function createInventoryItemAction(formData: FormData) {
  let userId: string;
  let clinicId: string;
  try {
    const access = await requireModulePermission('estoque', 'estoque:create');
    userId = access.user.id;
    clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`);
  }

  const parsed = inventoryItemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  }
  const data = parsed.data;

  try {
    const quantity = parseNumber(data.quantity);
    const minimumQuantity = parseNumber(data.minimumQuantity);
    const maximumQuantity = data.maximumQuantity ? parseNumber(data.maximumQuantity) : null;
    const conversionFactor = parsePositiveNumber(data.conversionFactor, 1);
    const unitCost = parseNumber(data.unitCost);
    const salePrice = data.salePrice ? parseNumber(data.salePrice) : null;

    await withTenant({ userId, clinicId }, (tx) =>
      tx.query(
        `insert into inventory_items (
           clinic_id, unit_id, name, description, category, category_id, sku, internal_code, gtin, brand,
           quantity, minimum_quantity, maximum_quantity, unit_of_measure, purchase_unit, consumption_unit, conversion_factor,
           unit_cost, sale_price, supplier, supplier_id, batch, expires_at, location, notes,
           control_lot, control_expiry, status, is_active, updated_by
         ) values (
           $1, $2::uuid, $3, $4, $5, $6::uuid, $7, $8, $9, $10,
           $11, $12, $13, $14, $15, $16, $17,
           $18, $19, $20, $21::uuid, $22, $23::date, $24, $25,
           $26, $27, 'ativo', true, $28::uuid
         )`,
        [
          clinicId,
          clean(data.unitId),
          data.name,
          clean(data.description),
          clean(data.category),
          clean(data.categoryId),
          clean(data.sku),
          clean(data.internalCode),
          clean(data.gtin),
          clean(data.brand),
          quantity,
          minimumQuantity,
          maximumQuantity,
          data.unitOfMeasure,
          clean(data.purchaseUnit),
          clean(data.consumptionUnit),
          conversionFactor,
          unitCost,
          salePrice,
          clean(data.supplier),
          clean(data.supplierId),
          clean(data.batch),
          clean(data.expiresAt),
          clean(data.location),
          clean(data.notes),
          data.controlLot === 'true' || data.controlLot === 'on',
          data.controlExpiry === 'true' || data.controlExpiry === 'on',
          userId,
        ],
      ),
    );
  } catch (error) {
    redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`);
  }

  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Item%20de%20estoque%20cadastrado.');
}

export async function updateInventoryItemAction(formData: FormData) {
  let userId: string;
  let clinicId: string;
  try {
    const access = await requireModulePermission('estoque', 'estoque:edit');
    userId = access.user.id;
    clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`);
  }

  const parsed = inventoryItemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  }
  if (!parsed.data.id) {
    redirect(`/app/estoque?erro=${encodeURIComponent('Item inválido.')}`);
  }
  const data = parsed.data;
  const id = data.id;

  try {
    const minimumQuantity = parseNumber(data.minimumQuantity);
    const maximumQuantity = data.maximumQuantity ? parseNumber(data.maximumQuantity) : null;
    const conversionFactor = parsePositiveNumber(data.conversionFactor, 1);
    const unitCost = parseNumber(data.unitCost);
    const salePrice = data.salePrice ? parseNumber(data.salePrice) : null;

    await withTenant({ userId, clinicId }, (tx) =>
      tx.query(
        `update inventory_items set
           unit_id = $3::uuid,
           name = $4,
           description = $5,
           category = $6,
           category_id = $7::uuid,
           sku = $8,
           internal_code = $9,
           gtin = $10,
           brand = $11,
           minimum_quantity = $12,
           maximum_quantity = $13,
           unit_of_measure = $14,
           purchase_unit = $15,
           consumption_unit = $16,
           conversion_factor = $17,
           unit_cost = $18,
           sale_price = $19,
           supplier = $20,
           supplier_id = $21::uuid,
           batch = $22,
           expires_at = $23::date,
           location = $24,
           notes = $25,
           control_lot = $26,
           control_expiry = $27,
           updated_by = $28::uuid,
           updated_at = now()
         where id = $1 and clinic_id = $2 and deleted_at is null`,
        [
          id,
          clinicId,
          clean(data.unitId),
          data.name,
          clean(data.description),
          clean(data.category),
          clean(data.categoryId),
          clean(data.sku),
          clean(data.internalCode),
          clean(data.gtin),
          clean(data.brand),
          minimumQuantity,
          maximumQuantity,
          data.unitOfMeasure,
          clean(data.purchaseUnit),
          clean(data.consumptionUnit),
          conversionFactor,
          unitCost,
          salePrice,
          clean(data.supplier),
          clean(data.supplierId),
          clean(data.batch),
          clean(data.expiresAt),
          clean(data.location),
          clean(data.notes),
          data.controlLot === 'true' || data.controlLot === 'on',
          data.controlExpiry === 'true' || data.controlExpiry === 'on',
          userId,
        ],
      ),
    );
  } catch (error) {
    redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`);
  }

  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Item%20atualizado.');
}

export async function addInventoryMovementAction(formData: FormData) {
  let userId: string;
  let clinicId: string;
  try {
    const access = await requireModulePermission('estoque', 'estoque:edit');
    userId = access.user.id;
    clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`);
  }

  const parsed = movementSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  }
  const data = parsed.data;

  try {
    const quantity = parseNumber(data.quantity);
    if (quantity <= 0) {
      throw new ActionError('A quantidade deve ser maior que zero.');
    }
    const unitCost = data.unitCost ? parseNumber(data.unitCost) : null;
    const locationId = clean(data.locationId);
    const lotId = clean((data as any).lotId);

    await withTenant({ userId, clinicId }, async (tx) => {
      const hasLocationFeatureRows = await tx.query<{ ok: boolean }>(
        `select exists (
            select 1 from information_schema.columns
             where table_schema='public' and table_name='inventory_movements' and column_name='location_balance_before'
          ) as ok`,
      );
      const hasLocationFeature = Boolean(hasLocationFeatureRows[0]?.ok);
      const hasLotFeature = Boolean((await tx.query<{ok:boolean}>(`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='inventory_movements' and column_name='lot_id') as ok`))[0]?.ok);
      if (lotId && !hasLotFeature) throw new ActionError('Controle por lote ainda não está disponível neste banco. Pare o dev e rode npm run db:check (migration 037).');

      const rows = await tx.query<{ quantity: number }>(
        `select quantity from inventory_items where id = $1 and clinic_id = $2 and deleted_at is null for update`,
        [data.itemId, clinicId],
      );
      const current = rows[0];
      if (!current) throw new ActionError('Item não encontrado.');

      let locationBalanceBefore: number | null = null;
      let locationBalanceAfter: number | null = null;
      let delta = 0;

      if (locationId) {
        if (!hasLocationFeature) {
          throw new ActionError('Controle por local ainda não está disponível neste banco. Pare o dev e rode npm run db:check (migration 036).');
        }
        const locRows = await tx.query<{ id: string }>(
          `select id from inventory_locations where id = $1 and clinic_id = $2 and deleted_at is null`,
          [locationId, clinicId],
        );
        if (!locRows[0]) throw new ActionError('Local de estoque não encontrado.');

        const stockRows = await tx.query<{ id: string; quantity: number }>(
          `select id, quantity from inventory_item_stocks
            where clinic_id = $1 and item_id = $2 and location_id = $3
            for update`,
          [clinicId, data.itemId, locationId],
        );
        const currentLoc = stockRows[0];
        const locQty = Number(currentLoc?.quantity ?? 0);

        if (data.type === 'saida' || data.type === 'perda') {
          if (quantity > locQty) throw new ActionError('Quantidade insuficiente no local selecionado.');
          delta = -quantity;
        } else if (data.type === 'ajuste') {
          delta = quantity - locQty; // quantidade informada = saldo final do local
        } else {
          delta = quantity;
        }

        locationBalanceBefore = locQty;
        locationBalanceAfter = Number((locQty + delta).toFixed(3));
        if (locationBalanceAfter < 0) throw new ActionError('O saldo do local não pode ficar negativo.');

        if (currentLoc) {
          await tx.query(
            `update inventory_item_stocks set quantity = $4, updated_by = $5::uuid, updated_at = now()
              where id = $1 and clinic_id = $2 and location_id = $3`,
            [currentLoc.id, clinicId, locationId, locationBalanceAfter, userId],
          );
        } else {
          await tx.query(
            `insert into inventory_item_stocks (clinic_id, item_id, location_id, quantity, updated_by)
             values ($1,$2,$3,$4,$5::uuid)`,
            [clinicId, data.itemId, locationId, locationBalanceAfter, userId],
          );
        }
      } else {
        if (data.type === 'saida' || data.type === 'perda') {
          if (quantity > Number(current.quantity)) {
            throw new ActionError('Quantidade insuficiente em estoque.');
          }
          delta = -quantity;
        } else if (data.type === 'ajuste') {
          delta = quantity - Number(current.quantity);
        } else {
          delta = quantity;
        }
      }

      const balanceBefore = Number(current.quantity);
      const balanceAfter = Number((balanceBefore + delta).toFixed(3));
      if (balanceAfter < 0) throw new ActionError('O saldo não pode ficar negativo.');

      if (lotId) {
        const lotRows = await tx.query<{ id: string; quantity: number; item_id: string }>(
          `select id, quantity, item_id from inventory_lots where id=$1 and clinic_id=$2 for update`,
          [lotId, clinicId],
        );
        const lot = lotRows[0];
        if (!lot || lot.item_id !== data.itemId) throw new ActionError('Lote não encontrado para este item.');
        const lotAfter = Number((Number(lot.quantity) + delta).toFixed(3));
        if (lotAfter < 0) throw new ActionError('Quantidade insuficiente no lote selecionado.');
        await tx.query(`update inventory_lots set quantity=$3, updated_by=$4::uuid, updated_at=now() where id=$1 and clinic_id=$2`, [lotId, clinicId, lotAfter, userId]);
      }

      if (hasLocationFeature && hasLotFeature) {
        await tx.query(
          `insert into inventory_movements (
             clinic_id, item_id, type, quantity, unit_cost, reason, reference, notes,
             balance_before, balance_after, location_id, location_balance_before, location_balance_after,
             performed_by, source_module, lot_id
           ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::uuid,$12,$13,$14::uuid,'estoque',$15::uuid)`,
          [
            clinicId, data.itemId, data.type, quantity, unitCost,
            clean(data.reason), clean(data.reference), clean(data.notes),
            balanceBefore, balanceAfter, locationId, locationBalanceBefore, locationBalanceAfter, userId, lotId,
          ],
        );
      } else if (hasLocationFeature) {
        await tx.query(
          `insert into inventory_movements (
             clinic_id, item_id, type, quantity, unit_cost, reason, reference, notes,
             balance_before, balance_after, location_id, location_balance_before, location_balance_after,
             performed_by, source_module
           ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::uuid,$12,$13,$14::uuid,'estoque')`,
          [
            clinicId, data.itemId, data.type, quantity, unitCost,
            clean(data.reason), clean(data.reference), clean(data.notes),
            balanceBefore, balanceAfter, locationId, locationBalanceBefore, locationBalanceAfter, userId,
          ],
        );
      } else if (hasLotFeature) {
        await tx.query(
          `insert into inventory_movements (
             clinic_id, item_id, type, quantity, unit_cost, reason, reference, notes,
             balance_before, balance_after, location_id, performed_by, source_module, lot_id
           ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::uuid,$12::uuid,'estoque',$13::uuid)`,
          [
            clinicId, data.itemId, data.type, quantity, unitCost,
            clean(data.reason), clean(data.reference), clean(data.notes),
            balanceBefore, balanceAfter, locationId, userId, lotId,
          ],
        );
      } else {
        await tx.query(
          `insert into inventory_movements (
             clinic_id, item_id, type, quantity, unit_cost, reason, reference, notes,
             balance_before, balance_after, location_id, performed_by, source_module
           ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::uuid,$12::uuid,'estoque')`,
          [
            clinicId, data.itemId, data.type, quantity, unitCost,
            clean(data.reason), clean(data.reference), clean(data.notes),
            balanceBefore, balanceAfter, locationId, userId,
          ],
        );
      }

      await tx.query(
        `update inventory_items set quantity = $3, updated_at = now(), updated_by = $4::uuid
          where id = $1 and clinic_id = $2`,
        [data.itemId, clinicId, balanceAfter, userId],
      );
    });
  } catch (error) {
    redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`);
  }

  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Movimenta%C3%A7%C3%A3o%20registrada.');
}


const simpleNameSchema = z.object({
  name: z.string().trim().min(2, 'Nome é obrigatório.'),
  type: z.string().trim().optional(),
});

export async function createInventoryCategoryAction(formData: FormData) {
  let userId: string; let clinicId: string;
  try { const a = await requireModulePermission('estoque', 'estoque:create'); userId = a.user.id; clinicId = a.user.activeClinicId; }
  catch (error) { if (isRedirectError(error)) throw error; redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  const parsed = simpleNameSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  try {
    await withTenant({ userId, clinicId }, (tx) => tx.query(
      `insert into inventory_categories (clinic_id, name, created_by, updated_by) values ($1,$2,$3::uuid,$3::uuid)
       on conflict do nothing`,
      [clinicId, parsed.data.name, userId],
    ));
  } catch (error) { redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Categoria%20cadastrada.');
}

export async function createInventorySupplierAction(formData: FormData) {
  let userId: string; let clinicId: string;
  try { const a = await requireModulePermission('estoque', 'estoque:create'); userId = a.user.id; clinicId = a.user.activeClinicId; }
  catch (error) { if (isRedirectError(error)) throw error; redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  const parsed = simpleNameSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  try {
    await withTenant({ userId, clinicId }, (tx) => tx.query(
      `insert into inventory_suppliers (clinic_id, name, created_by, updated_by) values ($1,$2,$3::uuid,$3::uuid)
       on conflict do nothing`,
      [clinicId, parsed.data.name, userId],
    ));
  } catch (error) { redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Fornecedor%20cadastrado.');
}

export async function createInventoryLocationAction(formData: FormData) {
  let userId: string; let clinicId: string;
  try { const a = await requireModulePermission('estoque', 'estoque:create'); userId = a.user.id; clinicId = a.user.activeClinicId; }
  catch (error) { if (isRedirectError(error)) throw error; redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  const parsed = simpleNameSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  const type = (parsed.data.type || 'setor').trim();
  try {
    await withTenant({ userId, clinicId }, (tx) => tx.query(
      `insert into inventory_locations (clinic_id, name, type, created_by, updated_by) values ($1,$2,$3,$4::uuid,$4::uuid)
       on conflict do nothing`,
      [clinicId, parsed.data.name, type, userId],
    ));
  } catch (error) { redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Local%20de%20estoque%20cadastrado.');
}


const barcodeSchema = z.object({
  productId: z.string().uuid('Item inválido.'),
  code: z.string().trim().min(1, 'Código é obrigatório.'),
  codeType: z.enum(['ean8','ean13','upc','code128','qrcode','gs1_datamatrix','internal','other']).default('internal'),
  isPrimary: z.string().optional(),
});

export async function createInventoryBarcodeAction(formData: FormData) {
  let userId: string; let clinicId: string;
  try { const a = await requireModulePermission('estoque', 'estoque:create'); userId = a.user.id; clinicId = a.user.activeClinicId; }
  catch (error) { if (isRedirectError(error)) throw error; redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  const parsed = barcodeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  const data = parsed.data;
  const isPrimary = data.isPrimary === 'true' || data.isPrimary === 'on';
  try {
    await withTenant({ userId, clinicId }, async (tx) => {
      const item = await tx.query<{ id: string }>(`select id from inventory_items where id=$1 and clinic_id=$2 and deleted_at is null`, [data.productId, clinicId]);
      if (!item[0]) throw new ActionError('Item não encontrado.');
      if (isPrimary) {
        await tx.query(`update inventory_product_barcodes set is_primary=false where clinic_id=$1 and product_id=$2 and is_primary=true`, [clinicId, data.productId]);
      }
      await tx.query(
        `insert into inventory_product_barcodes (clinic_id, product_id, code, code_type, is_primary, created_by)
         values ($1,$2,$3,$4,$5,$6::uuid)`,
        [clinicId, data.productId, data.code.trim(), data.codeType, isPrimary, userId],
      );
    });
  } catch (error) { redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=C%C3%B3digo%20de%20barras%20vinculado.');
}


const receiptSchema = z.object({
  documentNumber: z.string().trim().optional(),
  issueDate: optionalDate,
  supplierId: optionalUuid,
  locationId: optionalUuid,
  itemId: z.string().uuid('Item inválido.'),
  quantity: z.string().trim().min(1, 'Quantidade é obrigatória.'),
  unitCost: z.string().trim().optional(),
  lotCode: z.string().trim().optional(),
  expiresAt: optionalDate,
  notes: z.string().trim().optional(),
});

export async function createInventoryReceiptAction(formData: FormData) {
  let userId: string; let clinicId: string;
  try { const a = await requireModulePermission('estoque', 'estoque:edit'); userId = a.user.id; clinicId = a.user.activeClinicId; }
  catch (error) { if (isRedirectError(error)) throw error; redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  const parsed = receiptSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  const data = parsed.data;
  try {
    const quantity = parseNumber(data.quantity);
    if (quantity <= 0) throw new ActionError('A quantidade deve ser maior que zero.');
    const unitCost = data.unitCost ? parseNumber(data.unitCost) : null;
    const locationId = clean(data.locationId);
    const lotCode = clean(data.lotCode);
    await withTenant({ userId, clinicId }, async (tx) => {
      const has036 = Boolean((await tx.query<{ok:boolean}>(`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='inventory_movements' and column_name='location_balance_before') as ok`))[0]?.ok);
      const has037 = Boolean((await tx.query<{ok:boolean}>(`select exists(select 1 from information_schema.tables where table_schema='public' and table_name='inventory_lots') as ok`))[0]?.ok);
      if (!has037) throw new ActionError('Entrada por NF/lote ainda não está disponível neste banco. Pare o dev e rode npm run db:check (migration 037).');

      const itemRows = await tx.query<{ quantity: number }>(`select quantity from inventory_items where id=$1 and clinic_id=$2 and deleted_at is null for update`, [data.itemId, clinicId]);
      const current = itemRows[0];
      if (!current) throw new ActionError('Item não encontrado.');

      let lotId: string | null = null;
      if (lotCode) {
        const existingLot = await tx.query<{ id: string }>(
          `select id from inventory_lots where clinic_id=$1 and item_id=$2 and lot_code=$3 for update`,
          [clinicId, data.itemId, lotCode],
        );
        if (existingLot[0]) {
          lotId = existingLot[0].id;
          await tx.query(
            `update inventory_lots set quantity = quantity + $4, unit_cost = coalesce($5, unit_cost), expires_at = coalesce($6::date, expires_at), supplier_id = coalesce($7::uuid, supplier_id), updated_by=$8::uuid, updated_at=now()
              where id=$1 and clinic_id=$2 and item_id=$3`,
            [lotId, clinicId, data.itemId, quantity, unitCost, clean(data.expiresAt), clean(data.supplierId), userId],
          );
        } else {
          const ins = await tx.query<{ id: string }>(
            `insert into inventory_lots (clinic_id,item_id,lot_code,expires_at,quantity,unit_cost,supplier_id,notes,created_by,updated_by)
             values ($1,$2,$3,$4::date,$5,$6,$7::uuid,$8,$9::uuid,$9::uuid) returning id`,
            [clinicId, data.itemId, lotCode, clean(data.expiresAt), quantity, unitCost, clean(data.supplierId), clean(data.notes), userId],
          );
          lotId = ins[0].id;
        }
      }

      const receipt = await tx.query<{ id: string }>(
        `insert into inventory_receipts (clinic_id,supplier_id,location_id,document_number,issue_date,notes,created_by)
         values ($1,$2::uuid,$3::uuid,$4,$5::date,$6,$7::uuid) returning id`,
        [clinicId, clean(data.supplierId), locationId, clean(data.documentNumber), clean(data.issueDate), clean(data.notes), userId],
      );
      const receiptId = receipt[0].id;
      await tx.query(
        `insert into inventory_receipt_items (clinic_id,receipt_id,item_id,lot_id,quantity,unit_cost,lot_code,expires_at)
         values ($1,$2,$3,$4::uuid,$5,$6,$7,$8::date)`,
        [clinicId, receiptId, data.itemId, lotId, quantity, unitCost, lotCode, clean(data.expiresAt)],
      );

      let locationBalanceBefore: number | null = null;
      let locationBalanceAfter: number | null = null;
      if (locationId && has036) {
        const loc = await tx.query<{id:string}>(`select id from inventory_locations where id=$1 and clinic_id=$2 and deleted_at is null`, [locationId, clinicId]);
        if (!loc[0]) throw new ActionError('Local de estoque não encontrado.');
        const stockRows = await tx.query<{id:string; quantity:number}>(`select id, quantity from inventory_item_stocks where clinic_id=$1 and item_id=$2 and location_id=$3 for update`, [clinicId, data.itemId, locationId]);
        const curLoc = stockRows[0];
        const locQty = Number(curLoc?.quantity ?? 0);
        locationBalanceBefore = locQty;
        locationBalanceAfter = Number((locQty + quantity).toFixed(3));
        if (curLoc) {
          await tx.query(`update inventory_item_stocks set quantity=$4, updated_by=$5::uuid, updated_at=now() where id=$1 and clinic_id=$2 and location_id=$3`, [curLoc.id, clinicId, locationId, locationBalanceAfter, userId]);
        } else {
          await tx.query(`insert into inventory_item_stocks (clinic_id,item_id,location_id,quantity,updated_by) values ($1,$2,$3,$4,$5::uuid)`, [clinicId, data.itemId, locationId, locationBalanceAfter, userId]);
        }
      } else if (locationId && !has036) {
        throw new ActionError('Controle por local ainda não está disponível neste banco. Pare o dev e rode npm run db:check (migration 036).');
      }

      const balanceBefore = Number(current.quantity);
      const balanceAfter = Number((balanceBefore + quantity).toFixed(3));

      if (has036) {
        await tx.query(
          `insert into inventory_movements (clinic_id,item_id,type,quantity,unit_cost,reason,reference,notes,balance_before,balance_after,location_id,location_balance_before,location_balance_after,performed_by,source_module,lot_id,receipt_id)
           values ($1,$2,'entrada',$3,$4,$5,$6,$7,$8,$9,$10::uuid,$11,$12,$13::uuid,'compra',$14::uuid,$15::uuid)`,
          [clinicId, data.itemId, quantity, unitCost, 'Entrada por compra/NF', clean(data.documentNumber), clean(data.notes), balanceBefore, balanceAfter, locationId, locationBalanceBefore, locationBalanceAfter, userId, lotId, receiptId],
        );
      } else {
        // 036 não aplicada: sem colunas de saldo por local; 037 pode ter lot_id/receipt_id (esta action exige 037)
        const has037Cols = Boolean((await tx.query<{ok:boolean}>(`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='inventory_movements' and column_name='lot_id') as ok`))[0]?.ok);
        if (has037Cols) {
          await tx.query(
            `insert into inventory_movements (clinic_id,item_id,type,quantity,unit_cost,reason,reference,notes,balance_before,balance_after,location_id,performed_by,source_module,lot_id,receipt_id)
             values ($1,$2,'entrada',$3,$4,$5,$6,$7,$8,$9,$10::uuid,$11::uuid,'compra',$12::uuid,$13::uuid)`,
            [clinicId, data.itemId, quantity, unitCost, 'Entrada por compra/NF', clean(data.documentNumber), clean(data.notes), balanceBefore, balanceAfter, locationId, userId, lotId, receiptId],
          );
        } else {
          await tx.query(
            `insert into inventory_movements (clinic_id,item_id,type,quantity,unit_cost,reason,reference,notes,balance_before,balance_after,location_id,performed_by,source_module)
             values ($1,$2,'entrada',$3,$4,$5,$6,$7,$8,$9,$10::uuid,$11::uuid,'compra')`,
            [clinicId, data.itemId, quantity, unitCost, 'Entrada por compra/NF', clean(data.documentNumber), clean(data.notes), balanceBefore, balanceAfter, locationId, userId],
          );
        }
      }

      await tx.query(`update inventory_items set quantity=$3, unit_cost=coalesce($4, unit_cost), supplier_id=coalesce($5::uuid, supplier_id), updated_by=$6::uuid, updated_at=now() where id=$1 and clinic_id=$2`, [data.itemId, clinicId, balanceAfter, unitCost, clean(data.supplierId), userId]);
    });
  } catch (error) { redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Entrada%20por%20compra%2FNF%20registrada.');
}


const consumptionSchema = z.object({
  itemId: z.string().uuid('Item inválido.'),
  quantity: z.string().trim().min(1, 'Quantidade é obrigatória.'),
  locationId: optionalUuid,
  lotId: optionalUuid,
  referenceType: z.enum(['appointment','patient','procedure','manual']).default('manual'),
  referenceId: z.string().trim().optional(),
  reason: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export async function createInventoryConsumptionAction(formData: FormData) {
  let userId: string; let clinicId: string;
  try { const a = await requireModulePermission('estoque', 'estoque:edit'); userId = a.user.id; clinicId = a.user.activeClinicId; }
  catch (error) { if (isRedirectError(error)) throw error; redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  const parsed = consumptionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(`/app/estoque?erro=${encodeURIComponent(parsed.error.issues[0]?.message ?? 'Dados inválidos.')}`);
  const data = parsed.data;
  try {
    const quantity = parseNumber(data.quantity);
    if (quantity <= 0) throw new ActionError('A quantidade deve ser maior que zero.');
    const locationId = clean(data.locationId);
    const lotId = clean(data.lotId);
    const refId = clean(data.referenceId);
    await withTenant({ userId, clinicId }, async (tx) => {
      const has036 = Boolean((await tx.query<{ok:boolean}>(`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='inventory_movements' and column_name='location_balance_before') as ok`))[0]?.ok);
      const hasLot = Boolean((await tx.query<{ok:boolean}>(`select exists(select 1 from information_schema.columns where table_schema='public' and table_name='inventory_movements' and column_name='lot_id') as ok`))[0]?.ok);
      if (lotId && !hasLot) throw new ActionError('Controle por lote indisponível (aplique 037).');
      if (locationId && !has036) throw new ActionError('Controle por local indisponível (aplique 036).');

      // valida referência (quando informada) sem acoplar: só confirma existência
      if (refId && data.referenceType === 'appointment') {
        const ok = await tx.query<{id:string}>(`select id from appointments where id=$1 and clinic_id=$2`, [refId, clinicId]);
        if (!ok[0]) throw new ActionError('Consulta/atendimento não encontrado.');
      }
      if (refId && data.referenceType === 'patient') {
        const ok = await tx.query<{id:string}>(`select id from patients where id=$1 and clinic_id=$2`, [refId, clinicId]);
        if (!ok[0]) throw new ActionError('Paciente não encontrado.');
      }

      const itemRows = await tx.query<{ quantity: number }>(`select quantity from inventory_items where id=$1 and clinic_id=$2 and deleted_at is null for update`, [data.itemId, clinicId]);
      const current = itemRows[0];
      if (!current) throw new ActionError('Item não encontrado.');

      let delta = -quantity;
      let locationBalanceBefore: number | null = null;
      let locationBalanceAfter: number | null = null;
      if (locationId) {
        const stockRows = await tx.query<{id:string; quantity:number}>(`select id, quantity from inventory_item_stocks where clinic_id=$1 and item_id=$2 and location_id=$3 for update`, [clinicId, data.itemId, locationId]);
        const curLoc = stockRows[0];
        const locQty = Number(curLoc?.quantity ?? 0);
        if (quantity > locQty) throw new ActionError('Quantidade insuficiente no local selecionado.');
        locationBalanceBefore = locQty;
        locationBalanceAfter = Number((locQty + delta).toFixed(3));
        if (curLoc) await tx.query(`update inventory_item_stocks set quantity=$4, updated_by=$5::uuid, updated_at=now() where id=$1 and clinic_id=$2 and location_id=$3`, [curLoc.id, clinicId, locationId, locationBalanceAfter, userId]);
        else await tx.query(`insert into inventory_item_stocks (clinic_id,item_id,location_id,quantity,updated_by) values ($1,$2,$3,$4,$5::uuid)`, [clinicId, data.itemId, locationId, locationBalanceAfter, userId]);
      } else {
        if (quantity > Number(current.quantity)) throw new ActionError('Quantidade insuficiente em estoque.');
      }

      if (lotId) {
        const lotRows = await tx.query<{id:string; quantity:number; item_id:string}>(`select id, quantity, item_id from inventory_lots where id=$1 and clinic_id=$2 for update`, [lotId, clinicId]);
        const lot = lotRows[0];
        if (!lot || lot.item_id !== data.itemId) throw new ActionError('Lote não encontrado para este item.');
        const lotAfter = Number((Number(lot.quantity) + delta).toFixed(3));
        if (lotAfter < 0) throw new ActionError('Quantidade insuficiente no lote selecionado.');
        await tx.query(`update inventory_lots set quantity=$3, updated_by=$4::uuid, updated_at=now() where id=$1 and clinic_id=$2`, [lotId, clinicId, lotAfter, userId]);
      }

      const balanceBefore = Number(current.quantity);
      const balanceAfter = Number((balanceBefore + delta).toFixed(3));
      if (balanceAfter < 0) throw new ActionError('O saldo não pode ficar negativo.');

      const reason = clean(data.reason) || 'Consumo clínico';
      const notes = clean(data.notes);
      const sourceModule = data.referenceType === 'appointment' ? 'consulta' : data.referenceType === 'patient' ? 'paciente' : data.referenceType === 'procedure' ? 'procedimento' : 'estoque';
      const sourceId = refId;

      if (has036 && hasLot) {
        await tx.query(`insert into inventory_movements (clinic_id,item_id,type,quantity,unit_cost,reason,reference,notes,balance_before,balance_after,location_id,location_balance_before,location_balance_after,performed_by,source_module,source_id,lot_id)
          values ($1,$2,'saida',$3,null,$4,$5,$6,$7,$8,$9::uuid,$10,$11,$12::uuid,$13,$14,$15::uuid)`,
          [clinicId, data.itemId, quantity, reason, sourceId, notes, balanceBefore, balanceAfter, locationId, locationBalanceBefore, locationBalanceAfter, userId, sourceModule, sourceId, lotId]);
      } else if (has036) {
        await tx.query(`insert into inventory_movements (clinic_id,item_id,type,quantity,unit_cost,reason,reference,notes,balance_before,balance_after,location_id,location_balance_before,location_balance_after,performed_by,source_module,source_id)
          values ($1,$2,'saida',$3,null,$4,$5,$6,$7,$8,$9::uuid,$10,$11,$12::uuid,$13,$14)`,
          [clinicId, data.itemId, quantity, reason, sourceId, notes, balanceBefore, balanceAfter, locationId, locationBalanceBefore, locationBalanceAfter, userId, sourceModule, sourceId]);
      } else if (hasLot) {
        await tx.query(`insert into inventory_movements (clinic_id,item_id,type,quantity,unit_cost,reason,reference,notes,balance_before,balance_after,location_id,performed_by,source_module,source_id,lot_id)
          values ($1,$2,'saida',$3,null,$4,$5,$6,$7,$8,$9::uuid,$10::uuid,$11,$12,$13::uuid)`,
          [clinicId, data.itemId, quantity, reason, sourceId, notes, balanceBefore, balanceAfter, locationId, userId, sourceModule, sourceId, lotId]);
      } else {
        await tx.query(`insert into inventory_movements (clinic_id,item_id,type,quantity,unit_cost,reason,reference,notes,balance_before,balance_after,location_id,performed_by,source_module,source_id)
          values ($1,$2,'saida',$3,null,$4,$5,$6,$7,$8,$9::uuid,$10::uuid,$11,$12)`,
          [clinicId, data.itemId, quantity, reason, sourceId, notes, balanceBefore, balanceAfter, locationId, userId, sourceModule, sourceId]);
      }

      await tx.query(`update inventory_items set quantity=$3, updated_by=$4::uuid, updated_at=now() where id=$1 and clinic_id=$2`, [data.itemId, clinicId, balanceAfter, userId]);
    });
  } catch (error) { redirect(`/app/estoque?erro=${encodeURIComponent(errorMessage(error))}`); }
  revalidatePath('/app/estoque');
  redirect('/app/estoque?msg=Consumo%20cl%C3%ADnico%20registrado.');
}
