'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import { normalizeMoneyInput } from '@/lib/clinic/financeiro';
import {
  applyChargeEvent,
  cancelCharge,
  createCharge,
} from '@/lib/clinic/payments';
import { type ChargeEventKind } from '@/lib/clinic/payments/provider';

function clean(v: FormDataEntryValue | null) {
  const s = String(v ?? '').trim();
  return s || null;
}

function back(msg?: string, erro?: string) {
  const q = new URLSearchParams();
  if (msg) q.set('msg', msg);
  if (erro) q.set('erro', erro);
  const s = q.toString();
  redirect(`/app/financeiro/cobrancas${s ? `?${s}` : ''}`);
}

const SIMULATABLE_KINDS: ChargeEventKind[] = ['paid', 'failed', 'expired', 'cancelled', 'refunded'];

export async function createChargeAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:cobrancas', '/app/financeiro/cobrancas');
  const method = String(formData.get('method') ?? 'pix');
  const description = clean(formData.get('description')) ?? 'Cobrança de pagamento';
  const transactionId = clean(formData.get('transactionId'));
  const patientId = clean(formData.get('patientId'));
  const idempotencyKey = clean(formData.get('idempotencyKey'));

  if (transactionId && !isUuid(transactionId)) back(undefined, 'Título inválido.');
  if (patientId && !isUuid(patientId)) back(undefined, 'Paciente inválido.');
  if (description.length < 2) back(undefined, 'Descrição obrigatória.');

  let amount: number;
  try {
    amount = normalizeMoneyInput(String(formData.get('amount') ?? '0'));
  } catch (e) {
    back(undefined, errorMessage(e));
    return;
  }

  try {
    const charge = await createCharge(access.user.id, access.user.activeClinicId, {
      method,
      amount,
      description,
      transactionId,
      patientId,
      idempotencyKey,
      payerEmail: clean(formData.get('payerEmail')),
      token: clean(formData.get('token')),
      paymentMethodId: clean(formData.get('paymentMethodId')),
    });
    revalidatePath('/app/financeiro/cobrancas');
    revalidatePath('/app/financeiro');
    redirect(
      `/app/financeiro/cobrancas/${charge.id}?msg=${encodeURIComponent('Cobrança criada com sucesso.')}`,
    );
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back(undefined, errorMessage(e));
  }
}

export async function cancelChargeAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:cobrancas', '/app/financeiro/cobrancas');
  const chargeId = String(formData.get('chargeId') ?? '');
  if (!isUuid(chargeId)) back(undefined, 'Cobrança inválida.');
  try {
    await cancelCharge(access.user.id, access.user.activeClinicId, chargeId);
    revalidatePath('/app/financeiro/cobrancas');
    revalidatePath('/app/financeiro');
    back('Cobrança cancelada.');
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back(undefined, errorMessage(e));
  }
}

/**
 * Simula um evento do gateway (apenas provedor mock): confirmação de Pix,
 * aprovação/recusa de cartão, expiração ou estorno — sem chamada externa.
 */
export async function simulateChargeEventAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:cobrancas', '/app/financeiro/cobrancas');
  const chargeId = String(formData.get('chargeId') ?? '');
  const kind = String(formData.get('kind') ?? '') as ChargeEventKind;
  if (!isUuid(chargeId)) back(undefined, 'Cobrança inválida.');
  if (!SIMULATABLE_KINDS.includes(kind)) back(undefined, 'Evento inválido.');

  try {
    const outcome = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      async (tx) => {
        const rows = await tx.query<{ provider: string }>(
          `select provider from payment_charges where id = $1 and clinic_id = $2`,
          [chargeId, access.user.activeClinicId],
        );
        const charge = rows[0];
        if (!charge) throw new ActionError('Cobrança não encontrada.');
        if (charge.provider !== 'mock') {
          throw new ActionError('Simulação disponível apenas no provedor mock.');
        }
        return applyChargeEvent(
          tx,
          {
            provider: charge.provider,
            providerEventId: `sim_${chargeId}_${kind}_${Date.now()}`,
            providerRef: null,
            kind,
            paidAt: kind === 'paid' || kind === 'refunded' ? new Date().toISOString() : null,
            payload: { simulated: true },
          },
          { clinicId: access.user.activeClinicId, chargeId },
        );
      },
    );

    revalidatePath('/app/financeiro/cobrancas');
    revalidatePath('/app/financeiro');
    if (outcome === 'aplicado') {
      back(`Evento simulado aplicado (${kind}).`);
    } else if (outcome === 'ignorado') {
      back('Evento ignorado: estado atual da cobrança não permite essa transição.');
    } else {
      back(undefined, 'Cobrança não encontrada para o evento.');
    }
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back(undefined, errorMessage(e));
  }
}
