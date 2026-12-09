import 'server-only';
import { withTenant } from '@/lib/db';
import { ActionError, isUuid } from '@/lib/clinic/validation';
import { assertClinicReference, normalizeMoneyInput, parseIsoDateStrict } from '@/lib/clinic/financeiro';

export interface PayoutItem { id:string; professional_name:string; period_start:string; period_end:string; gross_amount:string; commission_percent:string; commission_amount:string; discount_amount:string; tax_amount:string; payout_amount:string; status:string; paid_at:string|null; notes:string|null; }

export async function listPayouts(userId:string, clinicId:string): Promise<PayoutItem[]> {
  return withTenant({userId, clinicId}, (tx)=> tx.query<PayoutItem>(
    `select mp.id, p.full_name as professional_name, mp.period_start::text, mp.period_end::text, mp.gross_amount::text, mp.commission_percent::text,
            coalesce(mp.commission_amount, mp.payout_amount)::text as commission_amount,
            coalesce(mp.discount_amount, 0)::text as discount_amount,
            coalesce(mp.tax_amount, 0)::text as tax_amount,
            mp.payout_amount::text, mp.status, mp.paid_at::text, mp.notes
       from medical_payouts mp join professionals p on p.id=mp.professional_id and p.clinic_id=mp.clinic_id
      where mp.clinic_id=$1 order by mp.period_end desc, mp.created_at desc limit 50`, [clinicId]));
}

export async function listUnbilledAppointments(userId:string, clinicId:string) {
  return withTenant({userId, clinicId}, (tx)=> tx.query<any>(
    `select a.id, a.scheduled_start::text, a.amount::text, p.full_name as patient_name, pr.full_name as professional_name
       from appointments a
       join patients p on p.id=a.patient_id
       join professionals pr on pr.id=a.professional_id
       left join financial_transactions ft on ft.clinic_id=a.clinic_id and ft.origin_type='consulta' and ft.origin_id=a.id and ft.status <> 'cancelado'
      where a.clinic_id=$1 and a.status='realizada' and ft.id is null
      order by a.scheduled_start desc limit 30`, [clinicId]));
}
