import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { formatCurrency, formatDateTime } from '@/lib/format';
import Link from 'next/link';
import {
  Ban,
  CheckCircle2,
  CreditCard,
  QrCode,
  Receipt,
} from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getChargeDetail } from '@/lib/clinic/payments';
import {
  cancelChargeAction,
  simulateChargeEventAction,
} from '@/lib/clinic/actions/payments';
import { getPaymentProvider } from '@/lib/clinic/payments/provider';

export const metadata: Metadata = { title: 'Cobrança · Financeiro · ClinicOS' };
export const dynamic = 'force-dynamic';

export default async function ChargeDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('financeiro');
  if (!access.allowed || !access.permissions.has('financeiro:view')) {
    return <AccessRestricted homeHref="/app/financeiro" homeLabel="Voltar" />;
  }
  const { id } = await params;
  const sp = await searchParams;
  const canManage = access.permissions.has('financeiro:cobrancas');

  const { charge, events } = await getChargeDetail(access.user.id, access.user.activeClinicId, id);

  if (!charge) {
    return (
      <div className="animate-fade">
        <Card>
          <CardBody className="py-12 text-center">
            <p className="text-sm text-ink-500">Cobrança não encontrada para esta clínica.</p>
            <div className="mt-4 flex justify-center gap-2">
              <ButtonLink href="/app/financeiro/cobrancas" variant="outline" size="sm">
                Voltar para cobranças
              </ButtonLink>
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  const provider = getPaymentProvider();
  const qrDataUrl = charge.provider_payload && typeof charge.provider_payload === 'object'
    ? String((charge.provider_payload as Record<string, unknown>).qr_data_url ?? '')
    : '';
  const qrText = charge.qr_code_text ?? '';
  const expiresAt =
    charge.expires_at && !Number.isNaN(Date.parse(charge.expires_at))
      ? formatDateTime(charge.expires_at)
      : null;

  const isOpen = charge.status === 'pendente' || charge.status === 'processando';

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Financeiro"
        title={`Cobrança · ${provider.name}`}
        description={
          charge.status === 'paga'
            ? `Paga via ${charge.method === 'pix' ? 'Pix' : 'Cartão de crédito'} · taxa ${formatCurrency(charge.fee_amount)} · líquido ${formatCurrency(charge.net_amount)}`
            : `Cobranca em andamento · valor ${formatCurrency(charge.amount)} · taxa ${formatCurrency(charge.fee_amount)}`
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/app/financeiro/cobrancas" variant="outline" size="sm">
              Voltar
            </ButtonLink>
            {canManage ? (
              <ButtonLink href="/app/financeiro/cobrancas/nova" size="sm">
                Nova cobrança
              </ButtonLink>
            ) : null}
            <ButtonLink href="/app/financeiro/cobrancas/conciliacao" variant="outline" size="sm">
              <Receipt className="h-3.5 w-3.5" />
              Conciliação
            </ButtonLink>
          </div>
        }
      />

      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Cobranca"
            description={charge.description ?? 'Cobranca de pagamento.'}
            action={<Badge tone={charge.status === 'paga' ? 'success' : charge.status === 'falhou' ? 'danger' : charge.status === 'expirada' ? 'neutral' : 'info'}>{charge.status}</Badge>}
          />
          <CardBody className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Valor</p>
                <p className="text-lg font-bold text-navy-900">{formatCurrency(charge.amount)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Taxa do gateway</p>
                <p className="text-lg font-bold text-ink-700">{formatCurrency(charge.fee_amount)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Líquido</p>
                <p className="text-lg font-bold text-emerald-700">{formatCurrency(charge.net_amount)}</p>
              </div>
              <div>
                <p className="text-[11px] uppercase tracking-wide text-ink-400">Estornado</p>
                <p className="text-lg font-bold text-ink-700">{formatCurrency(charge.refunded_amount)}</p>
              </div>
            </div>

            {charge.method === 'pix' ? (
              <div className="rounded-xl border border-line bg-sky-25/40 p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-navy-900">
                  <QrCode className="h-4 w-4" /> Pix
                </div>
                {qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={qrDataUrl} alt="QR Code Pix" className="mt-3 h-40 w-40 rounded-xl border border-line bg-white" />
                ) : null}
                {qrText ? (
                  <code className="mt-2 block break-all rounded-lg bg-slate-100 p-2 text-[11px] text-ink-600">{qrText}</code>
                ) : null}
                {expiresAt ? <p className="mt-2 text-[11px] text-ink-500">Expira em {expiresAt}</p> : null}
                {isOpen ? (
                  <form action={simulateChargeEventAction} className="mt-3 inline">
                    <input type="hidden" name="chargeId" value={charge.id} />
                    <input type="hidden" name="kind" value="paid" />
                    <button
                      type="submit"
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-navy-900 px-3 text-xs font-semibold text-white transition hover:bg-navy-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Simular confirmação Pix (mock)
                    </button>
                  </form>
                ) : null}
              </div>
            ) : (
              <div className="rounded-xl border border-line bg-sky-25/40 p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-navy-900">
                  <CreditCard className="h-4 w-4" /> Cartão de crédito
                </div>
                <p className="mt-2 text-xs text-ink-600">
                  Pagamento em checkout transparente. Confirme a aprovação com “Simular confirmação”.
                </p>
                {isOpen ? (
                  <form action={simulateChargeEventAction} className="mt-3 inline">
                    <input type="hidden" name="chargeId" value={charge.id} />
                    <input type="hidden" name="kind" value="paid" />
                    <button
                      type="submit"
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-navy-900 px-3 text-xs font-semibold text-white transition hover:bg-navy-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Simular aprovação (mock)
                    </button>
                  </form>
                ) : null}
              </div>
            )}

            {isOpen ? (
              <form action={cancelChargeAction}>
                <input type="hidden" name="chargeId" value={charge.id} />
                <button
                  type="submit"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 transition hover:bg-red-50"
                >
                  <Ban className="h-3.5 w-3.5" /> Cancelar cobrança
                </button>
              </form>
            ) : null}
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Dados" />
            <CardBody className="space-y-2 text-xs text-ink-700">
              <p>
                <span className="text-ink-400">ID:</span> <code>{charge.id}</code>
              </p>
              <p>
                <span className="text-ink-400">Fornecedor:</span> {charge.provider}
              </p>
              <p>
                <span className="text-ink-400">Meio:</span> {charge.method === 'pix' ? 'Pix' : 'Cartão'}
              </p>
              <p>
                <span className="text-ink-400">Status:</span> {charge.status}
              </p>
              <p>
                <span className="text-ink-400">Criada:</span> {formatDateTime(charge.created_at)}
              </p>
              <p>
                <span className="text-ink-400">Pago em:</span> {charge.paid_at ? formatDateTime(charge.paid_at) : '—'}
              </p>
              {charge.patient_name ? (
                <p>
                  <span className="text-ink-400">Paciente:</span> {charge.patient_name}
                </p>
              ) : null}
              {charge.transaction_id ? (
                <p>
                  <span className="text-ink-400">Título:</span>{' '}
                  <Link href={`/app/financeiro?titulo=${charge.transaction_id}`} className="text-navy-900 underline">
                    {charge.transaction_id.slice(0, 8)}
                  </Link>
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Eventos" />
            <CardBody className="max-h-64 space-y-2 overflow-auto">
              {events.length === 0 ? (
                <p className="text-xs text-ink-400">Nenhum evento registrado.</p>
              ) : (
                events.map((e) => (
                  <div key={e.id} className="rounded-lg border border-line p-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-navy-900">{e.event_type}</span>
                      <span className="text-ink-400">{formatDateTime(e.received_at)}</span>
                    </div>
                    <p className="mt-1 text-ink-500">
                      {e.status}
                      {e.error ? ` · ${e.error}` : ''}
                    </p>
                  </div>
                ))
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
