import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Card, CardBody } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { StatCard } from '@/components/ui/stat-card';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  CreditCard,
  Download,
  Plus,
  QrCode,
  Receipt,
  XCircle,
} from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import {
  CHARGE_METHOD_LABELS,
  CHARGE_STATUSES,
  CHARGE_STATUS_LABELS,
  getChargeSummary,
  listCharges,
} from '@/lib/clinic/payments';
import {
  cancelChargeAction,
  simulateChargeEventAction,
} from '@/lib/clinic/actions/payments';
import { getPaymentProvider } from '@/lib/clinic/payments/provider';
import { formatCurrency, formatDateTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Cobranças · Financeiro · ClinicOS' };

const STATUS_OPTIONS = [
  { value: '', label: 'Todos os status' },
  ...CHARGE_STATUSES.map((s) => ({ value: s, label: CHARGE_STATUS_LABELS[s] })),
];

const METHOD_OPTIONS = [
  { value: '', label: 'Todos os meios' },
  { value: 'pix', label: 'Pix' },
  { value: 'cartao_credito', label: 'Cartão de crédito' },
];

function ChargeRowActions({
  chargeId,
  status,
  provider,
  canManage,
}: {
  chargeId: string;
  status: string;
  provider: string;
  canManage: boolean;
}) {
  const isOpen = status === 'pendente' || status === 'processando';
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <a
        href={`/app/financeiro/cobrancas/${chargeId}`}
        className="inline-flex h-8 items-center rounded-lg border border-line bg-white px-2.5 text-xs font-semibold text-navy-900 transition hover:bg-sky-25"
      >
        Detalhe
      </a>
      {canManage && isOpen ? (
        <>
          <form action={simulateChargeEventAction} className="inline">
            <input type="hidden" name="chargeId" value={chargeId} />
            <input type="hidden" name="kind" value="paid" />
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50"
              title={provider === 'mock' ? 'Simular confirmação (mock)' : 'Confirmar pagamento'}
            >
              <CheckCircle2 className="h-3 w-3" /> Confirmar
            </button>
          </form>
          <form action={simulateChargeEventAction} className="inline">
            <input type="hidden" name="chargeId" value={chargeId} />
            <input type="hidden" name="kind" value="failed" />
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-semibold text-ink-600 transition hover:bg-sky-25"
              title="Simular recusa/falha"
            >
              <XCircle className="h-3 w-3" /> Recusar
            </button>
          </form>
          <form action={cancelChargeAction} className="inline">
            <input type="hidden" name="chargeId" value={chargeId} />
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 transition hover:bg-red-50"
            >
              <Ban className="h-3 w-3" /> Cancelar
            </button>
          </form>
        </>
      ) : null}
    </div>
  );
}

