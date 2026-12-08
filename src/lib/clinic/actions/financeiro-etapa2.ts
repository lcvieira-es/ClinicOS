'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction, requireModulePermission } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import { assertClinicReference, normalizeMoneyInput, parseIsoDateStrict } from '@/lib/clinic/financeiro';

function clean(v: FormDataEntryValue | null) { const s = String(v ?? '').trim(); return s || null; }
function back(msg?: string, erro?: string) {
  const q = new URLSearchParams();
  if (msg) q.set('msg', msg);
  if (erro) q.set('erro', erro);
  const s = q.toString();
  redirect(`/app/financeiro${s ? `?${s}` : ''}`);
}

export async function createSupplierAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const name = clean(formData.get('name'));
  if (!name || name.length < 2) back(undefined, 'Nome do fornecedor obrigatório.');
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, (tx) =>
      tx.query(`insert into financial_suppliers (clinic_id, name, document, email, phone, notes, created_by) values ($1,$2,$3,$4,$5,$6,$7)
                on conflict (clinic_id, name) do update set document=excluded.document, email=excluded.email, phone=excluded.phone, notes=excluded.notes, is_active=true, updated_at=now()`,
        [access.user.activeClinicId, name, clean(formData.get('document')), clean(formData.get('email')), clean(formData.get('phone')), clean(formData.get('notes')), access.user.id]),
    );
    revalidatePath('/app/financeiro');
    back('Fornecedor salvo.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function createInstallmentsAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const type = String(formData.get('type') ?? 'receita');
  const description = String(formData.get('description') ?? '').trim();
  const totalAmount = normalizeMoneyInput(String(formData.get('totalAmount') ?? '0'));
  const count = Math.max(1, Math.min(120, Number(formData.get('installments') ?? '1')));
  const firstDue = parseIsoDateStrict(String(formData.get('firstDueDate') ?? ''), 'Primeiro vencimento');
  const competence = parseIsoDateStrict(String(formData.get('competenceDate') ?? firstDue) || firstDue, 'Competência');
  if (!['receita','despesa'].includes(type)) back(undefined, 'Tipo inválido.');
  if (description.length < 2) back(undefined, 'Descrição obrigatória.');
  const amountEach = Math.round((totalAmount / count) * 100) / 100;
  const remainder = Math.round((totalAmount - amountEach * count) * 100) / 100;
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const categoryId = await assertClinicReference(tx, access.user.activeClinicId, 'financial_categories', clean(formData.get('categoryId')), 'Categoria');
      const patientId = await assertClinicReference(tx, access.user.activeClinicId, 'patients', clean(formData.get('patientId')), 'Paciente');
      const professionalId = await assertClinicReference(tx, access.user.activeClinicId, 'professionals', clean(formData.get('professionalId')), 'Profissional');
      const unitId = await assertClinicReference(tx, access.user.activeClinicId, 'clinic_units', clean(formData.get('unitId')), 'Unidade');
      const supplierName = clean(formData.get('supplierName'));
      const documentNumber = clean(formData.get('documentNumber'));
      // cria lançamento pai + parcelas
      const parentRows = await tx.query<{ id: string }>(
        `insert into financial_transactions (clinic_id, unit_id, category_id, type, description, amount, due_date, competence_date, status, patient_id, professional_id, notes, created_by, updated_by, origin_type, supplier_name, document_number, installment_total)
         values ($1,$2::uuid,$3::uuid,$4::transaction_type,$5,$6,$7::date,$8::date,'pendente',$9::uuid,$10::uuid,$11,$12::uuid,$12::uuid,'manual',$13,$14,$15) returning id`,
        [access.user.activeClinicId, unitId, categoryId, type, description, totalAmount, firstDue, competence, patientId, professionalId, clean(formData.get('notes')), access.user.id, supplierName, documentNumber, count]
      );
      const parentId = parentRows[0].id;
      for (let i = 0; i < count; i++) {
        const due = new Date(firstDue + 'T00:00:00Z');
        due.setUTCMonth(due.getUTCMonth() + i);
        const dueStr = due.toISOString().slice(0, 10);
        const amt = i === count - 1 ? Math.round((amountEach + remainder) * 100) / 100 : amountEach;
        await tx.query(
          `insert into financial_transactions (clinic_id, unit_id, category_id, type, description, amount, due_date, competence_date, status, patient_id, professional_id, notes, created_by, updated_by, origin_type, supplier_name, document_number, parent_transaction_id, installment_number, installment_total)
           values ($1,$2::uuid,$3::uuid,$4::transaction_type,$5,$6,$7::date,$8::date,'pendente',$9::uuid,$10::uuid,$11,$12::uuid,$12::uuid,'manual',$13,$14,$15::uuid,$16,$17)`,
          [access.user.activeClinicId, unitId, categoryId, type, `${description} (${i + 1}/${count})`, amt, dueStr, competence, patientId, professionalId, clean(formData.get('notes')), access.user.id, supplierName, documentNumber, parentId, i + 1, count]
        );
      }
      // marca pai como cancelado lógico? Não: manter como agrupador. Melhor: deixar como "pendente" apenas informativo zero-saldo? 
      // Para evitar dupla contagem no resumo, marcamos pai como cancelado tipo agrupador.
      await tx.query(`update financial_transactions set status='cancelado', cancel_type='cancelamento', cancel_reason='Lançamento pai de parcelamento (agrupador)', cancelled_at=now(), cancelled_by=$3::uuid, updated_by=$3::uuid, updated_at=now() where id=$1 and clinic_id=$2`, [parentId, access.user.activeClinicId, access.user.id]);
    });
    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    back(`Parcelamento criado (${count} parcela(s)).`);
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function registerPaymentAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const transactionId = String(formData.get('transactionId') ?? '');
  if (!isUuid(transactionId)) back(undefined, 'Lançamento inválido.');
  const amount = normalizeMoneyInput(String(formData.get('amount') ?? '0'));
  const paidAt = parseIsoDateStrict(String(formData.get('paidAt') ?? ''), 'Data do pagamento');
  const method = clean(formData.get('paymentMethod')) as any;
  const notes = clean(formData.get('notes'));
  const idempotencyKey = clean(formData.get('idempotencyKey'));
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<any>(`select id, amount::numeric as amount, paid_amount::numeric as paid_amount, discount_amount::numeric as discount_amount, interest_amount::numeric as interest_amount, penalty_amount::numeric as penalty_amount, status::text as status from financial_transactions where id=$1 and clinic_id=$2 for update`, [transactionId, access.user.activeClinicId]);
      const t = rows[0];
      if (!t) throw new ActionError('Lançamento não encontrado.');
      if (!['pendente','atrasado','pago'].includes(t.status)) throw new ActionError('Lançamento não permite liquidação.');
      if (t.status === 'pago') throw new ActionError('Lançamento já está totalmente liquidado.');
      const dueTotal = Number(t.amount) - Number(t.discount_amount) + Number(t.interest_amount) + Number(t.penalty_amount);
      const remaining = Math.round((dueTotal - Number(t.paid_amount)) * 100) / 100;
      if (amount > remaining + 0.001) throw new ActionError(`Valor maior que saldo em aberto (R$ ${remaining.toFixed(2)}).`);

      if (idempotencyKey) {
        const existing = await tx.query<{id:string}>(`select id from financial_payments where clinic_id=$1 and idempotency_key=$2 limit 1`, [access.user.activeClinicId, idempotencyKey]);
        if (existing[0]) return;
      }
      await tx.query(
        `insert into financial_payments (clinic_id, transaction_id, amount, paid_at, payment_method, notes, idempotency_key, created_by)
         values ($1,$2,$3,$4::date,$5::payment_method,$6,$7,$8::uuid)`,
        [access.user.activeClinicId, transactionId, amount, paidAt, method, notes, idempotencyKey, access.user.id]
      );
      const newPaid = Math.round((Number(t.paid_amount) + amount) * 100) / 100;
      const newStatus = newPaid + 0.001 >= dueTotal ? 'pago' : t.status;
      await tx.query(
        `update financial_transactions set paid_amount=$3, status=$4::transaction_status, paid_at = case when $4='pago' then $5::date else paid_at end, updated_by=$6::uuid, updated_at=now() where id=$1 and clinic_id=$2`,
        [transactionId, access.user.activeClinicId, newPaid, newStatus, paidAt, access.user.id]
      );
    });
    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    back('Pagamento registrado.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function openCashSessionAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const name = clean(formData.get('name')) ?? `Caixa ${new Date().toLocaleDateString('pt-BR')}`;
  const openingAmount = Math.max(0, Number(String(formData.get('openingAmount') ?? '0').replace(',', '.')) || 0);
  const unitId = clean(formData.get('unitId'));
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const unit = await assertClinicReference(tx, access.user.activeClinicId, 'clinic_units', unitId, 'Unidade');
      await tx.query(`insert into cash_sessions (clinic_id, unit_id, name, opening_amount, opened_by, notes) values ($1,$2::uuid,$3,$4,$5::uuid,$6)`,
        [access.user.activeClinicId, unit, name, openingAmount, access.user.id, clean(formData.get('notes'))]);
    });
    revalidatePath('/app/financeiro');
    back('Caixa aberto.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function closeCashSessionAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const sessionId = String(formData.get('sessionId') ?? '');
  if (!isUuid(sessionId)) back(undefined, 'Sessão de caixa inválida.');
  const closingAmount = Math.max(0, Number(String(formData.get('closingAmount') ?? '0').replace(',', '.')) || 0);
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{id:string}>(`update cash_sessions set status='fechado', closing_amount=$3, closed_at=now(), closed_by=$4::uuid, updated_at=now() where id=$1 and clinic_id=$2 and status='aberto' returning id`, [sessionId, access.user.activeClinicId, closingAmount, access.user.id]);
      if (!rows[0]) throw new ActionError('Caixa não encontrado ou já fechado.');
    });
    revalidatePath('/app/financeiro');
    back('Caixa fechado.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function addCashMovementAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const sessionId = String(formData.get('sessionId') ?? '');
  if (!isUuid(sessionId)) back(undefined, 'Sessão de caixa inválida.');
  const type = String(formData.get('type') ?? '');
  if (!['suprimento','sangria','entrada','saida'].includes(type)) back(undefined, 'Tipo inválido.');
  const amount = normalizeMoneyInput(String(formData.get('amount') ?? '0'));
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const s = await tx.query<{id:string}>(`select id from cash_sessions where id=$1 and clinic_id=$2 and status='aberto' limit 1`, [sessionId, access.user.activeClinicId]);
      if (!s[0]) throw new ActionError('Caixa não está aberto.');
      await tx.query(`insert into cash_movements (clinic_id, session_id, type, amount, payment_method, description, created_by) values ($1,$2,$3,$4,$5::payment_method,$6,$7::uuid)`,
        [access.user.activeClinicId, sessionId, type, amount, clean(formData.get('paymentMethod')), clean(formData.get('description')), access.user.id]);
    });
    revalidatePath('/app/financeiro');
    back('Movimento de caixa registrado.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}
