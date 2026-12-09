import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Building, ClipboardCheck, FileText, Gavel, ShieldCheck } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getDashboard, listExpiringContracts, listPendingCoverages } from '@/lib/clinic/convenios-data';
import { getGlosaByReason, getGlosaSummary, glosaReasonLabel } from '@/lib/clinic/convenios-glosas';
import { formatCurrency } from '@/lib/format';

export const metadata: Metadata = { title: 'Relatórios · Convênios · ClinicOS' };

export default async function RelatoriosPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('convenios:relatorios')) return <AccessRestricted homeHref="/app/convenios" homeLabel="Voltar ao dashboard" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [d, expiring, pending, glosaSummary, glosaByReason] = await Promise.all([
    getDashboard(ctx), listExpiringContracts(ctx), listPendingCoverages(ctx),
    getGlosaSummary(ctx), getGlosaByReason(ctx),
  ]);
  const money = (v: string) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios" title="Relatórios" description="Indicadores calculados a partir dos dados reais da clínica." />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Operadoras ativas" value={d.insurersActive} hint={`${d.insurers} cadastradas`} icon={Building} tone="navy" />
        <StatCard label="Planos ativos" value={d.plansActive} hint={`${d.plans} cadastrados`} icon={ShieldCheck} tone="mint" />
        <StatCard label="Procedimentos cobertos" value={d.coverages} hint={`${d.coveragesAuth} exigem autorização`} icon={FileText} tone="info" />
        <StatCard label="Autorizações" value={d.authorizations} icon={ClipboardCheck} tone="warning" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card><CardHeader title="Guia faturamento" description="Valores a partir das guias registradas" /><CardBody>
          <dl className="space-y-2 text-[15px]">
            <div className="flex justify-between"><dt className="text-ink-500">Apresentado</dt><dd className="font-bold text-navy-900">{money(d.claimsPresented)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Aprovado</dt><dd className="font-bold text-navy-900">{money(d.claimsApproved)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Itens de tabela</dt><dd className="font-bold text-navy-900">{d.priceItems}</dd></div>
          </dl>
        </CardBody></Card>
        <Card><CardHeader title="Contratos" description="Situação contratual" /><CardBody>
          <dl className="space-y-2 text-[15px]">
            <div className="flex justify-between"><dt className="text-ink-500">Vigentes</dt><dd className="font-bold text-navy-900">{d.contractsActive}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Vencendo em 30 dias</dt><dd className="font-bold text-navy-900">{d.contractsExpiring}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Encerrados/cancelados</dt><dd className="font-bold text-navy-900">{d.contractsEnded}</dd></div>
          </dl>
        </CardBody></Card>
      </div>

      <Card>
        <CardHeader
          title="Glosas"
          description={`${glosaSummary.total} glosa(s) · ${glosaSummary.openCount} abertas · ${glosaSummary.contestedCount} contestadas${glosaSummary.overdueCount > 0 ? ` · ${glosaSummary.overdueCount} com prazo vencido` : ''}`}
        />
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-line p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Valor glosado</p>
              <p className="mt-1 text-lg font-bold text-red-700">{formatCurrency(glosaSummary.amountTotal)}</p>
            </div>
            <div className="rounded-xl border border-line p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Em aberto</p>
              <p className="mt-1 text-lg font-bold text-navy-900">{formatCurrency(glosaSummary.amountOpen)}</p>
            </div>
            <div className="rounded-xl border border-line p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Recuperado</p>
              <p className="mt-1 text-lg font-bold text-emerald-700">{formatCurrency(glosaSummary.recovered)}</p>
            </div>
            <div className="rounded-xl border border-line p-3">
              <p className="text-[11px] font-bold uppercase tracking-wide text-ink-400">Taxa de recuperação</p>
              <p className="mt-1 text-lg font-bold text-navy-900">
                {glosaSummary.amountTotal > 0
                  ? `${((glosaSummary.recovered / glosaSummary.amountTotal) * 100).toFixed(1).replace('.', ',')}%`
                  : '—'}
              </p>
            </div>
          </div>
          <div className="mt-4">
            <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-ink-400">
              <Gavel className="h-3.5 w-3.5" /> Por motivo
            </p>
            <TableShell>
              <Table>
                <thead>
                  <tr>
                    <Th>Motivo</Th>
                    <Th className="text-right">Quantidade</Th>
                    <Th className="text-right">Glosado</Th>
                    <Th className="text-right">Recuperado</Th>
                  </tr>
                </thead>
                <tbody>
                  {glosaByReason.length === 0 ? (
                    <TableEmpty colSpan={4}>Sem glosas registradas.</TableEmpty>
                  ) : (
                    glosaByReason.map((r) => (
                      <tr key={r.reason_category}>
                        <Td className="text-xs font-semibold text-navy-900">{glosaReasonLabel(r.reason_category)}</Td>
                        <Td className="text-right text-xs text-ink-700">{r.count}</Td>
                        <Td className="text-right text-xs font-semibold text-red-700">{formatCurrency(r.amount)}</Td>
                        <Td className="text-right text-xs text-emerald-700">{formatCurrency(r.recovered)}</Td>
                      </tr>
                    ))
                  )}
                </tbody>
              </Table>
            </TableShell>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Contratos próximos do vencimento" />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Contrato</Th><Th>Operadora</Th><Th>Vencimento</Th></tr></thead><tbody>
            {expiring.length === 0 ? <TableEmpty colSpan={3}>Nenhum contrato próximo do vencimento.</TableEmpty> : expiring.map((c) => (
              <tr key={String(c.id)}><Td>{String(c.number)}</Td><Td>{String(c.insurer_name)}</Td><Td>{String(c.end_date)}</Td></tr>
            ))}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Planos com pendências de cobertura" />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Plano</Th><Th>Total de coberturas</Th><Th>Sem código TUSS</Th></tr></thead><tbody>
            {pending.length === 0 ? <TableEmpty colSpan={3}>Nenhuma pendência.</TableEmpty> : pending.map((p) => (
              <tr key={String(p.id)}><Td>{String(p.plan_name)}</Td><Td>{String(p.total)}</Td><Td>{String(p.without_tuss)}</Td></tr>
            ))}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