export default async function ChargesPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; status?: string; method?: string; q?: string }>;
}) {
  const access = await requireModule('financeiro');
  if (!access.allowed || !access.permissions.has('financeiro:view')) {
    return <AccessRestricted homeHref="/app/financeiro" homeLabel="Voltar" />;
  }
  const sp = await searchParams;
  const canManage = access.permissions.has('financeiro:cobrancas');
  const canExport = access.permissions.has('financeiro:export');

  const status = CHARGE_STATUSES.includes(sp.status as never) ? (sp.status ?? '') : '';
  const method = ['pix', 'cartao_credito'].includes(sp.method ?? '') ? (sp.method ?? '') : '';
  const q = (sp.q ?? '').slice(0, 80);

  const [charges, summary] = await Promise.all([
    listCharges(access.user.id, access.user.activeClinicId, { status, method, search: q }),
    getChargeSummary(access.user.id, access.user.activeClinicId),
  ]);
  const providerName = getPaymentProvider().name;

  const exportHref = (() => {
    const params = new URLSearchParams({ type: 'charges' });
    if (status) params.set('status', status);
    if (method) params.set('method', method);
    if (q) params.set('q', q);
    return `/api/financeiro/export?${params.toString()}`;
  })();

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Financeiro"
        title="Cobranças"
        description="Cobranças Pix e cartão com QR Code, baixa automática no título e conciliação de taxas."
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/app/financeiro" variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Financeiro
            </ButtonLink>
            <ButtonLink href="/app/financeiro/cobrancas/conciliacao" variant="outline" size="sm">
              <Receipt className="h-3.5 w-3.5" />
              Conciliação
            </ButtonLink>
            {canExport ? (
              <a
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25"
                href={exportHref}
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </a>
            ) : null}
            {canManage ? (
              <ButtonLink href="/app/financeiro/cobrancas/nova" size="sm">
                <Plus className="h-3.5 w-3.5" />
                Nova cobrança
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Recebido (líquido)"
          value={formatCurrency(summary.netReceived)}
          hint={`${formatCurrency(summary.paidAmount)} bruto · ${formatCurrency(summary.paidFees)} em taxas`}
          icon={QrCode}
          tone="success"
        />
        <StatCard
          label="Em aberto"
          value={summary.openCount}
          hint={`${formatCurrency(summary.openAmount)} aguardando pagamento`}
          icon={CreditCard}
          tone={summary.openCount > 0 ? 'warning' : 'success'}
        />
        <StatCard
          label="Processando"
          value={summary.processingCount}
          hint="Cartões aguardando confirmação"
          icon={CreditCard}
          tone={summary.processingCount > 0 ? 'info' : 'navy'}
        />
        <StatCard
          label="Falhas e expiradas"
          value={summary.failedCount + summary.expiredCount}
          hint={`${summary.refundedCount} estornada(s) · ${formatCurrency(summary.refundedAmount)}`}
          icon={Ban}
          tone={summary.failedCount + summary.expiredCount > 0 ? 'danger' : 'navy'}
        />
      </div>

      <Card>
        <CardBody className="p-0">
          <form
            method="get"
            action="/app/financeiro/cobrancas"
            className="flex flex-wrap items-end gap-2 border-b border-line p-4"
          >
            <Field label="Status" htmlFor="status" className="w-48">
              <Select id="status" name="status" defaultValue={status}>
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Meio" htmlFor="method" className="w-48">
              <Select id="method" name="method" defaultValue={method}>
                {METHOD_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Busca" htmlFor="q" className="w-64">
              <Input id="q" name="q" defaultValue={q} placeholder="Descrição, paciente, título…" />
            </Field>
            <button
              type="submit"
              className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800"
            >
              Filtrar
            </button>
            <a
              href="/app/financeiro/cobrancas"
              className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-700 transition hover:bg-sky-25"
            >
              Limpar
            </a>
          </form>
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Descrição</Th>
                  <Th>Meio</Th>
                  <Th className="text-right">Valor</Th>
                  <Th className="text-right">Taxa</Th>
                  <Th className="text-right">Líquido</Th>
                  <Th>Status</Th>
                  <Th>Criada</Th>
                  <Th>Ações</Th>
                </tr>
              </thead>
              <tbody>
                {charges.length === 0 ? (
                  <TableEmpty colSpan={8}>
                    Nenhuma cobrança{status || method || q ? ' com estes filtros' : ''}. Crie a primeira em “Nova cobrança”.
                  </TableEmpty>
                ) : (
                  charges.map((c) => (
                    <tr key={c.id}>
                      <Td>
                        <p className="text-xs font-semibold text-navy-900">
                          {c.description ?? 'Cobrança de pagamento'}
                        </p>
                        <p className="text-[11px] text-ink-500">
                          {c.patient_name ?? (c.transaction_description ?? 'Sem paciente/vínculo')}
                          {c.paid_at ? ` · pago ${formatDateTime(c.paid_at)}` : ''}
                        </p>
                      </Td>
                      <Td>
                        <Badge tone={c.method === 'pix' ? 'mint' : 'navy'}>
                          {CHARGE_METHOD_LABELS[c.method] ?? c.method}
                        </Badge>
                      </Td>
                      <Td className="text-right text-xs font-semibold text-navy-900">
                        {formatCurrency(c.amount)}
                      </Td>
                      <Td className="text-right text-xs text-ink-500">
                        {formatCurrency(c.fee_amount)}
                      </Td>
                      <Td className="text-right text-xs font-semibold text-emerald-700">
                        {formatCurrency(c.net_amount)}
                      </Td>
                      <Td>
                        <StatusBadge status={c.status} />
                        {c.status === 'estornada' ? (
                          <p className="mt-0.5 text-[11px] text-ink-400">
                            estorno {formatCurrency(c.refunded_amount)}
                          </p>
                        ) : null}
                      </Td>
                      <Td className="text-xs text-ink-500">{formatDateTime(c.created_at)}</Td>
                      <Td>
                        <ChargeRowActions
                          chargeId={c.id}
                          status={c.status}
                          provider={c.provider}
                          canManage={canManage}
                        />
                      </Td>
                    </tr>
                  ))
                )}
              </tbody>
            </Table>
          </TableShell>
          {charges.length >= 200 ? (
            <div className="border-t border-line px-4 py-3 text-xs text-ink-500">
              Exibindo as 200 cobranças mais recentes. Use os filtros para refinar.
            </div>
          ) : null}
        </CardBody>
      </Card>

      <p className="text-xs text-ink-500">
        Provedor ativo: <strong>{providerName}</strong> · Pagamento confirmado baixa o
        título vinculado e lança a despesa “Taxas de pagamento” automaticamente.
      </p>
    </div>
  );
}
