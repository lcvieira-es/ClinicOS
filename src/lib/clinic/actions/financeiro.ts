'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { guardAction, requireModulePermission } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import {
  ActionError,
  errorMessage,
  isRedirectError,
  isUuid,
} from '@/lib/clinic/validation';
import {
  assertClinicReference,
  canCancelTransaction,
  canEditTransaction,
  canReverseTransaction,
  canSettleTransaction,
  normalizeMoneyInput,
  normalizeOriginType,
  parseIsoDateStrict,
} from '@/lib/clinic/financeiro';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_OPT = z.string().trim().regex(UUID_RE, 'Identificador inválido.').or(z.literal('')).optional();

const baseSchema = z.object({
  type: z.enum(['receita', 'despesa']),
  description: z.string().trim().min(2, 'Descrição obrigatória.').max(300, 'Descrição muito longa.'),
  amount: z.string().trim().min(1, 'Valor obrigatório.'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de vencimento inválida.'),
  competenceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data de competência inválida.').optional().or(z.literal('')),
  categoryId: UUID_OPT,
  paymentMethod: z.enum(['particular', 'pix', 'dinheiro', 'cartao_credito', 'cartao_debito', 'boleto', 'convenio', 'transferencia', 'outro']).optional().or(z.literal('')),
  patientId: UUID_OPT,
  professionalId: UUID_OPT,
  unitId: UUID_OPT,
  notes: z.string().trim().max(2000, 'Observações muito longas.').optional(),
  originType: z.enum(['manual', 'consulta', 'procedimento', 'convenio', 'estoque', 'contrato', 'integracao_externa']).optional(),
  originId: UUID_OPT,
  idempotencyKey: z.string().trim().max(120).optional(),
});

function clean(value: string | undefined | null): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed : null;
}

function back(params: { erro?: string; msg?: string; edit?: string }): string {
  const q = new URLSearchParams();
  if (params.edit) q.set('edit', params.edit);
  if (params.erro) q.set('erro', params.erro);
  if (params.msg) q.set('msg', params.msg);
  const s = q.toString();
  return s ? `/app/financeiro?${s}` : '/app/financeiro';
}

async function ensureFinanceAccess(permission: 'financeiro:create' | 'financeiro:edit' | 'financeiro:delete') {
  try {
    return await requireModulePermission('financeiro', permission);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(`/app/financeiro?erro=${encodeURIComponent(errorMessage(error))}`);
  }
}

function formStr(fd: FormData, key: string): string {
  return String(fd.get(key) ?? '');
}

export async function createTransactionAction(formData: FormData) {
  const access = await ensureFinanceAccess('financeiro:create');
  const parsed = baseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    redirect(back({ erro: parsed.error.issues[0]?.message ?? 'Dados inválidos.' }));
  }
  const data = parsed.data;

  let amount: number;
  let dueDate: string;
  let competenceDate: string;
  try {
    amount = normalizeMoneyInput(data.amount);
    dueDate = parseIsoDateStrict(data.dueDate, 'Data de vencimento');
    competenceDate = parseIsoDateStrict(clean(data.competenceDate) || data.dueDate, 'Data de competência');
  } catch (error) {
    redirect(back({ erro: errorMessage(error) }));
  }

  const originType = normalizeOriginType(data.originType);
  const originId = clean(data.originId);
  const idempotencyKey = clean(data.idempotencyKey);

  try {
    const result = await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const categoryId = await assertClinicReference(tx, access.user.activeClinicId, 'financial_categories', clean(data.categoryId), 'Categoria');
      const patientId = await assertClinicReference(tx, access.user.activeClinicId, 'patients', clean(data.patientId), 'Paciente');
      const professionalId = await assertClinicReference(tx, access.user.activeClinicId, 'professionals', clean(data.professionalId), 'Profissional');
      const unitId = await assertClinicReference(tx, access.user.activeClinicId, 'clinic_units', clean(data.unitId), 'Unidade');
      if (originId && !isUuid(originId)) throw new ActionError('Origem inválida.');
      if (idempotencyKey) {
        const existing = await tx.query<{ id: string }>(
          `select id from financial_transactions where clinic_id = $1 and idempotency_key = $2 limit 1`,
          [access.user.activeClinicId, idempotencyKey],
        );
        if (existing[0]) return { id: existing[0].id, deduped: true };
      }

      const rows = await tx.query<{ id: string }>(
        `insert into financial_transactions
           (clinic_id, unit_id, category_id, type, description, amount, due_date, competence_date,
            status, payment_method, patient_id, professional_id, notes, created_by, updated_by,
            origin_type, origin_id, idempotency_key)
         values
           ($1, $2::uuid, $3::uuid, $4::transaction_type, $5, $6, $7::date, $8::date,
            'pendente', $9::payment_method, $10::uuid, $11::uuid, $12, $13::uuid, $13::uuid,
            $14, $15::uuid, $16)
         returning id`,
        [
          access.user.activeClinicId,
          unitId,
          categoryId,
          data.type,
          data.description.trim(),
          amount,
          dueDate,
          competenceDate,
          clean(data.paymentMethod) || null,
          patientId,
          professionalId,
          clean(data.notes),
          access.user.id,
          originType,
          originId,
          idempotencyKey,
        ],
      );
      return { id: rows[0]?.id ?? null, deduped: false };
    });

    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    const msg = result.deduped ? 'Lançamento já existente (idempotência).' : 'Lançamento criado.';
    redirect(back({ msg }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    // unique violation on idempotency key = safe duplicate
    const msg = errorMessage(error);
    if (/Jǭ existe um registro|duplicate key|unique constraint/i.test(String((error as Error)?.message ?? '')) && clean(data.idempotencyKey)) {
      revalidatePath('/app/financeiro');
      redirect(back({ msg: 'Lançamento já existente (idempotência).' }));
    }
    redirect(back({ erro: msg }));
  }
}

