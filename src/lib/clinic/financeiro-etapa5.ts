import 'server-only';
import { withTenant } from '@/lib/db';

export interface PayoutRuleItem {
  id: string;
  professional_id: string | null;
  professional_name: string | null;
  appointment_type: string | null;
  category_id: string | null;
  category_name: string | null;
  procedure_match: string | null;
  commission_percent: string;
  priority: number;
  is_active: boolean;
  valid_from: string | null;
  valid_until: string | null;
}

export interface PayoutDetailItem {
  id: string;
  payout_id: string;
  description: string | null;
  amount: string;
  commission_percent: string;
  commission_amount: string;
  source: string;
  rule_id: string | null;
  transaction_id: string | null;
  appointment_id: string | null;
}

export async function listPayoutRules(userId: string, clinicId: string): Promise<PayoutRuleItem[]> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<PayoutRuleItem>(
      `select pr.id,
              pr.professional_id::text as professional_id,
              pf.full_name as professional_name,
              pr.appointment_type,
              pr.category_id::text as category_id,
              fc.name as category_name,
              pr.procedure_match,
              pr.commission_percent::text,
              pr.priority,
              pr.is_active,
              pr.valid_from::text,
              pr.valid_until::text
         from payout_rules pr
         left join professionals pf on pf.id = pr.professional_id and pf.clinic_id = pr.clinic_id
         left join financial_categories fc on fc.id = pr.category_id
        where pr.clinic_id = $1
        order by pr.is_active desc, pr.priority desc, pr.created_at desc
        limit 50`,
      [clinicId],
    ),
  );
}

/** Itens detalhados dos repasses informados (uma única consulta). */
export async function listPayoutItems(
  userId: string,
  clinicId: string,
  payoutIds: string[],
): Promise<PayoutDetailItem[]> {
  const ids = payoutIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (ids.length === 0) return [];
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<PayoutDetailItem>(
      `select mpi.id,
              mpi.payout_id::text as payout_id,
              mpi.description,
              mpi.amount::text,
              mpi.commission_percent::text,
              mpi.commission_amount::text,
              mpi.source,
              mpi.rule_id::text as rule_id,
              mpi.transaction_id::text as transaction_id,
              mpi.appointment_id::text as appointment_id
         from medical_payout_items mpi
        where mpi.clinic_id = $1
          and mpi.payout_id = any(string_to_array($2, ',')::uuid[])
        order by mpi.created_at, mpi.id`,
      [clinicId, ids.join(',')],
    ),
  );
}
