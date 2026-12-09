'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import { assertClinicReference, normalizeMoneyInput, parseIsoDateStrict } from '@/lib/clinic/financeiro';

function clean(v: FormDataEntryValue | null) { const s = String(v ?? '').trim(); return s || null; }
function back(msg?: string, erro?: string) {
  const q = new URLSearchParams();
  if (msg) q.set('msg', msg); if (erro) q.set('erro', erro);
  const s = q.toString(); redirect(`/app/financeiro${s ? `?${s}` : ''}`);
}

export async function createBankAccountAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const name = clean(formData.get('name'));
  if (!name) back(undefined, 'Nome da conta bancária é obrigatório.');
  const opening = Math.round((Number(String(formData.get('openingBalance') ?? '0').replace(/\./g,'').replace(',','.')) || 0) * 100) / 100;
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const unitId = await assertClinicReference(tx, access.user.activeClinicId, 'clinic_units', clean(formData.get('unitId')), 'Unidade');
      await tx.query(
        `insert into bank_accounts (clinic_id, unit_id, name, bank_name, agency, account_number, account_type, opening_balance, current_balance, created_by)
         values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$8,$9::uuid)
         on conflict (clinic_id, name) do update set bank_name=excluded.bank_name, agency=excluded.agency, account_number=excluded.account_number, account_type=excluded.account_type, is_active=true, updated_at=now()`,
        [access.user.activeClinicId, unitId, name, clean(formData.get('bankName')), clean(formData.get('agency')), clean(formData.get('accountNumber')), clean(formData.get('accountType')) || 'corrente', opening, access.user.id]
      );
    });
    revalidatePath('/app/financeiro'); back('Conta bancária salva.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

async function applyBalance(tx: any, clinicId: string, accountId: string, delta: number) {
  await tx.query(`update bank_accounts set current_balance = current_balance + $3, updated_at=now() where id=$1 and clinic_id=$2`, [accountId, clinicId, delta]);
}

export async function createBankTransactionAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const accountId = String(formData.get('bankAccountId') ?? '');
  const type = String(formData.get('type') ?? '');
  if (!isUuid(accountId)) back(undefined, 'Conta bancária inválida.');
  if (!['credito','debito'].includes(type)) back(undefined, 'Tipo inválido.');
  const amount = normalizeMoneyInput(String(formData.get('amount') ?? '0'));
  const occurredAt = parseIsoDateStrict(String(formData.get('occurredAt') ?? ''), 'Data');
  const description = String(formData.get('description') ?? '').trim();
  if (description.length < 2) back(undefined, 'Descrição obrigatória.');
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const acc = await tx.query<{id:string}>(`select id from bank_accounts where id=$1 and clinic_id=$2 limit 1`, [accountId, access.user.activeClinicId]);
      if (!acc[0]) throw new ActionError('Conta bancária não encontrada.');
      await tx.query(
        `insert into bank_transactions (clinic_id, bank_account_id, type, amount, occurred_at, description, document_number, counterpart_name, origin_type, notes, created_by)
         values ($1,$2,$3,$4,$5::date,$6,$7,$8,'manual',$9,$10::uuid)`,
        [access.user.activeClinicId, accountId, type, amount, occurredAt, description, clean(formData.get('documentNumber')), clean(formData.get('counterpartName')), clean(formData.get('notes')), access.user.id]
      );
      await applyBalance(tx, access.user.activeClinicId, accountId, type === 'credito' ? amount : -amount);
    });
    revalidatePath('/app/financeiro'); back('Movimento bancário registrado.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function createBankTransferAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const fromId = String(formData.get('fromAccountId') ?? '');
  const toId = String(formData.get('toAccountId') ?? '');
  if (!isUuid(fromId) || !isUuid(toId)) back(undefined, 'Conta inválida.');
  if (fromId === toId) back(undefined, 'Contas de origem e destino devem ser diferentes.');
  const amount = normalizeMoneyInput(String(formData.get('amount') ?? '0'));
  const date = parseIsoDateStrict(String(formData.get('transferDate') ?? ''), 'Data da transferência');
  const description = clean(formData.get('description')) || 'Transferência entre contas';
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const accs = await tx.query<{id:string}>(`select id from bank_accounts where clinic_id=$1 and id in ($2,$3)`, [access.user.activeClinicId, fromId, toId]);
      if (accs.length < 2) throw new ActionError('Contas não encontradas.');
      const tr = await tx.query<{id:string}>(`insert into bank_transfers (clinic_id, from_account_id, to_account_id, amount, transfer_date, description, created_by) values ($1,$2,$3,$4,$5::date,$6,$7::uuid) returning id`,
        [access.user.activeClinicId, fromId, toId, amount, date, description, access.user.id]);
      const transferId = tr[0].id;
      await tx.query(`insert into bank_transactions (clinic_id, bank_account_id, type, amount, occurred_at, description, origin_type, transfer_id, created_by) values ($1,$2,'debito',$3,$4::date,$5,'transferencia',$6,$7::uuid)`,
        [access.user.activeClinicId, fromId, amount, date, `Transferência enviada: ${description}`, transferId, access.user.id]);
      await tx.query(`insert into bank_transactions (clinic_id, bank_account_id, type, amount, occurred_at, description, origin_type, transfer_id, created_by) values ($1,$2,'credito',$3,$4::date,$5,'transferencia',$6,$7::uuid)`,
        [access.user.activeClinicId, toId, amount, date, `Transferência recebida: ${description}`, transferId, access.user.id]);
      await applyBalance(tx, access.user.activeClinicId, fromId, -amount);
      await applyBalance(tx, access.user.activeClinicId, toId, amount);
    });
    revalidatePath('/app/financeiro'); back('Transferência realizada.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function reconcileBankTransactionAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const bankTxId = String(formData.get('bankTransactionId') ?? '');
  const financialId = clean(formData.get('financialTransactionId'));
  if (!isUuid(bankTxId)) back(undefined, 'Movimento bancário inválido.');
  if (financialId && !isUuid(financialId)) back(undefined, 'Lançamento financeiro inválido.');
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      if (financialId) {
        const fin = await tx.query<{id:string}>(`select id from financial_transactions where id=$1 and clinic_id=$2 limit 1`, [financialId, access.user.activeClinicId]);
        if (!fin[0]) throw new ActionError('Lançamento financeiro não encontrado.');
      }
      const rows = await tx.query<{id:string}>(`update bank_transactions set financial_transaction_id=$3::uuid, reconciled_at=case when $3::uuid is null then null else now() end, reconciled_by=case when $3::uuid is null then null else $4::uuid end, updated_at=now() where id=$1 and clinic_id=$2 returning id`,
        [bankTxId, access.user.activeClinicId, financialId, access.user.id]);
      if (!rows[0]) throw new ActionError('Movimento bancário não encontrado.');
    });
    revalidatePath('/app/financeiro'); back(financialId ? 'Conciliação registrada.' : 'Conciliação removida.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}
