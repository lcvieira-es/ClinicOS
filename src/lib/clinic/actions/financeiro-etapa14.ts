'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import { canReverseTransaction, normalizeMoneyInput, parseIsoDateStrict } from '@/lib/clinic/financeiro';
import { generateRecurringNow } from '@/lib/clinic/financeiro-etapa14';

const PAYMENT_METHODS = ['particular', 'pix', 'dinheiro', 'cartao_credito', 'cartao_debito', 'boleto', 'convenio', 'transferencia', 'outro'];

function formStr(fd: FormData, key: string): string {
  return String(fd.get(key) ?? '');
}

function backRecorrencias(params: { erro?: string; msg?: string }): string {
  const q = new URLSearchParams();
  if (params.erro) q.set('erro', params.erro);
  if (params.msg) q.set('msg', params.msg);
  const s = q.toString();
  return s ? `/app/financeiro/recorrencias?${s}` : '/app/financeiro/recorrencias';
}

function backFinanceiro(params: { erro?: string; msg?: string }): string {
  const q = new URLSearchParams();
  if (params.erro) q.set('erro', params.erro);
  if (params.msg) q.set('msg', params.msg);
  const s = q.toString();
  return s ? `/app/financeiro?${s}` : '/app/financeiro';
}

function clean(value: FormDataEntryValue | null): string | null {
  const trimmed = String(value ?? '').trim();
  return trimmed ? trimmed : null;
}

interface RuleFormData {
  type: 'receita' | 'despesa';
  description: string;
  amount: number;
  dayOfMonth: number;
  startDate: string;
  endDate: string | null;
  categoryId: string | null;
  unitId: string | null;
  professionalId: string | null;
  paymentMethod: string | null;
  supplierName: string | null;
  notes: string | null;
}

function parseRuleForm(formData: FormData): RuleFormData {
  const type = formStr(formData, 'type');
  if (type !== 'receita' && type !== 'despesa') throw new ActionError('Tipo inválido (receita ou despesa).');

  const description = formStr(formData, 'description').trim();
  if (description.length < 2) throw new ActionError('Descrição obrigatória (mín. 2 caracteres).');
  if (description.length > 300) throw new ActionError('Descrição muito longa.');

  const amount = normalizeMoneyInput(formStr(formData, 'amount'));

  const dayOfMonth = Number(formStr(formData, 'dayOfMonth'));
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
    throw new ActionError('Dia do mês deve ser um número entre 1 e 31.');
  }

  const startDate = parseIsoDateStrict(formStr(formData, 'startDate'), 'Data de início');
  const endDateRaw = formStr(formData, 'endDate').trim();
  const endDate = endDateRaw ? parseIsoDateStrict(endDateRaw, 'Data de término') : null;
  if (endDate && endDate < startDate) throw new ActionError('Data de término não pode ser anterior ao início.');

  const paymentMethodRaw = formStr(formData, 'paymentMethod').trim();
  const paymentMethod = paymentMethodRaw && PAYMENT_METHODS.includes(paymentMethodRaw) ? paymentMethodRaw : null;

  const uuidField = (key: string): string | null => {
    const v = formStr(formData, key).trim();
    return v && isUuid(v) ? v : null;
  };

  return {
    type,
    description,
    amount,
    dayOfMonth,
    startDate,
    endDate,
    categoryId: uuidField('categoryId'),
    unitId: uuidField('unitId'),
    professionalId: uuidField('professionalId'),
    paymentMethod,
    supplierName: clean(formData.get('supplierName')),
    notes: clean(formData.get('notes')),
  };
}

const RULE_INSERT_SQL = `insert into financial_recurring_rules
     (clinic_id, unit_id, category_id, type, description, amount, day_of_month, payment_method,
      supplier_name, professional_id, start_date, end_date, notes, created_by, updated_by)
   values
     ($1, $2::uuid, $3::uuid, $4::transaction_type, $5, $6, $7, $8::payment_method,
      $9, $10::uuid, $11::date, $12::date, $13, $14::uuid, $14::uuid)
   returning id`;

const RULE_SET_SQL = `unit_id = $2::uuid,
        category_id = $3::uuid,
        type = $4::transaction_type,
        description = $5,
        amount = $6,
        day_of_month = $7,
        payment_method = $8::payment_method,
        supplier_name = $9,
        professional_id = $10::uuid,
        start_date = $11::date,
        end_date = $12::date,
        notes = $13,
        updated_by = $14::uuid,
        updated_at = now()`;

