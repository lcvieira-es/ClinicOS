import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { withTenant } from '@/lib/db';
import { buildTransactionWhere, type TransactionFilters } from '@/lib/clinic/financeiro';
import { getCashFlowReport, getDreReport, normalizeReportPeriod } from '@/lib/clinic/financeiro-etapa6';
import { getAgingReport, getInadimplenciaReport, normalizeDataBase } from '@/lib/clinic/financeiro-etapa8';
import { getProfessionalMarginReport, listCreditNotes } from '@/lib/clinic/financeiro-etapa14';
import { getReconciliation, listCharges } from '@/lib/clinic/payments';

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

function filtersFromParams(params: URLSearchParams): TransactionFilters {
  return {
    type: params.get('tipo') ?? undefined,
    status: params.get('status') ?? undefined,
    from: params.get('de') ?? undefined,
    to: params.get('ate') ?? undefined,
    unitId: params.get('unidade') ?? undefined,
    categoryId: params.get('categoria') ?? undefined,
    patientId: params.get('paciente') ?? undefined,
    professionalId: params.get('profissional') ?? undefined,
    q: params.get('q') ?? undefined,
  };
}

async function exportTransactions(userId: string, clinicId: string, params: URLSearchParams) {
  const { where, params: whereParams } = buildTransactionWhere(clinicId, filtersFromParams(params));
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
        ${where}
        order by ft.due_date desc, ft.created_at desc
        limit 5000`,
      whereParams,
    );
  });

  return csvResponse(
    'financeiro-lancamentos.csv',
    ['vencimento','competencia','pagamento','tipo','status','descricao','valor','categoria','paciente','profissional','unidade','forma_pagamento','origem','tipo_cancelamento','motivo_cancelamento','observacoes'],
    rows,
  );
}

async function exportProfessionalMargin(clinicId: string, userId: string, params: URLSearchParams) {
  const { from, to, basis } = normalizeReportPeriod({
    de: params.get('de') ?? undefined,
    ate: params.get('ate') ?? undefined,
    base: params.get('base') ?? undefined,
  });
  const report = await getProfessionalMarginReport(userId, clinicId, { from, to, basis });
  const money = (n: number) => n.toFixed(2);

  const row = (r: { professional_name: string; count: number; revenue: number; expense: number; result: number; margin: number }) => ({
    profissional: r.professional_name,
    lancamentos: r.count,
    receita: money(r.revenue),
    despesa: money(r.expense),
    resultado: money(r.result),
    margem_pct: r.margin.toFixed(1).replace('.', ','),
  });

  const rows: Array<Record<string, unknown>> = [
    { profissional: `Período ${from} a ${to} · base ${basis}`, lancamentos: '', receita: '', despesa: '', resultado: '', margem_pct: '' },
    ...report.rows.map(row),
    row({ professional_name: 'TOTAL', ...report.totals }),
    { profissional: 'Sem profissional (não atribuído)', lancamentos: '', receita: money(report.unattributed.revenue), despesa: money(report.unattributed.expense), resultado: '', margem_pct: '' },
  ];

  return csvResponse(`margem-profissional-${from}_${to}.csv`, ['profissional','lancamentos','receita','despesa','resultado','margem_pct'], rows);
}

async function exportCreditNotes(clinicId: string, userId: string, params: URLSearchParams) {
  const { from, to } = normalizeReportPeriod({
    de: params.get('de') ?? undefined,
    ate: params.get('ate') ?? undefined,
  });
  const report = await listCreditNotes(userId, clinicId, { from, to });
  const money = (n: number) => n.toFixed(2);

  const rows: Array<Record<string, unknown>> = [
    { numero: '', emitida_em: '', descricao: `Período ${from} a ${to} · ${report.count} nota(s) · total R$ ${money(report.total)}`, valor: '', motivo: '', paciente: '', profissional: '' },
    ...report.items.map((n) => ({
      numero: n.note_number,
      emitida_em: n.issued_at.slice(0, 10).split('-').reverse().join('/'),
      descricao: n.transaction_description,
      valor: money(Number(n.amount)),
      motivo: n.reason,
      paciente: n.patient_name ?? '',
      profissional: n.professional_name ?? '',
    })),
  ];

  return csvResponse(`notas-credito-${from}_${to}.csv`, ['numero','emitida_em','descricao','valor','motivo','paciente','profissional'], rows);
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

async function exportAging(clinicId: string, userId: string, params: URLSearchParams) {
  const dataBase = normalizeDataBase(params.get('dataBase') ?? undefined);
  const report = await getAgingReport(userId, clinicId, { dataBase });
  const money = (n: number) => n.toFixed(2);

  const rows: Array<Record<string, unknown>> = [
    { secao: 'info', item: `Data-base ${dataBase.split('-').reverse().join('/')} · contas a receber em aberto`, quantidade: '', valor: '', percentual: '', vencimento_mais_antigo: '' },
    ...report.buckets.map((b) => ({
      secao: 'faixa',
      item: b.label,
      quantidade: b.count,
      valor: money(b.amount),
      percentual: b.percent.toFixed(1),
      vencimento_mais_antigo: '',
    })),
    { secao: 'total', item: 'TOTAL EM ABERTO', quantidade: report.openCount, valor: money(report.totalOpen), percentual: '100,0', vencimento_mais_antigo: '' },
    { secao: 'total', item: 'TOTAL VENCIDO', quantidade: report.overdueCount, valor: money(report.totalOverdue), percentual: '', vencimento_mais_antigo: '' },
    { secao: 'info', item: '--- Vencidos por categoria ---', quantidade: '', valor: '', percentual: '', vencimento_mais_antigo: '' },
    ...report.byCategory.map((c) => ({
      secao: 'categoria',
      item: c.category_name,
      quantidade: c.count,
      valor: money(c.amount),
      percentual: '',
      vencimento_mais_antigo: c.oldest_due ? c.oldest_due.split('-').reverse().join('/') : '',
    })),
  ];

  return csvResponse(`aging-contas-receber_${dataBase}.csv`, ['secao', 'item', 'quantidade', 'valor', 'percentual', 'vencimento_mais_antigo'], rows);
}

async function exportInadimplencia(clinicId: string, userId: string, params: URLSearchParams) {
  const dataBase = normalizeDataBase(params.get('dataBase') ?? undefined);
  const report = await getInadimplenciaReport(userId, clinicId, { dataBase });
  const money = (n: number) => n.toFixed(2);

  const rows: Array<Record<string, unknown>> = [
    { paciente: 'RESUMO', titulos: '', em_atraso: '', vencimento_mais_antigo: '', dias_em_atraso: '' },
    { paciente: `Total em atraso (${report.overdueCount} título(s))`, titulos: report.overdueCount, em_atraso: money(report.totalOverdue), vencimento_mais_antigo: '', dias_em_atraso: '' },
    { paciente: `A vencer`, titulos: report.openCount - report.overdueCount, em_atraso: money(report.totalUpcoming), vencimento_mais_antigo: '', dias_em_atraso: '' },
    { paciente: `Taxa de inadimplência`, titulos: '', em_atraso: `${report.rate.toFixed(1)}%`, vencimento_mais_antigo: '', dias_em_atraso: '' },
    { paciente: `Pacientes inadimplentes`, titulos: report.patientCount, em_atraso: '', vencimento_mais_antigo: '', dias_em_atraso: '' },
    { paciente: '--- Detalhe por paciente ---', titulos: '', em_atraso: '', vencimento_mais_antigo: '', dias_em_atraso: '' },
    ...report.patients.map((p) => ({
      paciente: p.patient_name,
      titulos: p.count,
      em_atraso: money(p.amount),
      vencimento_mais_antigo: p.oldest_due ? p.oldest_due.split('-').reverse().join('/') : '',
      dias_em_atraso: p.days_overdue,
    })),
  ];

  return csvResponse(`inadimplencia_${dataBase}.csv`, ['paciente', 'titulos', 'em_atraso', 'vencimento_mais_antigo', 'dias_em_atraso'], rows);
}

async function exportCharges(userId: string, clinicId: string, params: URLSearchParams) {
  const charges = await listCharges(userId, clinicId, {
    status: params.get('status') ?? undefined,
    method: params.get('method') ?? undefined,
    search: params.get('q') ?? undefined,
  });
  const rows: Array<Record<string, unknown>> = charges.map((c) => ({
    id: c.id,
    status: c.status,
    meio: c.method === 'pix' ? 'Pix' : 'Cartão de crédito',
    valor: c.amount,
    taxa: c.fee_amount,
    liquido: c.net_amount,
    estornado: c.refunded_amount,
    descricao: c.description ?? '',
    paciente: c.patient_name ?? '',
    titulo: c.transaction_description ?? '',
    pago: c.paid_at ? c.paid_at.slice(0, 10) : '',
    criado: c.created_at.slice(0, 10),
  }));
  return csvResponse(
    `cobrancas_${new Date().toISOString().slice(0, 10)}.csv`,
    ['id', 'status', 'meio', 'valor', 'taxa', 'liquido', 'estornado', 'descricao', 'paciente', 'titulo', 'pago', 'criado'],
    rows,
  );
}

async function exportReconciliation(userId: string, clinicId: string, params: URLSearchParams) {
  const report = await getReconciliation(userId, clinicId, {
    de: params.get('de') ?? undefined,
    ate: params.get('ate') ?? undefined,
  });
  const rows: Array<Record<string, unknown>> = [
    { secao: 'info', item: `Periodo ${report.from} a ${report.to}` },
    { secao: 'total', item: 'Cobrancas pagas', quantidade: report.paidCount, valor: report.gross },
    { secao: 'total', item: 'Liquido recebido', quantidade: '', valor: report.net },
    { secao: 'total', item: 'Taxas registradas', quantidade: '', valor: report.fees },
    { secao: 'total', item: 'Diferenca', quantidade: '', valor: report.feeDifference },
    ...report.byMethod.map((l) => ({
      secao: 'cobranca',
      item: l.method === 'pix' ? 'Pix' : 'Cartao de credito',
      quantidade: l.count,
      valor: l.net,
    })),
    ...report.feeExpensesList.map((f) => ({
      secao: 'taxa',
      item: f.description,
      valor: f.amount,
      pago: f.paid_at ?? '',
    })),
  ];
  return csvResponse(`conciliacao_${report.from}_${report.to}.csv`, ['secao', 'item', 'quantidade', 'valor'], rows);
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
  if (type === 'aging') return exportAging(user.activeClinicId, user.id, params);
  if (type === 'inadimplencia') return exportInadimplencia(user.activeClinicId, user.id, params);
  if (type === 'charges') return exportCharges(user.id, user.activeClinicId, params);
  if (type === 'reconciliation') return exportReconciliation(user.id, user.activeClinicId, params);
  if (type === 'professional') return exportProfessionalMargin(user.activeClinicId, user.id, params);
  if (type === 'credit_notes') return exportCreditNotes(user.activeClinicId, user.id, params);
  return exportTransactions(user.id, user.activeClinicId, params);
}
