import type { Metadata } from 'next';
import { StatusBadge } from '@/components/ui/badge';
import { SimpleListPage } from '@/components/clinic/simple-list';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listPlans } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Planos · Convênios · ClinicOS' };

export default async function PlanosPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; q?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const rows = await listPlans({ userId: access.user.id, clinicId: access.user.activeClinicId }, { q: sp.q });
  const canManage = access.permissions.has('convenios:planos');

  return (
    <SimpleListPage
      eyebrow="Convênios"
      title="Planos de saúde"
      description="Produtos oferecidos pelas operadoras conveniadas."
      columns={['Plano', 'Código', 'Operadora', 'Contratação', 'Segmentação', 'Coparticipação', 'Situação']}
      rows={rows.map((p) => [
        <span key="n" className="font-semibold text-navy-900">{p.name}</span>,
        <span key="c" className="font-mono text-[13px]">{p.code}</span>,
        p.insurer_name,
        p.contracting_type.replaceAll('_', ' '),
        p.segmentation,
        p.has_coparticipation ? 'Sim' : 'Não',
        <StatusBadge key="s" status={p.status} />,
      ])}
      emptyMessage="Nenhum plano cadastrado."
      newHref={canManage ? '/app/convenios/planos/novo' : undefined}
      newLabel="Novo plano"
      msg={sp.msg}
      erro={sp.erro}
      filters={
        <form method="get" action="/app/convenios/planos" className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-white p-4 shadow-card">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="q" className="text-[13px] font-bold text-ink-600">Pesquisar</label>
            <input id="q" name="q" defaultValue={sp.q} placeholder="Nome ou código do plano" className="mt-1 h-10 w-full rounded-xl border border-line px-3 text-[15px]" />
          </div>
          <button type="submit" className="h-10 rounded-xl bg-navy-900 px-5 text-[15px] font-bold text-white">Filtrar</button>
        </form>
      }
    />
  );
}
