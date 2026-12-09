import 'server-only';
import { withTenant } from '@/lib/db';
import { isUuid } from '@/lib/clinic/validation';

export interface BankAccountItem {
  id: string; name: string; bank_name: string | null; agency: string | null; account_number: string | null;
  account_type: string; opening_balance: string; current_balance: string; is_active: boolean; unit_name: string | null;
}
export interface BankTransactionItem {
  id: string; bank_account_id: string; account_name: string; type: 'credito' | 'debito'; amount: string; occurred_at: string;
  description: string; origin_type: string; reconciled_at: string | null; financial_transaction_id: string | null;
}

export async function listBankAccounts(userId: string, clinicId: string): Promise<BankAccountItem[]> {
  return withTenant({ userId, clinicId }, (tx) =>
    tx.query<BankAccountItem>(
      `select ba.id, ba.name, ba.bank_name, ba.agency, ba.account_number, ba.account_type, ba.opening_balance::text, ba.current_balance::text, ba.is_active, u.name as unit_name
         from bank_accounts ba left join clinic_units u on u.id = ba.unit_id and u.clinic_id = ba.clinic_id
        where ba.clinic_id = $1 order by ba.is_active desc, ba.name`,
      [clinicId],
    ),
  );
}

export async function listBankTransactions(userId: string, clinicId: string, accountId?: string): Promise<BankTransactionItem[]> {
  return withTenant({ userId, clinicId }, (tx) => {
    const params: unknown[] = [clinicId];
    let where = 'where bt.clinic_id = $1';
    if (accountId && isUuid(accountId)) { params.push(accountId); where += ` and bt.bank_account_id = $${params.length}`; }
    return tx.query<BankTransactionItem>(
      `select bt.id, bt.bank_account_id::text as bank_account_id, ba.name as account_name, bt.type::text as type, bt.amount::text as amount,
              bt.occurred_at::text as occurred_at, bt.description, bt.origin_type, bt.reconciled_at::text as reconciled_at,
              bt.financial_transaction_id::text as financial_transaction_id
         from bank_transactions bt join bank_accounts ba on ba.id = bt.bank_account_id and ba.clinic_id = bt.clinic_id
        ${where}
        order by bt.occurred_at desc, bt.created_at desc limit 100`,
      params,
    );
  });
}
