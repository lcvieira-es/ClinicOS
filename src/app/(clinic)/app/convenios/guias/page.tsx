import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { ArrowLeft, FilePlus2, Gavel, Search } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listGuides } from '@/lib/clinic/convenios-glosas';
import { setClaimStatusAction } from '@/lib/clinic/actions/convenios';
import { formatDate, formatCurrency } from '@/lib/format';

export const metadata: Metadata = { title: 'Guias · Convênios · ClinicOS' };

const CLAIM_STATUSES = [
  { value: '', label: 'Todos os status' },
  { value: 'rascunho', label: 'Rascunho' },
  { value: 'enviada', label: 'Enviada' },
  { value: 'em_analise', label: 'Em análise' },
  { value: 'aprovada', label: 'Aprovada' },
  { value: 'glosada', label: 'Glosada' },
  { value: 'paga', label: 'Paga' },
  { value: 'cancelada', label: 'Cancelada' },
];

function StatusActions({ claimId, status }: { claimId: string; status: string }) {
  const transitions: Array<{ to: string; label: string; variant?: string }> = [];
  if (status === 'rascunho') transitions.push({ to: 'enviada', label: 'Enviar' });
  if (status === 'enviada') transitions.push({ to: 'em_analise', label: 'Em análise' });
  if (status === 'em_analise') transitions.push({ to: 'aprovada', label: 'Aprovar' });
  if (status === 'aprovada') transitions.push({ to: 'paga', label: 'Marcar paga' });
  if (['rascunho', 'enviada', 'em_analise', 'aprovada'].includes(status)) {
    transitions.push({ to: 'cancelada', label: 'Cancelar' });
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {transitions.map((t) => (
        <form key={t.to} action={setClaimStatusAction} className="inline">
          <input type="hidden" name="claimId" value={claimId} />
          <input type="hidden" name="status" value={t.to} />
          <input type="hidden" name="back" value="/app/convenios/guias" />
          {t.to === 'aprovada' ? (
            <input
              type="text"
              name="approvedAmount"
              inputMode="decimal"
              placeholder="Valor aprovado"
              className="mr-1.5 inline-flex h-8 w-28 rounded-lg border border-line bg-white px-2 text-xs text-ink-700"
            />
          ) : null}
          <button
            type="submit"
            className={`inline-flex h-8 items-center rounded-lg border px-2.5 text-xs font-semibold transition ${
              t.to === 'cancelada'
                ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                : 'border-line bg-white text-navy-900 hover:bg-sky-25'
            }`}
          >
            {t.label}
          </button>
        </form>
      ))}
      {['enviada', 'em_analise', 'aprovada', 'glosada'].includes(status) ? (
        <Link
          href={`/app/convenios/glosas?nova=${claimId}`}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-xs font-semibold text-navy-900 transition hover:bg-sky-25"
        >
          <Gavel className="h-3 w-3" /> Glosar
        </Link>
      ) : null}
    </div>
  );
}

export default async function GuiasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; status?: string; q?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed || !access.permissions.has('convenios:view')) {
    return <AccessRestricted homeHref="/app/convenios" homeLabel="Voltar" />;
  }
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const status = CLAIM_STATUSES.some((s) => s.value === sp.status) ? (sp.status ?? '') : '';
  const q = (sp.q ?? '').slice(0, 80);
  const guides = await listGuides(ctx, { status, q });

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Convênios"
        title="Guias"
        description="Guias de atendimento com contrato, plano e acompanhamento de glosas."
        actions={
          <div className="flex gap-2">
            <ButtonLink href="/app/convenios" variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Dashboard
            </ButtonLink>
            {access.permissions.has('convenios:create') ? (
              <ButtonLink href="/app/convenios/novo" size="sm">
                <FilePlus2 className="h-3.5 w-3.5" />
                Nova guia
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <Card>
        <CardBody className="!p-4">
          <form method="get" action="/app/convenios/guias" className="grid gap-2 md:grid-cols-4 items-end">
            <Field label="Buscar" htmlFor="q">
              <Input id="q" name="q" defaultValue={q} placeholder="Número, procedimento ou paciente" />
            </Field>
            <Field label="Status" htmlFor="status">
              <Select id="status" name="status" defaultValue={status}>
                {CLAIM_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="flex gap-2">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800"
              >
                <Search className="h-3.5 w-3.5" /> Filtrar
              </button>
              <a
                href="/app/convenios/guias"
                className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-700 transition hover:bg-sky-25"
              >
                Limpar
              </a>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Guias registradas" description={`${guides.length} guia(s) encontrada(s)`} />
        <CardBody className="p-0">
          <TableShell>
            <Table>
              <thead>
                <tr>
                  <Th>Guia</Th>
                  <Th>Paciente</Th>
                  <Th>Operadora</Th>
                  <Th>Contrato · Plano</Th>
                  <Th className="text-right">Apresentado</Th>
                  <Th className="text-right">Aprovado</Th>
                  <Th className="text-right">Glosado</Th>
                  <Th>Status</Th>
                  <Th>Ações</Th>
                </tr>
              </thead>
              <tbody>
                {guides.length === 0 ? (
                  <TableEmpty colSpan={9}>Nenhuma guia encontrada.</TableEmpty>
                ) : (
                  guides.map((g) => {
                    const glosaTotal = Number(g.glosa_total);
                    const glosaOpen = Number(g.glosa_open);
                    return (
                      <tr key={g.id}>
                        <Td>
                          <p className="text-xs font-semibold text-navy-900">{g.guide_number}</p>
                          <p className="text-[11px] text-ink-500">
                            {g.guide_type ? `${g.guide_type} · ` : ''}
                            {g.procedure_name || g.tuss_code || '—'}
                          </p>
                          <p className="text-[11px] text-ink-400">{formatDate(g.created_at)}</p>
                        </Td>
                        <Td className="text-xs text-ink-700">{g.patient_name}</Td>
                        <Td className="text-xs text-ink-700">{g.provider_name ?? '—'}</Td>
                        <Td className="text-xs text-ink-500">
                          {g.contract_number ?? '—'}
                          {g.plan_name ? <span className="block text-[11px]">{g.plan_name}</span> : null}
                        </Td>
                        <Td className="text-right text-xs font-semibold text-navy-900">
                          {formatCurrency(g.presented_amount)}
                        </Td>
                        <Td className="text-right text-xs text-ink-700">
                          {g.approved_amount ? formatCurrency(g.approved_amount) : '—'}
                        </Td>
                        <Td className="text-right text-xs">
                          {glosaTotal > 0 ? (
                            <span className={glosaOpen > 0 ? 'font-semibold text-red-700' : 'text-ink-500'}>
                              {formatCurrency(g.glosa_total)}
                              {glosaOpen > 0 ? (
                                <span className="block text-[11px] text-red-600">
                                  {formatCurrency(g.glosa_open)} em aberto
                                </span>
                              ) : null}
                            </span>
                          ) : (
                            '—'
                          )}
                        </Td>
                        <Td>
                          <Badge
                            tone={
                              g.status === 'paga'
                                ? 'success'
                                : g.status === 'glosada'
                                  ? 'danger'
                                  : g.status === 'cancelada'
                                    ? 'neutral'
                                    : g.status === 'aprovada'
                                      ? 'mint'
                                      : 'info'
                            }
                          >
                            {g.status}
                          </Badge>
                        </Td>
                        <Td>
                          <StatusActions claimId={g.id} status={g.status} />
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
