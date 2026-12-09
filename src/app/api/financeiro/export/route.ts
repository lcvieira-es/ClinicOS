import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { withTenant } from '@/lib/db';
import { getCashFlowReport, getDreReport, normalizeReportPeriod } from '@/lib/clinic/financeiro-etapa6';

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

function csvResponse(filename: string, headers: string[], rows: Array<Record<string, unknown>>) {
  return new Response(toCsv(headers, rows), {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${filename}"`,
      'cache-control': 'no-store',
    },
  });
}

async function exportTransactions(userId: string, clinicId: string) {
  const rows = await withTenant({ userId, clinicId }, async (tx) => {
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
      [clinicId],
    );
  });

  return csvResponse(
    'financeiro-lancamentos.csv',
    ['vencimento','competencia','pagamento','tipo','status','descricao','valor','categoria','paciente','profissional','unidade','forma_pagamento','origem','tipo_cancelamento','motivo_cancelamento','observacoes'],
    rows,
  );
}

async function exportDre(clinicId: string, userId: string, params: URLSearchParams) {
  const { from, to, basis } = normalizeReportPeriod({
    de: params.get('de') ?? undefined,
    ate: params.get('ate') ?? undefined,
    base: params.get('base') ?? undefined,
  });
  const report = await getDreReport(userId, clinicId, { from, to, basis });

  const money = (n: number) => n.toFixed(2);
  const line = (l: { type: string; category_name: string; count: number; gross: number; discounts: number; interests: number; net: number }) => ({
    tipo: l.type,
    categoria: l.category_name,
    quantidade: l.count,
    bruto: money(l.gross),
    descontos: money(l.discounts),
    juros_multas: money(l.interests),
    liquido: money(l.net),
  });

  const rows: Array<Record<string, unknown>> = [
    { tipo: 'info', categoria: `Período ${from} a ${to} · base ${basis}`, quantidade: '', bruto: '', descontos: '', juros_multas: '', liquido: '' },
    ...report.lines.map(line),
    line({ type: 'receita', category_name: 'TOTAL RECEITAS', ...report.revenue }),
    line({ type: 'despesa', category_name: 'TOTAL DESPESAS', ...report.expense }),
    { tipo: 'resultado', categoria: 'RESULTADO (receita - despesa)', quantidade: '', bruto: '', descontos: '', juros_multas: '', liquido: money(report.result) },
    { tipo: 'info', categoria: `Período anterior ${report.previous.from} a ${report.previous.to}`, quantidade: '', bruto: '', descontos: '', juros_multas: '', liquido: money(report.previous.result) },
  ];

  return csvResponse(`dre-${from}_${to}.csv`, ['tipo','categoria','quantidade','bruto','descontos','juros_multas','liquido'], rows);
}

async function exportCashFlow(clinicId: string, userId: string, params: URLSearchParams) {
  const { from, to } = normalizeReportPeriod({
    de: params.get('de') ?? undefined,
    ate: params.get('ate') ?? undefined,
  });
  const report = await getCashFlowReport(userId, clinicId, { from, to });

  const money = (n: number) => n.toFixed(2);
  const rows: Array<Record<string, unknown>> = [
    { mes: 'SALDO INICIAL', entradas: '', saidas: '', resultado: '', projecao_entradas: '', projecao_saidas: '', saldo_acumulado: money(report.openingBalance), saldo_projetado: money(report.openingBalance) },
    ...report.months.map((m) => ({
      mes: `${m.month.slice(5, 7)}/${m.month.slice(0, 4)}`,
      entradas: money(m.inflow),
      saidas: money(m.outflow),
      resultado: money(m.inflow - m.outflow),
      projecao_entradas: money(m.projInflow),
      projecao_saidas: money(m.projOutflow),
      saldo_acumulado: money(m.balanceRealized),
      saldo_projetado: money(m.balanceProjected),
    })),
    { mes: 'TOTAL', entradas: money(report.totals.inflow), saidas: money(report.totals.outflow), resultado: money(report.totals.inflow - report.totals.outflow), projecao_entradas: money(report.totals.projInflow), projecao_saidas: money(report.totals.projOutflow), saldo_acumulado: money(report.finalRealized), saldo_projetado: money(report.finalProjected) },
  ];

  return csvResponse(`fluxo-caixa-${from}_${to}.csv`, ['mes','entradas','saidas','resultado','projecao_entradas','projecao_saidas','saldo_acumulado','saldo_projetado'], rows);
}

export async function GET(request: Request) {
  const user = await requireClinicUser();
  const canExport = await hasPermission(user.id, user.activeClinicId, 'financeiro:export');
  const canView = await hasPermission(user.id, user.activeClinicId, 'financeiro:view');
  if (!canExport || !canView) {
    return Response.json({ error: 'Sem permissão.' }, { status: 403 });
  }

  const params = new URL(request.url).searchParams;
  const type = params.get('type') ?? 'transactions';

  if (type === 'dre') return exportDre(user.activeClinicId, user.id, params);
  if (type === 'cashflow') return exportCashFlow(user.activeClinicId, user.id, params);
  return exportTransactions(user.id, user.activeClinicId);
}
