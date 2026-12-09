'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireModulePermission } from '@/lib/clinic/module-guard';
import { errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import {
  closeInventoryCycle,
  countInventoryItem,
  startInventoryCycle,
} from '@/lib/clinic/estoque-fase6';

function clean(v: FormDataEntryValue | null) {
  const s = String(v ?? '').trim();
  return s || null;
}

function back(msg?: string, erro?: string) {
  const q = new URLSearchParams();
  if (msg) q.set('msg', msg);
  if (erro) q.set('erro', erro);
  const s = q.toString();
  redirect(`/app/estoque/inventarios${s ? `?${s}` : ''}`);
}

export async function startInventoryCycleAction(formData: FormData) {
  const access = await requireModulePermission('estoque', 'estoque:create');
  const unitId = clean(formData.get('unitId'));
  const notes = clean(formData.get('notes'));

  try {
    const cycleId = await startInventoryCycle(access.user.id, access.user.activeClinicId, { unitId, notes });
    revalidatePath('/app/estoque/inventarios');
    redirect(`/app/estoque/inventarios/${cycleId}?msg=${encodeURIComponent('Inventário aberto.')}`);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back(undefined, errorMessage(e));
  }
}

export async function countInventoryItemAction(formData: FormData) {
  const access = await requireModulePermission('estoque', 'estoque:edit');
  const cycleId = String(formData.get('cycleId') ?? '');
  const itemId = String(formData.get('itemId') ?? '');
  const countedQty = Number(String(formData.get('countedQty') ?? '0').replace(',', '.'));
  if (!isUuid(cycleId)) back(undefined, 'Ciclo inválido.');
  if (!isUuid(itemId)) back(undefined, 'Item inválido.');
  if (!(countedQty > 0)) back(undefined, 'Quantidade informada inválida.');

  try {
    const count = await countInventoryItem(access.user.id, access.user.activeClinicId, cycleId, itemId, countedQty);
    revalidatePath(`/app/estoque/inventarios/${cycleId}`);
    back(`Contagem registrada (dif. ${count.difference}).`);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back(undefined, errorMessage(e));
  }
}

export async function closeInventoryCycleAction(formData: FormData) {
  const access = await requireModulePermission('estoque', 'estoque:edit');
  const cycleId = String(formData.get('cycleId') ?? '');
  if (!isUuid(cycleId)) back(undefined, 'Ciclo inválido.');

  try {
    const result = await closeInventoryCycle(access.user.id, access.user.activeClinicId, cycleId);
    revalidatePath('/app/estoque/inventarios');
    revalidatePath(`/app/estoque/inventarios/${cycleId}`);
    back(`Ciclo fechado (${result.adjusted} ajuste(s) gerado(s)).`);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back(undefined, errorMessage(e));
  }
}
