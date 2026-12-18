import { NextResponse } from 'next/server';
import { isCronAuthorized } from '@/lib/security/cron-auth';
import { trustedQuery, withTrustedTransaction } from '@/lib/db';
import { generateRecurringOccurrencesTx } from '@/lib/clinic/financeiro-etapa14';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Gera os lançamentos das despesas fixas recorrentes (Etapa 14).
 * Roda diariamente via Vercel Cron; idempotente por regra + data.
 */
export async function GET(request: Request) {
  // Autenticacao obrigatoria antes de qualquer consulta, transacao ou
  // escrita financeira. Sem CRON_SECRET valida => 401, sempre.
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  try {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    const clinics = await trustedQuery<{ clinic_id: string }>(
      `select distinct clinic_id
         from financial_recurring_rules
        where active
          and deleted_at is null
          and start_date <= $1::date`,
      [today],
    );

    let rules = 0;
    let created = 0;
    let skipped = 0;
    for (const clinic of clinics) {
      const result = await withTrustedTransaction((tx) =>
        generateRecurringOccurrencesTx(tx, clinic.clinic_id, { asOf: today, createdBy: null }),
      );
      rules += result.rules;
      created += result.created;
      skipped += result.skipped;
    }

    console.info(`[ClinicOS][CRON][finance-recurring] clinics=${clinics.length} rules=${rules} created=${created} skipped=${skipped}`);
    return NextResponse.json({ ok: true, clinics: clinics.length, rules, created, skipped });
  } catch (error) {
    console.error('[ClinicOS][CRON][finance-recurring]', String(error));
    return NextResponse.json({ error: 'generation_failed' }, { status: 500 });
  }
}
