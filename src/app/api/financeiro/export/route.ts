import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { withTenant } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function csvEscape(value: unknown): string {
  const s = value == null ? '' : String(value);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const bom = '\uFEFF';
  const lines = [headers.join(';')];
  for (const row of rows) lines.push(headers.map((h) => csvEscape(row[h])).join(';'));
  return bom + lines.join('\n');
}

export async function GET() {
  const user = await requireClinicUser();
  const canExport = await hasPermission(user.id, user.activeClinicId, 'financeiro:export');
  const canView = await hasPermission(user.id, user.activeClinicId, 'financeiro:view');
  if (!canExport || !canView) {
    return Response.json({ error: 'Sem permissão.' }, { status: 403 });
  }

  const rows = await withTenant({ userId: user.id, clinicId: user.activeClinicId }, async (tx) => {
    return tx.query<Record<string, unknown>>(
      `select to_char(ft.due_date, 'DD/MM/YYYY') as vencimento,
              to_char(ft.competence_date, 'DD/MM/YYYY') as competencia,
              to_char(ft.paid_at, 'DD/MM/YYYY') as pagamento,
              ft.type::text as tipo,
              ft.status::text as status,
              ft.description as descricao,
              ft.amount::text as valor,
              fc.name as categoria,
              p.full_name as paciente,
              pr.full_name as profissional,
              u.name as unidade,
              ft.payment_method::text as forma_pagamento,
              coalesce(ft.origin_type,'manual') as origem,
              ft.cancel_type as tipo_cancelamento,
              ft.cancel_reason as motivo_cancelamento,
              ft.notes as observacoes
         from financial_transactions ft
         left join financial_categories fc on fc.id = ft.category_id
         left join patients p on p.id = ft.patient_id
         left join professionals pr on pr.id = ft.professional_id
         left join clinic_units u on u.id = ft.unit_id and u.clinic_id = ft.clinic_id
        where ft.clinic_id = $1
        order by ft.due_date desc, ft.created_at desc
        limit 5000`,
      [user.activeClinicId],
    );
  });

  return new Response(toCsv([
    'vencimento','competencia','pagamento','tipo','status','descricao','valor','categoria','paciente','profissional','unidade','forma_pagamento','origem','tipo_cancelamento','motivo_cancelamento','observacoes'
  ], rows), {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': 'attachment; filename="financeiro-lancamentos.csv"',
      'cache-control': 'no-store',
    },
  });
}
