'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import { assertClinicReference, normalizeMoneyInput, parseIsoDateStrict } from '@/lib/clinic/financeiro';

function clean(v: FormDataEntryValue | null) { const s = String(v ?? '').trim(); return s || null; }
function back(msg?: string, erro?: string) { const q = new URLSearchParams(); if (msg) q.set('msg', msg); if (erro) q.set('erro', erro); const s=q.toString(); redirect(`/app/financeiro${s?`?${s}`:''}`); }

export async function generateAppointmentChargeAction(formData: FormData) {
  const access = await guardAction('financeiro','financeiro:create','/app/financeiro');
  const appointmentId = String(formData.get('appointmentId') ?? '');
  if (!isUuid(appointmentId)) back(undefined,'Consulta inválida.');
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<any>(`select a.id, a.amount::text as amount, a.patient_id::text as patient_id, a.professional_id::text as professional_id, a.unit_id::text as unit_id, a.scheduled_start::text as scheduled_start, p.full_name as patient_name from appointments a join patients p on p.id=a.patient_id where a.id=$1 and a.clinic_id=$2 limit 1`, [appointmentId, access.user.activeClinicId]);
      const appt = rows[0];
      if (!appt) throw new ActionError('Consulta não encontrada.');
      const existing = await tx.query<{id:string}>(`select id from financial_transactions where clinic_id=$1 and origin_type='consulta' and origin_id=$2 and status <> 'cancelado' limit 1`, [access.user.activeClinicId, appointmentId]);
      if (existing[0]) throw new ActionError('Já existe lançamento financeiro para esta consulta.');
      const amount = Number(appt.amount || 0);
      if (!(amount > 0)) throw new ActionError('Consulta sem valor para faturar.');
      const due = String(appt.scheduled_start).slice(0,10);
      await tx.query(`insert into financial_transactions (clinic_id, unit_id, type, description, amount, due_date, competence_date, status, patient_id, professional_id, origin_type, origin_id, created_by, updated_by, appointment_id)
        values ($1,$2::uuid,'receita',$3,$4,$5::date,$5::date,'pendente',$6::uuid,$7::uuid,'consulta',$8::uuid,$9::uuid,$9::uuid,$8::uuid)`,
        [access.user.activeClinicId, appt.unit_id || null, `Consulta - ${appt.patient_name}`, amount, due, appt.patient_id, appt.professional_id, appointmentId, access.user.id]);
    });
    revalidatePath('/app/financeiro'); back('Lançamento gerado a partir da consulta.');
  } catch(e){ if(isRedirectError(e)) throw e; back(undefined,errorMessage(e)); }
}

export async function createPayoutAction(formData: FormData) {
  const access = await guardAction('financeiro','financeiro:create','/app/financeiro');
  const professionalId = String(formData.get('professionalId') ?? '');
  if (!isUuid(professionalId)) back(undefined,'Profissional inválido.');
  const periodStart = parseIsoDateStrict(String(formData.get('periodStart') ?? ''),'Início');
  const periodEnd = parseIsoDateStrict(String(formData.get('periodEnd') ?? ''),'Fim');
  const percent = Math.max(0, Math.min(100, Number(String(formData.get('commissionPercent') ?? '0').replace(',','.')) || 0));
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      await assertClinicReference(tx, access.user.activeClinicId, 'professionals', professionalId, 'Profissional');
      const sum = await tx.query<{gross:string}>(`select coalesce(sum(amount),0)::text as gross from financial_transactions where clinic_id=$1 and professional_id=$2 and type='receita' and status='pago' and paid_at between $3::date and $4::date and origin_type in ('consulta','procedimento','manual','convenio')`, [access.user.activeClinicId, professionalId, periodStart, periodEnd]);
      const gross = Number(sum[0]?.gross ?? 0);
      const payout = Math.round(gross * (percent/100) * 100) / 100;
      await tx.query(`insert into medical_payouts (clinic_id, professional_id, period_start, period_end, gross_amount, commission_percent, payout_amount, status, created_by) values ($1,$2,$3::date,$4::date,$5,$6,$7,'aberto',$8::uuid)`,
        [access.user.activeClinicId, professionalId, periodStart, periodEnd, gross, percent, payout, access.user.id]);
    });
    revalidatePath('/app/financeiro'); back('Repasse calculado.');
  } catch(e){ if(isRedirectError(e)) throw e; back(undefined,errorMessage(e)); }
}

export async function markPayoutPaidAction(formData: FormData) {
  const access = await guardAction('financeiro','financeiro:edit','/app/financeiro');
  const id = String(formData.get('payoutId') ?? '');
  if (!isUuid(id)) back(undefined,'Repasse inválido.');
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{id:string}>(`update medical_payouts set status='pago', paid_at=current_date, updated_at=now() where id=$1 and clinic_id=$2 and status='aberto' returning id`, [id, access.user.activeClinicId]);
      if (!rows[0]) throw new ActionError('Repasse não encontrado ou já pago/cancelado.');
    });
    revalidatePath('/app/financeiro'); back('Repasse marcado como pago.');
  } catch(e){ if(isRedirectError(e)) throw e; back(undefined,errorMessage(e)); }
}
