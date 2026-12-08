import 'server-only';

import { withTenant } from '@/lib/db';
import { ActionError, isUuid } from '@/lib/clinic/validation';
import { assertClinicReference, normalizeMoneyInput, parseIsoDateStrict } from '@/lib/clinic/financeiro';

export interface SupplierItem { id: string; name: string; document: string | null; email: string | null; phone: string | null; is_active: boolean; }
export interface PaymentItem { id: string; amount: string; paid_at: string; payment_method: string | null; notes: string | null; created_by_name: string | null; created_at: string; }
export interface CashSessionItem { id: string; name: string; status: 'aberto' | 'fechado'; opening_amount: string; closing_amount: string | null; opened_at: string; closed_at: string | null; unit_name: string | null; opened_by_name: string | null; closed_by_name: string | null; notes: string | null; }
export interface CashMovementItem { id: string; type: string; amount: string; occurred_at: string; payment_method: string | null; description: string | null; created_by_name: string | null; }

export async function listSuppliers(userId: string, clinicId: string): Promise<SupplierItem[]> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<SupplierItem>(`select id, name, document, email, phone, is_active from financial_suppliers where clinic_id = $1 order by is_active desc, name`, [clinicId]),
  );
}

export async function listPayments(userId: string, clinicId: string, transactionId: string): Promise<PaymentItem[]> {
  if (!isUuid(transactionId)) return [];
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<PaymentItem>(
      `select fp.id, fp.amount::text as amount, fp.paid_at::text as paid_at, fp.payment_method::text as payment_method, fp.notes, u.full_name as created_by_name, fp.created_at::text as created_at
         from financial_payments fp left join users u on u.id = fp.created_by
        where fp.clinic_id = $1 and fp.transaction_id = $2
        order by fp.paid_at desc, fp.created_at desc`,
      [clinicId, transactionId],
    ),
  );
}

export async function listCashSessions(userId: string, clinicId: string): Promise<CashSessionItem[]> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<CashSessionItem>(
      `select cs.id, cs.name, cs.status::text as status, cs.opening_amount::text as opening_amount, cs.closing_amount::text as closing_amount,
              cs.opened_at::text as opened_at, cs.closed_at::text as closed_at, u.name as unit_name,
              ob.full_name as opened_by_name, cb.full_name as closed_by_name, cs.notes
         from cash_sessions cs
         left join clinic_units u on u.id = cs.unit_id and u.clinic_id = cs.clinic_id
         left join users ob on ob.id = cs.opened_by
         left join users cb on cb.id = cs.closed_by
        where cs.clinic_id = $1
        order by cs.opened_at desc limit 50`,
      [clinicId],
    ),
  );
}

export async function listCashMovements(userId: string, clinicId: string, sessionId: string): Promise<CashMovementItem[]> {
  if (!isUuid(sessionId)) return [];
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<CashMovementItem>(
      `select cm.id, cm.type, cm.amount::text as amount, cm.occurred_at::text as occurred_at, cm.payment_method::text as payment_method, cm.description, u.full_name as created_by_name
         from cash_movements cm left join users u on u.id = cm.created_by
        where cm.clinic_id = $1 and cm.session_id = $2
        order by cm.occurred_at desc, cm.created_at desc`,
      [clinicId, sessionId],
    ),
  );
}

export async function getAgingSummary(userId: string, clinicId: string) {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<any>(
      `select
         coalesce(sum(case when type='receita' and status in ('pendente','atrasado') and due_date >= current_date then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as recv_current,
         coalesce(sum(case when type='receita' and status in ('pendente','atrasado') and due_date < current_date and due_date >= current_date - 30 then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as recv_1_30,
         coalesce(sum(case when type='receita' and status in ('pendente','atrasado') and due_date < current_date - 30 and due_date >= current_date - 60 then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as recv_31_60,
         coalesce(sum(case when type='receita' and status in ('pendente','atrasado') and due_date < current_date - 60 then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as recv_61p,
         coalesce(sum(case when type='despesa' and status in ('pendente','atrasado') and due_date >= current_date then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as pay_current,
         coalesce(sum(case when type='despesa' and status in ('pendente','atrasado') and due_date < current_date and due_date >= current_date - 30 then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as pay_1_30,
         coalesce(sum(case when type='despesa' and status in ('pendente','atrasado') and due_date < current_date - 30 and due_date >= current_date - 60 then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as pay_31_60,
         coalesce(sum(case when type='despesa' and status in ('pendente','atrasado') and due_date < current_date - 60 then greatest(amount - paid_amount - discount_amount + interest_amount + penalty_amount,0) end),0)::text as pay_61p
       from financial_transactions where clinic_id = $1 and status <> 'cancelado'`,
      [clinicId],
    );
    const r = rows[0] ?? {};
    const n = (v: any) => Number(v ?? 0);
    return {
      receivable: { current: n(r.recv_current), d1_30: n(r.recv_1_30), d31_60: n(r.recv_31_60), d61p: n(r.recv_61p) },
      payable: { current: n(r.pay_current), d1_30: n(r.pay_1_30), d31_60: n(r.pay_31_60), d61p: n(r.pay_61p) },
    };
  });
}

export { normalizeMoneyInput, parseIsoDateStrict, assertClinicReference };