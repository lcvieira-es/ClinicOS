import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Building, ClipboardCheck, FileText, ShieldCheck } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getDashboard, listExpiringContracts, listPendingCoverages } from '@/lib/clinic/convenios-data';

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
  const [d, expiring, pending] = await Promise.all([
    getDashboard(ctx), listExpiringContracts(ctx), listPendingCoverages(ctx),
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