export async function updateTransactionAction(formData: FormData) {
  const access = await ensureFinanceAccess('financeiro:edit');
  const transactionId = formStr(formData, 'transactionId');
  if (!isUuid(transactionId)) redirect(back({ erro: 'Lançamento inválido.' }));

  const parsed = baseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) redirect(back({ erro: parsed.error.issues[0]?.message ?? 'Dados inválidos.', edit: transactionId }));
  const data = parsed.data;

  let amount: number;
  let dueDate: string;
  let competenceDate: string;
  try {
    amount = normalizeMoneyInput(data.amount);
    dueDate = parseIsoDateStrict(data.dueDate, 'Data de vencimento');
    competenceDate = parseIsoDateStrict(clean(data.competenceDate) || data.dueDate, 'Data de competência');
  } catch (error) {
    redirect(back({ erro: errorMessage(error), edit: transactionId }));
  }

  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const currentRows = await tx.query<{ id: string; status: string; cancelled_at: string | null }>(
        `select id, status::text as status, cancelled_at::text as cancelled_at
           from financial_transactions
          where id = $1 and clinic_id = $2
          for update`,
        [transactionId, access.user.activeClinicId],
      );
      const current = currentRows[0];
      if (!current) throw new ActionError('Lançamento não encontrado ou sem permissão.');
      if (!canEditTransaction({ status: current.status as any })) {
        throw new ActionError('Somente lançamentos pendentes ou atrasados podem ser editados.');
      }

      const categoryId = await assertClinicReference(tx, access.user.activeClinicId, 'financial_categories', clean(data.categoryId), 'Categoria');
      const patientId = await assertClinicReference(tx, access.user.activeClinicId, 'patients', clean(data.patientId), 'Paciente');
      const professionalId = await assertClinicReference(tx, access.user.activeClinicId, 'professionals', clean(data.professionalId), 'Profissional');
      const unitId = await assertClinicReference(tx, access.user.activeClinicId, 'clinic_units', clean(data.unitId), 'Unidade');

      const updated = await tx.query<{ id: string }>(
        `update financial_transactions
            set type = $3::transaction_type,
                description = $4,
                amount = $5,
                due_date = $6::date,
                competence_date = $7::date,
                category_id = $8::uuid,
                payment_method = $9::payment_method,
                patient_id = $10::uuid,
                professional_id = $11::uuid,
                unit_id = $12::uuid,
                notes = $13,
                updated_by = $14::uuid,
                updated_at = now()
          where id = $1 and clinic_id = $2 and status in ('pendente','atrasado')
        returning id`,
        [
          transactionId,
          access.user.activeClinicId,
          data.type,
          data.description.trim(),
          amount,
          dueDate,
          competenceDate,
          categoryId,
          clean(data.paymentMethod) || null,
          patientId,
          professionalId,
          unitId,
          clean(data.notes),
          access.user.id,
        ],
      );
      if (!updated[0]) throw new ActionError('Lançamento não foi atualizado (estado alterado ou sem permissão).');
    });

    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    redirect(back({ msg: 'Lançamento atualizado.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(back({ erro: errorMessage(error), edit: transactionId }));
  }
}

export async function settleTransactionAction(formData: FormData) {
  const transactionId = formStr(formData, 'transactionId');
  const paidAt = formStr(formData, 'paidAt').trim();
  const idempotencyKey = clean(formStr(formData, 'idempotencyKey'));
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');

  if (!isUuid(transactionId)) redirect(back({ erro: 'Lançamento inválido.' }));
  if (paidAt && !/^\d{4}-\d{2}-\d{2}$/.test(paidAt)) redirect(back({ erro: 'Data de baixa inválida.' }));

  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const currentRows = await tx.query<{ id: string; status: string }>(
        `select id, status::text as status
           from financial_transactions
          where id = $1 and clinic_id = $2
          for update`,
        [transactionId, access.user.activeClinicId],
      );
      const current = currentRows[0];
      if (!current) throw new ActionError('Lançamento não encontrado ou sem permissão.');
      if (current.status === 'pago') return; // idempotente
      if (!canSettleTransaction({ status: current.status as any })) {
        throw new ActionError('Somente lançamentos pendentes ou atrasados podem ser baixados.');
      }

      const updated = await tx.query<{ id: string }>(
        `update financial_transactions
            set status = 'pago',
                paid_at = coalesce($3::date, current_date),
                paid_amount = greatest(amount - coalesce(discount_amount,0) + coalesce(interest_amount,0) + coalesce(penalty_amount,0), 0),
                updated_by = $4::uuid,
                updated_at = now()
          where id = $1 and clinic_id = $2 and status in ('pendente','atrasado')
        returning id`,
        [transactionId, access.user.activeClinicId, paidAt || null, access.user.id],
      );
      if (!updated[0]) throw new ActionError('Baixa não aplicada (estado alterado ou sem permissão).');

      // marca chave de idempotência de baixa se informada (best effort: não falha se ausente)
      if (idempotencyKey) {
        await tx.query(
          `update financial_transactions set idempotency_key = coalesce(idempotency_key, $3) where id = $1 and clinic_id = $2`,
          [transactionId, access.user.activeClinicId, `settle:${idempotencyKey}`],
        );
      }
    });

    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    redirect(back({ msg: 'Lançamento baixado.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(back({ erro: errorMessage(error) }));
  }
}

export async function cancelTransactionAction(formData: FormData) {
  const transactionId = formStr(formData, 'transactionId');
  const reason = formStr(formData, 'reason').trim();
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');

  if (!isUuid(transactionId)) redirect(back({ erro: 'Lançamento inválido.' }));
  if (reason.length < 3) redirect(back({ erro: 'Informe uma justificativa para o cancelamento (mín. 3 caracteres).' }));

  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ id: string; status: string; cancelled_at: string | null }>(
        `select id, status::text as status, cancelled_at::text as cancelled_at
           from financial_transactions
          where id = $1 and clinic_id = $2
          for update`,
        [transactionId, access.user.activeClinicId],
      );
      const current = rows[0];
      if (!current) throw new ActionError('Lançamento não encontrado ou sem permissão.');
      if (!canCancelTransaction({ status: current.status as any, cancelled_at: current.cancelled_at })) {
        throw new ActionError('Somente lançamentos pendentes/atrasados não cancelados podem ser cancelados.');
      }

      const updated = await tx.query<{ id: string }>(
        `update financial_transactions
            set status = 'cancelado',
                cancelled_at = now(),
                cancelled_by = $3::uuid,
                cancel_reason = $4,
                cancel_type = 'cancelamento',
                updated_by = $3::uuid,
                updated_at = now()
          where id = $1 and clinic_id = $2 and status in ('pendente','atrasado') and cancelled_at is null
        returning id`,
        [transactionId, access.user.activeClinicId, access.user.id, reason],
      );
      if (!updated[0]) throw new ActionError('Cancelamento não aplicado (estado alterado ou sem permissão).');
    });

    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    redirect(back({ msg: 'Lançamento cancelado.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(back({ erro: errorMessage(error) }));
  }
}

export async function reverseTransactionAction(formData: FormData) {
  const transactionId = formStr(formData, 'transactionId');
  const reason = formStr(formData, 'reason').trim();
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');

  if (!isUuid(transactionId)) redirect(back({ erro: 'Lançamento inválido.' }));
  if (reason.length < 3) redirect(back({ erro: 'Informe uma justificativa para o estorno (mín. 3 caracteres).' }));

  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<any>(
        `select id, type::text as type, description, amount::text as amount, due_date::text as due_date,
                competence_date::text as competence_date, status::text as status, payment_method::text as payment_method,
                category_id::text as category_id, patient_id::text as patient_id, professional_id::text as professional_id,
                unit_id::text as unit_id, notes, origin_type, origin_id::text as origin_id,
                reversed_by_id::text as reversed_by_id
           from financial_transactions
          where id = $1 and clinic_id = $2
          for update`,
        [transactionId, access.user.activeClinicId],
      );
      const original = rows[0];
      if (!original) throw new ActionError('Lançamento não encontrado ou sem permissão.');
      if (!canReverseTransaction({ status: original.status, reversed_by_id: original.reversed_by_id, cancel_type: null })) {
        throw new ActionError('Somente lançamentos pagos e não estornados podem ser estornados.');
      }

      // cria lançamento de reversão rastreável (compensatório)
      const reversal = await tx.query<{ id: string }>(
        `insert into financial_transactions
           (clinic_id, unit_id, category_id, type, description, amount, due_date, competence_date,
            status, payment_method, patient_id, professional_id, notes, created_by, updated_by,
            origin_type, origin_id, reversal_of_id, paid_at, cancelled_at, cancelled_by, cancel_reason, cancel_type)
         values
           ($1, $2::uuid, $3::uuid, $4::transaction_type, $5, $6, $7::date, $8::date,
            'pago', $9::payment_method, $10::uuid, $11::uuid, $12, $13::uuid, $13::uuid,
            $14, $15::uuid, $16::uuid, current_date, now(), $13::uuid, $17, 'estorno')
         returning id`,
        [
          access.user.activeClinicId,
          original.unit_id || null,
          original.category_id || null,
          original.type,
          `Estorno: ${original.description}`,
          original.amount,
          original.due_date,
          original.competence_date || original.due_date,
          original.payment_method || null,
          original.patient_id || null,
          original.professional_id || null,
          `Estorno do lançamento ${original.id}. Motivo: ${reason}${original.notes ? ` | Obs. original: ${original.notes}` : ''}`,
          access.user.id,
          original.origin_type || 'manual',
          original.origin_id || null,
          original.id,
          reason,
        ],
      );
      const reversalId = reversal[0]?.id;
      if (!reversalId) throw new ActionError('Não foi possível criar o lançamento de estorno.');

      const updated = await tx.query<{ id: string }>(
        `update financial_transactions
            set status = 'cancelado',
                cancelled_at = now(),
                cancelled_by = $3::uuid,
                cancel_reason = $4,
                cancel_type = 'estorno',
                reversed_by_id = $5::uuid,
                updated_by = $3::uuid,
                updated_at = now()
          where id = $1 and clinic_id = $2 and status = 'pago' and reversed_by_id is null
        returning id`,
        [transactionId, access.user.activeClinicId, access.user.id, reason, reversalId],
      );
      if (!updated[0]) throw new ActionError('Estorno não aplicado (estado alterado ou sem permissão).');
    });

    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    redirect(back({ msg: 'Estorno realizado com lançamento de reversão.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(back({ erro: errorMessage(error) }));
  }
}

// Compat: manter exportação nominal caso haja referências antigas, mas com comportamento seguro.
export async function deleteTransactionAction(formData: FormData) {
  const transactionId = formStr(formData, 'transactionId');
  const reason = formStr(formData, 'reason').trim() || 'Exclusão administrativa (registro não liquidado).';
  const access = await guardAction('financeiro', 'financeiro:delete', '/app/financeiro');

  if (!isUuid(transactionId)) redirect(back({ erro: 'Lançamento inválido.' }));

  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ id: string; status: string }>(
        `select id, status::text as status from financial_transactions where id = $1 and clinic_id = $2 for update`,
        [transactionId, access.user.activeClinicId],
      );
      const current = rows[0];
      if (!current) throw new ActionError('Lançamento não encontrado ou sem permissão.');
      if (current.status === 'pago') {
        throw new ActionError('Lançamento pago não pode ser excluído. Use estorno.');
      }
      if (current.status === 'cancelado') {
        throw new ActionError('Lançamento já está cancelado.');
      }
      // Exclusão física permitida apenas para pendente/atrasado quando usuário tem permissão delete.
      // Preferência operacional: cancelamento; mantido por compatibilidade administrativa.
      const updated = await tx.query<{ id: string }>(
        `update financial_transactions
            set status='cancelado', cancelled_at=now(), cancelled_by=$3::uuid, cancel_reason=$4, cancel_type='cancelamento', updated_by=$3::uuid, updated_at=now()
          where id=$1 and clinic_id=$2 and status in ('pendente','atrasado')
        returning id`,
        [transactionId, access.user.activeClinicId, access.user.id, reason],
      );
      if (!updated[0]) throw new ActionError('Exclusão/cancelamento não aplicado.');
    });
    revalidatePath('/app/financeiro');
    revalidatePath('/app/painel');
    redirect(back({ msg: 'Lançamento cancelado.' }));
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(back({ erro: errorMessage(error) }));
  }
}
