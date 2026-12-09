import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { StatCard } from '@/components/ui/stat-card';
import { ArrowLeft, ClipboardCheck, Gavel, HandCoins, Percent, ShieldAlert } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import {
  GLOSA_REASON_KEYS,
  getGlosaByReason,
  getGlosaSummary,
  glosaReasonLabel,
  listGlosas,
  listGuidesForGlosa,
} from '@/lib/clinic/convenios-glosas';
import { registerGlosaAction, updateGlosaStatusAction } from '@/lib/clinic/actions/convenios-glosas';
import { formatDate, formatCurrency } from '@/lib/format';

export const metadata: Metadata = { title: 'Glosas · Convênios · ClinicOS' };

const GLOSA_STATUSES = [
  { value: '', label: 'Todos os status' },
  { value: 'aberta', label: 'Aberta' },
  { value: 'contestada', label: 'Contestada' },
  { value: 'recuperada', label: 'Recuperada' },
  { value: 'perdida', label: 'Perdida' },
  { value: 'aceita', label: 'Aceita' },
  { value: 'cancelada', label: 'Cancelada' },
];

function GlosaActions({ glosaId, status }: { glosaId: string; status: string }) {
  const isOpen = status === 'aberta' || status === 'contestada';
  if (!isOpen) return <span className="text-[11px] text-ink-400">Encerrada</span>;

  const buttons: Array<{ action: string; label: string; danger?: boolean }> = [];
  if (status === 'aberta') buttons.push({ action: 'contestar', label: 'Contestar' });
  buttons.push({ action: 'recuperar', label: 'Recuperar' });
  buttons.push({ action: 'aceitar', label: 'Aceitar' });
  buttons.push({ action: 'perder', label: 'Perder', danger: true });
  buttons.push({ action: 'cancelar', label: 'Cancelar' });

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {buttons.map((b) => (
        <form key={b.action} action={updateGlosaStatusAction} className="inline">
          <input type="hidden" name="glosaId" value={glosaId} />
          <input type="hidden" name="action" value={b.action} />
          <input type="hidden" name="back" value="/app/convenios/glosas" />
          {b.action === 'recuperar' ? (
            <input
              type="text"
              name="recoveredAmount"
              inputMode="decimal"
              placeholder="Valor"
              className="mr-1.5 inline-flex h-8 w-24 rounded-lg border border-line bg-white px-2 text-xs text-ink-700"
            />
          ) : null}
          <button
            type="submit"
            className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-semibold transition ${
              b.danger
                ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                : 'border-line bg-white text-navy-900 hover:bg-sky-25'
            }`}
          >
            {b.label}
          </button>
        </form>
      ))}
    </div>
  );
}

export default async function GlosasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; status?: string; nova?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed || !access.permissions.has('convenios:view')) {
    return <AccessRestricted homeHref="/app/convenios" homeLabel="Voltar" />;
  }
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const canManage = access.permissions.has('convenios:glosas');
  const status = GLOSA_STATUSES.some((s) => s.value === sp.status) ? (sp.status ?? '') : '';
  const preselect = sp.nova ?? '';

  const [glosas, summary, byReason, guides] = await Promise.all([
    listGlosas(ctx, { status }),
    getGlosaSummary(ctx),
    getGlosaByReason(ctx),
    canManage ? listGuidesForGlosa(ctx) : Promise.resolve([]),
  ]);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Convênios"
        title="Glosas"
        description="Contestação, recuperação e encerramento de glosas sobre guias apresentadas."
        actions={
          <div className="flex gap-2">
            <ButtonLink href="/app/convenios/guias" variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Guias
            </ButtonLink>
            <ButtonLink href="/app/convenios" variant="outline" size="sm">
              Dashboard
            </ButtonLink>
          </div>
        }
      />

      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Glosas" value={summary.total} hint={`${summary.openCount} abertas · ${summary.contestedCount} contestadas`} icon={Gavel} tone="navy" />
        <StatCard label="Valor glosado" value={formatCurrency(summary.amountTotal)} hint={`${formatCurrency(summary.amountOpen)} em aberto`} icon={ShieldAlert} tone="warning" />
        <StatCard label="Recuperado" value={formatCurrency(summary.recovered)} hint={`${summary.recoveredCount} recuperadas · ${summary.lostCount} perdidas`} icon={HandCoins} tone="success" />
        <StatCard
          label="Prazos vencidos"
          value={summary.overdueCount}
          hint="Contestação em aberto após o prazo"
          icon={ClipboardCheck}
          tone={summary.overdueCount > 0 ? 'danger' : 'info'}
        />
      </div>

      {canManage ? (
        <Card>
          <CardHeader title="Registrar glosa" description="O valor somado não pode exceder o apresentado da guia; a guia passa a 'glosada'." />
          <CardBody>
            <form action={registerGlosaAction} className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <Field label="Guia *" htmlFor="claimId" className="xl:col-span-2">
                <Select id="claimId" name="claimId" required defaultValue={preselect}>
                  <option value="" disabled>
                    Selecione a guia…
                  </option>
                  {guides.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Tipo de glosa *" htmlFor="glosaType">
                <Select id="glosaType" name="glosaType" defaultValue="parcial">
                  <option value="parcial">Parcial</option>
                  <option value="total">Total</option>
                </Select>
              </Field>
              <Field label="Motivo *" htmlFor="reasonCategory">
                <Select id="reasonCategory" name="reasonCategory" required defaultValue="">
                  <option value="" disabled>
                    Selecione…
                  </option>
                  {GLOSA_REASON_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {glosaReasonLabel(key)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Valor glosado (R$) *" htmlFor="amount">
                <Input id="amount" name="amount" inputMode="decimal" required placeholder="150,00" />
              </Field>
              <Field label="Prazo de contestação" htmlFor="contestDeadline">
                <Input id="contestDeadline" name="contestDeadline" type="date" />
              </Field>
              <Field label="Detalhamento do motivo" htmlFor="reason" className="md:col-span-2 xl:col-span-3">
                <Input id="reason" name="reason" placeholder="Ex.: procedimento sem autorização prévia" />
              </Field>
              <div className="flex justify-end md:col-span-2 xl:col-span-3">
                <button
                  type="submit"
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800"
                >
                  <Gavel className="h-4 w-4" /> Registrar glosa
                </button>
              </div>
            </form>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardBody className="p-0">
          <form method="get" action="/app/convenios/glosas" className="flex flex-wrap items-end gap-2 border-b border-line p-4">
            <Field label="Status" htmlFor="status" className="w-52">
              <Select id="status" name="status" defaultValue={status}>
                {GLOSA_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
            <button
              type="submit"
              className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800"
            >
              Filtrar
            </button>
            <a
              href="/app/convenios/glosas"
              className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-700 transition hover:bg-sky-25"
            >
              Limpar
            </a>
          </form>
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Guia · Paciente</Th>
                  <Th>Tipo</Th>
                  <Th className="text-right">Valor glosado</Th>
                  <Th>Motivo</Th>
                  <Th>Prazo contestação</Th>
                  <Th className="text-right">Recuperado</Th>
                  <Th>Status</Th>
                  <Th>Ações</Th>
                </tr>
              </thead>
              <tbody>
                {glosas.length === 0 ? (
                  <TableEmpty colSpan={8}>Nenhuma glosa registrada.</TableEmpty>
                ) : (
                  glosas.map((g) => {
                    const overdue =
                      ['aberta', 'contestada'].includes(g.status) &&
                      g.contest_deadline !== null &&
                      g.contest_deadline < new Date().toISOString().slice(0, 10);
                    return (
                      <tr key={g.id}>
                        <Td>
                          <p className="text-xs font-semibold text-navy-900">
                            {g.guide_number} · {g.patient_name}
                          </p>
                          <p className="text-[11px] text-ink-500">{g.provider_name ?? '—'}</p>
                        </Td>
                        <Td>
                          <Badge tone={g.glosa_type === 'total' ? 'danger' : 'warning'}>
                            {g.glosa_type === 'total' ? 'Total' : 'Parcial'}
                          </Badge>
                        </Td>
                        <Td className="text-right text-xs font-semibold text-red-700">{formatCurrency(g.amount)}</Td>
                        <Td>
                          <p className="text-xs text-ink-700">{glosaReasonLabel(g.reason_category)}</p>
                          {g.reason ? <p className="text-[11px] text-ink-500">{g.reason}</p> : null}
                        </Td>
                        <Td className="text-xs">
                          {g.contest_deadline ? (
                            <span className={overdue ? 'font-semibold text-red-700' : 'text-ink-700'}>
                              {formatDate(g.contest_deadline)}
                              {overdue ? <span className="block text-[11px] text-red-600">vencido</span> : null}
                            </span>
                          ) : (
                            '—'
                          )}
                        </Td>
                        <Td className="text-right text-xs text-emerald-700">{formatCurrency(g.recovered_amount)}</Td>
                        <Td>
                          <Badge
                            tone={
                              g.status === 'recuperada'
                                ? 'success'
                                : g.status === 'perdida'
                                  ? 'danger'
                                  : g.status === 'contestada'
                                    ? 'info'
                                    : g.status === 'aberta'
                                      ? 'warning'
                                      : 'neutral'
                            }
                          >
                            {g.status}
                          </Badge>
                          {g.resolved_at ? (
                            <p className="text-[11px] text-ink-400">encerrada em {formatDate(g.resolved_at)}</p>
                          ) : null}
                        </Td>
                        <Td>
                          {canManage ? <GlosaActions glosaId={g.id} status={g.status} /> : <span className="text-[11px] text-ink-400">—</span>}
                        </Td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </Table>
          </TableShell>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Glosas por motivo" description="Valor glosado e recuperado por categoria" />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Motivo</Th>
                  <Th className="text-right">Quantidade</Th>
                  <Th className="text-right">Valor glosado</Th>
                  <Th className="text-right">Recuperado</Th>
                  <Th className="text-right">Taxa de recuperação</Th>
                </tr>
              </thead>
              <tbody>
                {byReason.length === 0 ? (
                  <TableEmpty colSpan={5}>Sem glosas no período.</TableEmpty>
                ) : (
                  byReason.map((r) => {
                    const amount = Number(r.amount);
                    const recovered = Number(r.recovered);
                    const rate = amount > 0 ? Math.round((recovered / amount) * 10000) / 100 : 0;
                    return (
                      <tr key={r.reason_category}>
                        <Td className="text-xs font-semibold text-navy-900">{glosaReasonLabel(r.reason_category)}</Td>
                        <Td className="text-right text-xs text-ink-700">{r.count}</Td>
                        <Td className="text-right text-xs font-semibold text-red-700">{formatCurrency(r.amount)}</Td>
                        <Td className="text-right text-xs text-emerald-700">{formatCurrency(r.recovered)}</Td>
                        <Td className="text-right text-xs font-semibold text-navy-900">
                          <span className="inline-flex items-center gap-1">
                            <Percent className="h-3 w-3 text-ink-400" />
                            {rate.toFixed(1).replace('.', ',')}%
                          </span>
                        </Td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </Table>
          </TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
