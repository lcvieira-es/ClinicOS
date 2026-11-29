import type { Metadata } from 'next';
import Link from 'next/link';
import { StatusBadge } from '@/components/ui/badge';
import { SimpleListPage } from '@/components/clinic/simple-list';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listPriceTables } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Tabelas de preços · Convênios · ClinicOS' };

export default async function TabelasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const rows = await listPriceTables({ userId: access.user.id, clinicId: access.user.activeClinicId });
  const canManage = access.permissions.has('convenios:tabelas_precos');

  return (
    <SimpleListPage
      eyebrow="Convênios"
      title="Tabelas de preços"
      description="Valores contratados por procedimento. Reajustes não alteram atendimentos já realizados."
      columns={['Tabela', 'Versão', 'Operadora', 'Plano', 'Vigência', 'Itens', 'Situação', '']}
      rows={rows.map((t) => [
        <span key="n" className="font-semibold text-navy-900">{t.name}</span>,
        `v${t.version}`, t.insurer_name, t.plan_name ?? '—',
        `${t.valid_from} a ${t.valid_until ?? 'sem término'}`,
        t.item_count,
        <StatusBadge key="s" status={t.status} />,
        <Link key="l" href={`/app/convenios/tabelas/${t.id}`} className="font-semibold text-navy-900 hover:underline">Itens</Link>,
      ])}
      emptyMessage="Nenhuma tabela de preços criada."
      newHref={canManage ? '/app/convenios/tabelas/novo' : undefined}
      newLabel="Nova tabela"
      msg={sp.msg}
      erro={sp.erro}
    />
  );
}