function ruleParams(access: { user: { id: string; activeClinicId: string } }, data: RuleFormData): unknown[] {
  return [
    access.user.activeClinicId,
    data.unitId,
    data.categoryId,
    data.type,
    data.description,
    data.amount,
    data.dayOfMonth,
    data.paymentMethod,
    data.supplierName,
    data.professionalId,
    data.startDate,
    data.endDate,
    data.notes,
    access.user.id,
  ];
}

export async function createRecurringRuleAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro/recorrencias');
  try {
    const data = parseRuleForm(formData);
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(RULE_INSERT_SQL, ruleParams(access, data));
      if (!rows[0]) throw new ActionError('Não foi possível criar a regra.');
    });
    revalidatePath('/app/financeiro/recorrencias');
    redirect(backRecorrencias({ msg: 'Regra de recorrência criada.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(backRecorrencias({ erro: errorMessage(error) }));
  }
}

export async function updateRecurringRuleAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro/recorrencias');
  const ruleId = formStr(formData, 'ruleId');
  if (!isUuid(ruleId)) redirect(backRecorrencias({ erro: 'Regra inválida.' }));
  try {
    const data = parseRuleForm(formData);
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(
        `update financial_recurring_rules
            set ${RULE_SET_SQL}
          where id = $1 and clinic_id = $15 and deleted_at is null
          returning id`,
        [ruleId, ...ruleParams(access, data).slice(1), access.user.activeClinicId],
      );
      if (!rows[0]) throw new ActionError('Regra não encontrada (ou alterada por outro usuário).');
    });
    revalidatePath('/app/financeiro/recorrencias');
    redirect(backRecorrencias({ msg: 'Regra atualizada.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(backRecorrencias({ erro: errorMessage(error) }));
  }
}

export async function toggleRecurringRuleAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro/recorrencias');
  const ruleId = formStr(formData, 'ruleId');
  if (!isUuid(ruleId)) redirect(backRecorrencias({ erro: 'Regra inválida.' }));
  try {
    const active = await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ active: boolean }>(
        `update financial_recurring_rules
            set active = not active,
                updated_by = $3::uuid,
                updated_at = now()
          where id = $1 and clinic_id = $2 and deleted_at is null
          returning active`,
        [ruleId, access.user.activeClinicId, access.user.id],
      );
      if (!rows[0]) throw new ActionError('Regra não encontrada.');
      return rows[0].active;
    });
    redirect(backRecorrencias({ msg: active ? 'Regra ativada.' : 'Regra pausada.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(backRecorrencias({ erro: errorMessage(error) }));
  }
}

export async function deleteRecurringRuleAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:delete', '/app/financeiro/recorrencias');
  const ruleId = formStr(formData, 'ruleId');
  if (!isUuid(ruleId)) redirect(backRecorrencias({ erro: 'Regra inválida.' }));
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(
        `update financial_recurring_rules
            set deleted_at = now(),
                active = false,
                updated_by = $3::uuid,
                updated_at = now()
          where id = $1 and clinic_id = $2 and deleted_at is null
          returning id`,
        [ruleId, access.user.activeClinicId, access.user.id],
      );
      if (!rows[0]) throw new ActionError('Regra não encontrada.');
    });
    revalidatePath('/app/financeiro/recorrencias');
    redirect(backRecorrencias({ msg: 'Regra excluída (lançamentos já gerados permanecem).' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(backRecorrencias({ erro: errorMessage(error) }));
  }
}

/** Geração sob demanda — o cron diário faz a mesma coisa às 03:30. */
export async function generateRecurringAction() {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro/recorrencias');
  try {
    const result = await generateRecurringNow(access.user.id, access.user.activeClinicId);
    revalidatePath('/app/financeiro/recorrencias');
    revalidatePath('/app/financeiro');
    const msg =
      result.created > 0
        ? `Geração concluída: ${result.created} lançamento(s) criado(s) em ${result.rules} regra(s).`
        : `Nada a gerar: ${result.rules} regra(s) verificada(s), nenhuma pendência nova.`;
    redirect(backRecorrencias({ msg }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(backRecorrencias({ erro: errorMessage(error) }));
  }
}

/**
 * Nota de crédito: documento numerado por clínica que cancela um lançamento
 * pago com um lançamento compensatório rastreável (mesma mecânica do estorno).
 */
export async function issueCreditNoteAction(formData: FormData) {
  const transactionId = formStr(formData, 'transactionId');
  const reason = formStr(formData, 'reason').trim();
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');

  if (!isUuid(transactionId)) redirect(backFinanceiro({ erro: 'Lançamento inválido.' }));
  if (reason.length < 3) redirect(backFinanceiro({ erro: 'Informe uma justificativa para a nota de crédito (mín. 3 caracteres).' }));

  try {
    let noteNumber = 0;
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      // Serializa a numeração por clínica (evita corrida entre emissões).
      await tx.query(`select 1 from clinics where id = $1 for update`, [access.user.activeClinicId]);

      const rows = await tx.query<any>(
        `select id, type::text as type, description, amount::text as amount, due_date::text as due_date,
                competence_date::text as competence_date, status::text as status, payment_method::text as payment_method,
                category_id::text as category_id, patient_id::text as patient_id, professional_id::text as professional_id,
                unit_id::text as unit_id, notes, origin_type, origin_id::text as origin_id,
                reversal_of_id::text as reversal_of_id, reversed_by_id::text as reversed_by_id
           from financial_transactions
          where id = $1 and clinic_id = $2
          for update`,
        [transactionId, access.user.activeClinicId],
      );
      const original = rows[0];
      if (!original) throw new ActionError('Lançamento não encontrado ou sem permissão.');
      if (!canReverseTransaction({ status: original.status, reversed_by_id: original.reversed_by_id, cancel_type: null })) {
        throw new ActionError('Somente lançamentos pagos e não estornados podem receber nota de crédito.');
      }
      if (original.reversal_of_id) {
        throw new ActionError('Lançamentos compensatórios não podem receber nota de crédito.');
      }

      const numRows = await tx.query<{ next: number }>(
        `select coalesce(max(note_number), 0) + 1 as next
           from financial_credit_notes
          where clinic_id = $1`,
        [access.user.activeClinicId],
      );
      noteNumber = Number(numRows[0]?.next ?? 1);

      const reversal = await tx.query<{ id: string }>(
        `insert into financial_transactions
           (clinic_id, unit_id, category_id, type, description, amount, due_date, competence_date,
            status, payment_method, patient_id, professional_id, notes, created_by, updated_by,
            origin_type, origin_id, reversal_of_id, paid_at, cancelled_at, cancelled_by, cancel_reason, cancel_type)
         values
           ($1, $2::uuid, $3::uuid, $4::transaction_type, $5, $6, $7::date, $8::date,
            'pago', $9::payment_method, $10::uuid, $11::uuid, $12, $13::uuid, $13::uuid,
            $14, $15::uuid, $16::uuid, current_date, now(), $13::uuid, $17, 'nota_credito')
         returning id`,
        [
          access.user.activeClinicId,
          original.unit_id || null,
          original.category_id || null,
          original.type,
          `Nota de crédito nº ${noteNumber}: ${original.description}`,
          original.amount,
          original.due_date,
          original.competence_date || original.due_date,
          original.payment_method || null,
          original.patient_id || null,
          original.professional_id || null,
          `Nota de crédito do lançamento ${original.id}. Motivo: ${reason}${original.notes ? ` | Obs. original: ${original.notes}` : ''}`,
          access.user.id,
          original.origin_type || 'manual',
          original.origin_id || null,
          original.id,
          reason,
        ],
      );
      const reversalId = reversal[0]?.id;
      if (!reversalId) throw new ActionError('Não foi possível criar o lançamento compensatório.');

      const updated = await tx.query<{ id: string }>(
        `update financial_transactions
            set status = 'cancelado',
                cancelled_at = now(),
                cancelled_by = $3::uuid,
                cancel_reason = $4,
                cancel_type = 'nota_credito',
                reversed_by_id = $5::uuid,
                updated_by = $3::uuid,
                updated_at = now()
          where id = $1 and clinic_id = $2 and status = 'pago' and reversed_by_id is null
        returning id`,
        [transactionId, access.user.activeClinicId, access.user.id, reason, reversalId],
      );
      if (!updated[0]) throw new ActionError('Nota de crédito não aplicada (estado alterado ou sem permissão).');

      await tx.query(
        `insert into financial_credit_notes
           (clinic_id, note_number, transaction_id, reversal_id, type, amount, reason, patient_id, professional_id, issued_by)
         values ($1, $2, $3::uuid, $4::uuid, 'nota_credito', $5, $6, $7::uuid, $8::uuid, $9::uuid)`,
        [
          access.user.activeClinicId,
          noteNumber,
          transactionId,
          reversalId,
          original.amount,
          reason,
          original.patient_id || null,
          original.professional_id || null,
          access.user.id,
        ],
      );
    });

    revalidatePath('/app/financeiro');
    revalidatePath('/app/financeiro/relatorios');
    revalidatePath('/app/painel');
    redirect(backFinanceiro({ msg: `Nota de crédito nº ${noteNumber} emitida.` }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(backFinanceiro({ erro: errorMessage(error) }));
  }
}
