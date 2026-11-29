import type { Metadata } from 'next';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { SimpleListPage } from '@/components/clinic/simple-list';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listCoverages } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Coberturas · Convênios · ClinicOS' };

const coverageTone = { coberto: 'success', parcial: 'warning', nao_coberto: 'danger' } as const;

export default async function CoberturasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; q?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const rows = await listCoverages({ userId: access.user.id, clinicId: access.user.activeClinicId }, { q: sp.q });
  const canManage = access.permissions.has('convenios:coberturas');

  return (
    <SimpleListPage
      eyebrow="Convênios"
      title="Coberturas e procedimentos"
      description="Associe procedimentos aos planos, com códigos TUSS e regras de autorização."
      columns={['Procedimento', 'TUSS', 'Plano', 'Operadora', 'Especialidade', 'Cobertura', 'Autorização', 'Situação']}
      rows={rows.map((c) => [
        <span key="d" className="font-semibold text-navy-900">{c.description}</span>,
        <span key="t" className="font-mono text-[13px]">{c.tuss_code ?? '—'}</span>,
        c.plan_name, c.insurer_name, c.specialty ?? '—',
        <Badge key="c" tone={coverageTone[c.coverage as keyof typeof coverageTone] ?? 'neutral'}>{c.coverage.replaceAll('_', ' ')}</Badge>,
        c.requires_authorization ? 'Sim' : 'Não',
        <StatusBadge key="s" status={c.status} />,
      ])}
      emptyMessage="Nenhuma cobertura configurada. Cadastre procedimentos — não são criados códigos TUSS fictícios."
      newHref={canManage ? '/app/convenios/coberturas/novo' : undefined}
      newLabel="Nova cobertura"
      msg={sp.msg}
      erro={sp.erro}
      filters={
        <form method="get" action="/app/convenios/coberturas" className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-white p-4 shadow-card">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="q" className="text-[13px] font-bold text-ink-600">Pesquisar</label>
            <input id="q" name="q" defaultValue={sp.q} placeholder="Descrição ou código TUSS" className="mt-1 h-10 w-full rounded-xl border border-line px-3 text-[15px]" />
          </div>
          <button type="submit" className="h-10 rounded-xl bg-navy-900 px-5 text-[15px] font-bold text-white">Filtrar</button>
        </form>
      }
    />
  );
}
