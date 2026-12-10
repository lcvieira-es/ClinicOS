import { AlertTriangle, ArrowLeft, Download, Hourglass, TrendingUp, Users, Wallet } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getDreReport, getCashFlowReport, normalizeReportPeriod, type DreLine } from '@/lib/clinic/financeiro-etapa6';
import { getAgingReport, getInadimplenciaReport, normalizeDataBase } from '@/lib/clinic/financeiro-etapa8';
import { getProfessionalMarginReport, listCreditNotes } from '@/lib/clinic/financeiro-etapa14';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select } from '@/components/ui/input';
import { Table, TableShell, Td, Th } from '@/components/ui/table';
import { StatCard } from '@/components/ui/stat-card';
import { formatCurrency, formatDate } from '@/lib/format';

export const metadata = { title: 'Relatórios financeiros' };

type Sp = { de?: string; ate?: string; base?: string; dataBase?: string };

function variation(current: number, previous: number): string | null {
  if (previous === 0) return null;
  const v = Math.round(((current - previous) / Math.abs(previous)) * 10000) / 100;
  return `vs. anterior: ${v >= 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')}%`;
}

function monthLabel(key: string): string {
  return `${key.slice(5, 7)}/${key.slice(0, 4)}`;
}

function TotalRow({ label, gross, discounts, interests, net, strong }: { label: string; gross: number; discounts: number; interests: number; net: number; strong?: boolean }) {
  return (
    <tr className={`bg-slate-50/70 ${strong ? 'text-navy-900' : 'text-ink-700'}`}>
      <Td className={`text-xs ${strong ? 'font-bold' : 'font-semibold'}`}>{label}</Td>
      <Td className="text-right text-xs">—</Td>
      <Td className="text-right text-xs font-semibold">{formatCurrency(gross)}</Td>
      <Td className="text-right text-xs font-semibold">{formatCurrency(discounts)}</Td>
      <Td className="text-right text-xs font-semibold">{formatCurrency(interests)}</Td>
      <Td className={`text-right text-xs ${strong ? 'font-bold' : 'font-semibold'}`}>{formatCurrency(net)}</Td>
    </tr>
  );
}

function LineRow({ line }: { line: DreLine }) {
  return (
    <tr>
      <Td className="text-xs text-ink-700">{line.category_name}</Td>
      <Td className="text-right text-xs text-ink-500">{line.count}</Td>
      <Td className="text-right text-xs">{formatCurrency(line.gross)}</Td>
      <Td className="text-right text-xs text-ink-500">{formatCurrency(line.discounts)}</Td>
      <Td className="text-right text-xs text-ink-500">{formatCurrency(line.interests)}</Td>
      <Td className="text-right text-xs font-semibold text-navy-900">{formatCurrency(line.net)}</Td>
    </tr>
  );
}

export default async function FinanceiroRelatoriosPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const access = await requireModule('financeiro');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const sp = await searchParams;
  const user = access.user;
  const canExport = access.permissions.has('financeiro:export');
  const { from, to, basis } = normalizeReportPeriod({ de: sp.de, ate: sp.ate, base: sp.base });
  const dataBase = normalizeDataBase(sp.dataBase);

  const [dre, flow, aging, inad, margin, creditNotes] = await Promise.all([
    getDreReport(user.id, user.activeClinicId, { from, to, basis }),
    getCashFlowReport(user.id, user.activeClinicId, { from, to }),
    getAgingReport(user.id, user.activeClinicId, { dataBase }),
    getInadimplenciaReport(user.id, user.activeClinicId, { dataBase }),
    getProfessionalMarginReport(user.id, user.activeClinicId, { from, to, basis }),
    listCreditNotes(user.id, user.activeClinicId, { from, to }),
  ]);

  const revenueLines = dre.lines.filter((l) => l.type === 'receita');
  const expenseLines = dre.lines.filter((l) => l.type === 'despesa');
  const exportHref = (type: string) => `/api/financeiro/export?type=${type}&de=${from}&ate=${to}&base=${basis}`;
  const exportHrefDb = (type: string) => `/api/financeiro/export?type=${type}&dataBase=${dataBase}`;
  const resultTone = dre.result >= 0 ? 'success' : 'danger';
  const resultHint = variation(dre.result, dre.previous.result);
  const overdueTone = inad.rate > 10 ? 'danger' : inad.rate > 0 ? 'warning' : 'success';

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Gestão"
        title="Relatórios financeiros"
        description="DRE por categoria, margem por profissional, fluxo de caixa com projeção, inadimplência, aging e notas de crédito."
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/app/financeiro" variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar
            </ButtonLink>
            {canExport ? (
              <>
                <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25" href={exportHref('dre')}>
                  <Download className="h-3.5 w-3.5" /> DRE (CSV)
                </a>
                <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25" href={exportHref('cashflow')}>
                  <Download className="h-3.5 w-3.5" /> Fluxo (CSV)
                </a>
              </>
            ) : null}
          </div>
        }
      />

      <Card className="mb-5">
        <CardBody className="!p-4">
          <form method="get" action="/app/financeiro/relatorios" className="grid gap-2 md:grid-cols-5 items-end">
            <Field label="De" htmlFor="de"><Input id="de" name="de" type="date" defaultValue={from} /></Field>
            <Field label="Até" htmlFor="ate"><Input id="ate" name="ate" type="date" defaultValue={to} /></Field>
            <Field label="Base de apuração" htmlFor="base">
              <Select id="base" name="base" defaultValue={basis}>
                <option value="caixa">Caixa (pagos no período)</option>
                <option value="competencia">Competência (faturados no período)</option>
              </Select>
            </Field>
            <Field label="Data-base (inadimplência/aging)" htmlFor="dataBase">
              <Input id="dataBase" name="dataBase" type="date" defaultValue={dataBase} />
            </Field>
            <div className="flex gap-2">
              <button type="submit" className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800">Aplicar</button>
              <a href="/app/financeiro/relatorios" className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-700 hover:bg-sky-25">Limpar</a>
            </div>
          </form>
        </CardBody>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Receita líquida" value={formatCurrency(dre.revenue.net)} hint={variation(dre.revenue.net, dre.previous.revenue) ?? undefined} icon={Wallet} tone="success" />
        <StatCard label="Despesas" value={formatCurrency(dre.expense.net)} hint={variation(dre.expense.net, dre.previous.expense) ?? undefined} icon={Wallet} tone="danger" />
        <StatCard label="Resultado do período" value={formatCurrency(dre.result)} hint={resultHint ?? undefined} icon={TrendingUp} tone={resultTone as 'success' | 'danger'} />
        <StatCard label="Margem sobre receita" value={`${dre.margin.toFixed(1).replace('.', ',')}%`} hint={`Período anterior: ${formatCurrency(dre.previous.result)}`} icon={TrendingUp} tone="info" />
      </div>

      <Card className="mt-5">
        <CardHeader
          title="DRE — Demonstração do resultado"
          description={`De ${from.split('-').reverse().join('/')} a ${to.split('-').reverse().join('/')} • base ${basis === 'caixa' ? 'caixa (lançamentos pagos)' : 'competência (lançamentos do período)'}. Estornos e cancelamentos excluídos.`}
        />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Categoria</Th>
                  <Th className="text-right">Lançamentos</Th>
                  <Th className="text-right">Bruto</Th>
                  <Th className="text-right">Descontos</Th>
                  <Th className="text-right">Juros/Multas</Th>
                  <Th className="text-right">Líquido</Th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-mint-400/10">
                  <Td colSpan={6} className="text-xs font-bold uppercase tracking-wide text-navy-900">Receitas</Td>
                </tr>
                {revenueLines.length === 0 ? (
                  <tr><Td colSpan={6} className="px-4 py-6 text-center text-sm text-ink-500">Sem receitas no período.</Td></tr>
                ) : revenueLines.map((l) => <LineRow key={`r-${l.category_id ?? l.category_name}`} line={l} />)}
                <TotalRow label="Total de receitas" gross={dre.revenue.gross} discounts={dre.revenue.discounts} interests={dre.revenue.interests} net={dre.revenue.net} />
                <tr className="bg-sky-50/70">
                  <Td colSpan={6} className="text-xs font-bold uppercase tracking-wide text-navy-900">Despesas</Td>
                </tr>
                {expenseLines.length === 0 ? (
                  <tr><Td colSpan={6} className="px-4 py-6 text-center text-sm text-ink-500">Sem despesas no período.</Td></tr>
                ) : expenseLines.map((l) => <LineRow key={`d-${l.category_id ?? l.category_name}`} line={l} />)}
                <TotalRow label="Total de despesas" gross={dre.expense.gross} discounts={dre.expense.discounts} interests={dre.expense.interests} net={dre.expense.net} />
                <tr className={dre.result >= 0 ? 'bg-emerald-50' : 'bg-red-50'}>
                  <Td className="text-xs font-bold text-navy-900">RESULTADO (receita − despesa)</Td>
                  <Td className="text-right text-xs">—</Td>
                  <Td className="text-right text-xs">—</Td>
                  <Td className="text-right text-xs">—</Td>
                  <Td className="text-right text-xs">—</Td>
                  <Td className={`text-right text-sm font-bold ${dre.result >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCurrency(dre.result)}</Td>
                </tr>
              </tbody>
            </Table>
          </TableShell>
          <div className="border-t border-line px-4 py-3 text-xs text-ink-500">
            Período anterior ({dre.previous.from.split('-').reverse().join('/')} a {dre.previous.to.split('-').reverse().join('/')}): receitas {formatCurrency(dre.previous.revenue)} • despesas {formatCurrency(dre.previous.expense)} • resultado {formatCurrency(dre.previous.result)}
            {resultHint ? <span className="ml-1 font-semibold text-navy-900">({resultHint})</span> : null}
          </div>
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader
          title="Margem por profissional"
          description={`Receita − despesa vinculadas ao profissional • de ${from.split('-').reverse().join('/')} a ${to.split('-').reverse().join('/')} • base ${basis === 'caixa' ? 'caixa' : 'competência'}. Estornos e cancelamentos excluídos.`}
          action={canExport ? <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25" href={exportHref('professional')}><Download className="h-3.5 w-3.5" /> CSV</a> : null}
        />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Profissional</Th>
                  <Th className="text-right">Lançamentos</Th>
                  <Th className="text-right">Receita</Th>
                  <Th className="text-right">Despesa</Th>
                  <Th className="text-right">Resultado</Th>
                  <Th className="text-right">Margem</Th>
                </tr>
              </thead>
              <tbody>
                {margin.rows.length === 0 ? (
                  <tr><Td colSpan={6} className="px-4 py-6 text-center text-sm text-ink-500">Sem lançamentos no período.</Td></tr>
                ) : margin.rows.map((r) => (
                  <tr key={r.professional_id ?? 'sem-profissional'}>
                    <Td className="text-xs font-semibold text-navy-900">{r.professional_name}</Td>
                    <Td className="text-right text-xs text-ink-700">{r.count}</Td>
                    <Td className="text-right text-xs text-emerald-700">{formatCurrency(r.revenue)}</Td>
                    <Td className="text-right text-xs text-red-700">{formatCurrency(r.expense)}</Td>
                    <Td className={`text-right text-xs font-semibold ${r.result >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCurrency(r.result)}</Td>
                    <Td className="text-right text-xs font-semibold text-navy-900">{r.margin.toFixed(1).replace('.', ',')}%</Td>
                  </tr>
                ))}
                <tr className="bg-slate-50/70">
                  <Td className="text-xs font-bold text-navy-900">TOTAL</Td>
                  <Td className="text-right text-xs font-bold">{margin.totals.count}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(margin.totals.revenue)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(margin.totals.expense)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(margin.totals.result)}</Td>
                  <Td className="text-right text-xs font-bold">{margin.totals.margin.toFixed(1).replace('.', ',')}%</Td>
                </tr>
              </tbody>
            </Table>
          </TableShell>
          <div className="border-t border-line px-4 py-3 text-xs text-ink-500">
            Sem profissional atribuído: receita {formatCurrency(margin.unattributed.revenue)} • despesa {formatCurrency(margin.unattributed.expense)} (lançamentos sem vínculo ficam em “Sem profissional”).
          </div>
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader
          title="Fluxo de caixa"
          description={`Realizado por mês + projeção dos títulos em aberto (vencidos somados ao 1º mês). Horizonte de ${flow.months.length} mês(es).`}
          action={canExport ? <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25" href={exportHref('cashflow')}><Download className="h-3.5 w-3.5" /> CSV</a> : null}
        />
        <CardBody className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 text-xs text-ink-600">
            <span>Saldo inicial (realizado antes do período): <span className="font-bold text-navy-900">{formatCurrency(flow.openingBalance)}</span></span>
            <span>Saldo final realizado: <span className="font-bold text-navy-900">{formatCurrency(flow.finalRealized)}</span> • projetado: <span className="font-bold text-navy-900">{formatCurrency(flow.finalProjected)}</span></span>
          </div>
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Mês</Th>
                  <Th className="text-right">Entradas</Th>
                  <Th className="text-right">Saídas</Th>
                  <Th className="text-right">Resultado</Th>
                  <Th className="text-right">Prev. entradas</Th>
                  <Th className="text-right">Prev. saídas</Th>
                  <Th className="text-right">Saldo acumulado</Th>
                  <Th className="text-right">Saldo projetado</Th>
                </tr>
              </thead>
              <tbody>
                {flow.months.map((m) => (
                  <tr key={m.month}>
                    <Td className="text-xs font-semibold text-navy-900">{monthLabel(m.month)}</Td>
                    <Td className="text-right text-xs text-emerald-700">{formatCurrency(m.inflow)}</Td>
                    <Td className="text-right text-xs text-red-700">{formatCurrency(m.outflow)}</Td>
                    <Td className={`text-right text-xs font-semibold ${m.inflow - m.outflow >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCurrency(m.inflow - m.outflow)}</Td>
                    <Td className="text-right text-xs text-ink-500">{formatCurrency(m.projInflow)}</Td>
                    <Td className="text-right text-xs text-ink-500">{formatCurrency(m.projOutflow)}</Td>
                    <Td className="text-right text-xs font-semibold text-navy-900">{formatCurrency(m.balanceRealized)}</Td>
                    <Td className="text-right text-xs font-semibold text-navy-900">{formatCurrency(m.balanceProjected)}</Td>
                  </tr>
                ))}
                <tr className="bg-slate-50/70">
                  <Td className="text-xs font-bold text-navy-900">Total</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(flow.totals.inflow)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(flow.totals.outflow)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(flow.totals.inflow - flow.totals.outflow)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(flow.totals.projInflow)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(flow.totals.projOutflow)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(flow.finalRealized)}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(flow.finalProjected)}</Td>
                </tr>
              </tbody>
            </Table>
          </TableShell>
          <div className="border-t border-line px-4 py-3 text-xs text-ink-500">
            <Badge tone="info">Projeção</Badge> considera pendentes e atrasados com vencimento até {to.split('-').reverse().join('/')} (valor restante). Títulos já vencidos antes do início do período entram no primeiro mês.
          </div>
        </CardBody>
      </Card>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Contas a receber em atraso"
          value={formatCurrency(inad.totalOverdue)}
          hint={`${inad.overdueCount} título(s) vencido(s) em ${dataBase.split('-').reverse().join('/')}`}
          icon={AlertTriangle}
          tone={overdueTone as 'success' | 'warning' | 'danger'}
        />
        <StatCard label="A vencer" value={formatCurrency(inad.totalUpcoming)} hint={`${Math.max(inad.openCount - inad.overdueCount, 0)} título(s) em aberto sem vencer`} icon={Hourglass} tone="info" />
        <StatCard label="Taxa de inadimplência" value={`${inad.rate.toFixed(1).replace('.', ',')}%`} hint={`Ticket médio: ${formatCurrency(inad.avgTicket)}`} icon={TrendingUp} tone={overdueTone as 'success' | 'warning' | 'danger'} />
        <StatCard label="Pacientes inadimplentes" value={inad.patientCount} hint="Com pelo menos 1 título vencido" icon={Users} tone={inad.patientCount > 0 ? 'warning' : 'success'} />
      </div>

      <Card className="mt-5">
        <CardHeader
          title="Aging de contas a receber"
          description={`Snapshot na data-base ${dataBase.split('-').reverse().join('/')} • títulos de receita em aberto (pendentes e atrasados), valor restante.`}
          action={canExport ? <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25" href={exportHrefDb('aging')}><Download className="h-3.5 w-3.5" /> CSV</a> : null}
        />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Faixa de vencimento</Th>
                  <Th className="text-right">Títulos</Th>
                  <Th className="text-right">Valor</Th>
                  <Th className="text-right">% do total</Th>
                </tr>
              </thead>
              <tbody>
                {aging.buckets.map((b) => (
                  <tr key={b.key}>
                    <Td className="text-xs font-semibold text-navy-900">{b.label}</Td>
                    <Td className="text-right text-xs text-ink-700">{b.count}</Td>
                    <Td className={`text-right text-xs font-semibold ${b.key === 'a_vencer' ? 'text-navy-900' : 'text-red-700'}`}>
                      {formatCurrency(b.amount)}
                    </Td>
                    <Td className="text-right text-xs text-ink-500">{b.percent.toFixed(1).replace('.', ',')}%</Td>
                  </tr>
                ))}
                <tr className="bg-slate-50/70">
                  <Td className="text-xs font-bold text-navy-900">Total em aberto</Td>
                  <Td className="text-right text-xs font-bold">{aging.openCount}</Td>
                  <Td className="text-right text-xs font-bold">{formatCurrency(aging.totalOpen)}</Td>
                  <Td className="text-right text-xs font-bold">100,0%</Td>
                </tr>
                <tr className="bg-red-50/70">
                  <Td className="text-xs font-bold text-red-700">Dos quais vencidos</Td>
                  <Td className="text-right text-xs font-bold text-red-700">{aging.overdueCount}</Td>
                  <Td className="text-right text-xs font-bold text-red-700">{formatCurrency(aging.totalOverdue)}</Td>
                  <Td className="text-right text-xs font-bold text-red-700">
                    {aging.totalOpen > 0 ? `${((aging.totalOverdue / aging.totalOpen) * 100).toFixed(1).replace('.', ',')}%` : '0,0%'}
                  </Td>
                </tr>
              </tbody>
            </Table>
          </TableShell>
          <div className="border-t border-line px-4 py-3">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wide text-ink-400">Vencidos por categoria</p>
            <TableShell>
              <Table>
                <thead>
                  <tr>
                    <Th>Categoria</Th>
                    <Th className="text-right">Títulos</Th>
                    <Th className="text-right">Em atraso</Th>
                    <Th className="text-right">Vencimento mais antigo</Th>
                  </tr>
                </thead>
                <tbody>
                  {aging.byCategory.length === 0 ? (
                    <tr><Td colSpan={4} className="px-4 py-4 text-center text-xs text-ink-500">Nenhum título vencido na data-base.</Td></tr>
                  ) : (
                    aging.byCategory.map((c) => (
                      <tr key={c.category_name}>
                        <Td className="text-xs font-semibold text-navy-900">{c.category_name}</Td>
                        <Td className="text-right text-xs text-ink-700">{c.count}</Td>
                        <Td className="text-right text-xs font-semibold text-red-700">{formatCurrency(c.amount)}</Td>
                        <Td className="text-right text-xs text-ink-500">{c.oldest_due ? formatDate(c.oldest_due) : '—'}</Td>
                      </tr>
                    ))
                  )}
                </tbody>
              </Table>
            </TableShell>
          </div>
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader
          title="Inadimplência por paciente"
          description={`${inad.patientCount} paciente(s) com título vencido em ${dataBase.split('-').reverse().join('/')} • ordenado por valor em atraso.`}
          action={canExport ? <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25" href={exportHrefDb('inadimplencia')}><Download className="h-3.5 w-3.5" /> CSV</a> : null}
        />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Paciente</Th>
                  <Th className="text-right">Títulos</Th>
                  <Th className="text-right">Em atraso</Th>
                  <Th className="text-right">Vencimento mais antigo</Th>
                  <Th className="text-right">Dias em atraso</Th>
                </tr>
              </thead>
              <tbody>
                {inad.patients.length === 0 ? (
                  <tr><Td colSpan={5} className="px-4 py-6 text-center text-sm text-ink-500">Nenhuma conta a receber vencida. 🎉</Td></tr>
                ) : (
                  inad.patients.slice(0, 20).map((p) => (
                    <tr key={p.patient_id ?? 'sem-paciente'}>
                      <Td className="text-xs font-semibold text-navy-900">{p.patient_name}</Td>
                      <Td className="text-right text-xs text-ink-700">{p.count}</Td>
                      <Td className="text-right text-xs font-semibold text-red-700">{formatCurrency(p.amount)}</Td>
                      <Td className="text-right text-xs text-ink-500">{p.oldest_due ? formatDate(p.oldest_due) : '—'}</Td>
                      <Td className="text-right text-xs">
                        <span className={p.days_overdue > 90 ? 'font-bold text-red-700' : p.days_overdue > 60 ? 'font-semibold text-red-700' : 'text-ink-700'}>
                          {p.days_overdue}
                        </span>
                      </Td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </TableShell>
          {inad.patients.length > 20 ? (
            <div className="border-t border-line px-4 py-3 text-xs text-ink-500">
              Exibindo os 20 maiores de {inad.patients.length} pacientes inadimplentes. Exporte o CSV para a lista completa.
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card className="mt-5">
        <CardHeader
          title="Notas de crédito"
          description={`${creditNotes.count} nota(s) emitida(s) entre ${from.split('-').reverse().join('/')} e ${to.split('-').reverse().join('/')} • total ${formatCurrency(creditNotes.total)}. Cada nota cancela o lançamento original com um lançamento compensatório.`}
          action={canExport ? <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25" href={exportHref('credit_notes')}><Download className="h-3.5 w-3.5" /> CSV</a> : null}
        />
        <CardBody className="p-0">
          {creditNotes.items.length === 0 ? (
            <div className="px-4 py-6 text-center text-sm text-ink-500">Nenhuma nota de crédito no período.</div>
          ) : (
            <TableShell>
              <Table>
                <thead>
                  <tr>
                    <Th>Nº</Th>
                    <Th>Emitida em</Th>
                    <Th>Lançamento original</Th>
                    <Th className="hidden lg:table-cell">Paciente</Th>
                    <Th className="hidden xl:table-cell">Profissional</Th>
                    <Th className="text-right">Valor</Th>
                    <Th className="hidden xl:table-cell">Motivo</Th>
                  </tr>
                </thead>
                <tbody>
                  {creditNotes.items.map((n) => (
                    <tr key={n.id}>
                      <Td className="text-xs font-bold text-navy-900">Nº {n.note_number}</Td>
                      <Td className="text-xs text-ink-700">{n.issued_at.slice(0, 10).split('-').reverse().join('/')}</Td>
                      <Td className="text-xs text-ink-700">{n.transaction_description}</Td>
                      <Td className="hidden lg:table-cell text-xs text-ink-600">{n.patient_name ?? '—'}</Td>
                      <Td className="hidden xl:table-cell text-xs text-ink-600">{n.professional_name ?? '—'}</Td>
                      <Td className="text-right text-xs font-semibold text-navy-900">{formatCurrency(Number(n.amount))}</Td>
                      <Td className="hidden xl:table-cell text-[11px] text-ink-500">{n.reason}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableShell>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
