import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { StatCard } from '@/components/ui/stat-card';
import { ArrowLeft, Download } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getReconciliation } from '@/lib/clinic/payments';
import { formatCurrency, formatDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Conciliação de pagamentos · Financeiro · ClinicOS' };
export const dynamic = 'force-dynamic';

function defaultPeriod(): { de: string; ate: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const today = `${year}-${month}-${String(now.getDate()).padStart(2, '0')}`;
  const first = `${year}-${month}-01`;
  return { de: first, ate: today };
}

export default async function ReconciliationPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; de?: string; ate?: string }>;
}) {
  const access = await requireModule('financeiro');
  if (!access.allowed || !access.permissions.has('financeiro:view')) {
    return <AccessRestricted homeHref="/app/financeiro" homeLabel="Voltar" />;
  }
  const canExport = access.permissions.has('financeiro:export');
  const sp = await searchParams;
  const period = defaultPeriod();
  const de = sp.de && /^\d{4}-\d{2}-\d{2}$/.test(sp.de) ? sp.de : period.de;
  const ate = sp.ate && /^\d{4}-\d{2}-\d{2}$/.test(sp.ate) ? sp.ate : period.ate;

  const reconciliation = await getReconciliation(access.user.id, access.user.activeClinicId, { de, ate });

  const exportHref = `/api/financeiro/export?type=reconciliation&de=${de}&ate=${ate}`;

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Financeiro"
        title="Conciliação de pagamentos"
        description="Cobranças pagas vs. despesas de taxa do gateway no período."
        actions={
          <div className="flex gap-2">
            <ButtonLink href="/app/financeiro/cobrancas" variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Cobranças
            </ButtonLink>
            {canExport ? (
              <a className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25" href={exportHref}>
                <Download className="h-3.5 w-3.5" /> CSV
              </a>
            ) : null}
          </div>
        }
      />

      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <form method="get" action="/app/financeiro/cobrancas/conciliacao" className="grid gap-2 md:grid-cols-3 items-end rounded-xl border border-line bg-white p-4">
        <Field label="De" htmlFor="de">
          <Input id="de" name="de" type="date" defaultValue={de} />
        </Field>
        <Field label="Até" htmlFor="ate">
          <Input id="ate" name="ate" type="date" defaultValue={ate} />
        </Field>
        <div className="flex gap-2">
          <button
            type="submit"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800"
          >
            Aplicar
          </button>
          <a
            href="/app/financeiro/cobrancas/conciliacao"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-700 transition hover:bg-sky-25"
          >
            Limpar
          </a>
        </div>
      </form>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Cobranças pagas" value={reconciliation.paidCount} hint={`${formatCurrency(reconciliation.gross)} gross`} icon={Download} tone="navy" />
        <StatCard label="Líquido recebido" value={formatCurrency(reconciliation.net)} hint={`${formatCurrency(reconciliation.fees)} em taxas`} icon={Download} tone="success" />
        <StatCard label="Taxas registradas" value={formatCurrency(reconciliation.fees)} hint={`${formatCurrency(reconciliation.feeExpenses)} como despesas`} icon={Download} tone="warning" />
        <StatCard
          label="Diferença"
          value={formatCurrency(reconciliation.feeDifference)}
          hint={Math.abs(reconciliation.feeDifference) < 0.005 ? 'Sem divergência' : 'Taxa cobrada sem registro de despesa'}
          icon={Download}
          tone={Math.abs(reconciliation.feeDifference) < 0.005 ? 'success' : 'danger'}
        />
      </div>

      <Card>
        <CardHeader title="Por meio de pagamento" description={`Período ${reconciliation.from} a ${reconciliation.to}`} />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Meio</Th>
                  <Th className="text-right">Cobranças</Th>
                  <Th className="text-right">Valor bruto</Th>
                  <Th className="text-right">Taxas</Th>
                  <Th className="text-right">Líquido</Th>
                  <Th className="text-right">Estornos</Th>
                </tr>
              </thead>
              <tbody>
                {reconciliation.byMethod.length === 0 ? (
                  <TableEmpty colSpan={6}>Nenhuma cobrança paga no período.</TableEmpty>
                ) : (
                  reconciliation.byMethod.map((l) => (
                    <tr key={l.method}>
                      <Td className="text-xs font-semibold text-navy-900">{l.method === 'pix' ? 'Pix' : 'Cartão de crédito'}</Td>
                      <Td className="text-right text-xs text-ink-700">{l.count}</Td>
                      <Td className="text-right text-xs font-semibold">{formatCurrency(l.gross)}</Td>
                      <Td className="text-right text-xs text-ink-500">{formatCurrency(l.fees)}</Td>
                      <Td className="text-right text-xs font-semibold text-emerald-700">{formatCurrency(l.net)}</Td>
                      <Td className="text-right text-xs text-ink-500">{formatCurrency(l.refunded)}</Td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </TableShell>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Despesas de taxa registradas" description="Lançadas automaticamente no recebimento via origin_type=integracao_externa." />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Lançamento</Th>
                  <Th>Origem</Th>
                  <Th className="text-right">Valor</Th>
                  <Th>Data</Th>
                </tr>
              </thead>
              <tbody>
                {reconciliation.feeExpensesList.length === 0 ? (
                  <TableEmpty colSpan={4}>Nenhuma taxa registrada no período.</TableEmpty>
                ) : (
                  reconciliation.feeExpensesList.map((f) => (
                    <tr key={f.id}>
                      <Td className="text-xs font-semibold text-navy-900">{f.description}</Td>
                      <Td className="text-xs text-ink-500">{f.origin_id ? f.origin_id.slice(0, 8) : '—'}</Td>
                      <Td className="text-right text-xs font-semibold text-red-700">{formatCurrency(f.amount)}</Td>
                      <Td className="text-xs text-ink-500">{f.paid_at ? formatDate(f.paid_at) : '—'}</Td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
