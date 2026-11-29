import type { Metadata } from 'next';
import { StatusBadge } from '@/components/ui/badge';
import { SimpleListPage } from '@/components/clinic/simple-list';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listContracts } from '@/lib/clinic/convenios-data';
import { formatDate } from '@/lib/format';

export const metadata: Metadata = { title: 'Contratos · Convênios · ClinicOS' };

export default async function ContratosPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; q?: string; status?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const rows = await listContracts(
    { userId: access.user.id, clinicId: access.user.activeClinicId },
    { q: sp.q, status: sp.status },
  );
  const canManage = access.permissions.has('convenios:contratos');

  return (
    <SimpleListPage
      eyebrow="Convênios"
      title="Contratos"
      description="Vigências, reajustes e situação dos contratos com operadoras."
      columns={['Contrato', 'Operadora', 'Vigência', 'Pagamento', 'Reajuste', 'Situação']}
      rows={rows.map((c) => [
        <span key="n" className="font-semibold text-navy-900">{c.number}</span>,
        c.insurer_name,
        `${formatDate(c.start_date)} a ${c.end_date ? formatDate(c.end_date) : 'vigência indeterminada'}`,
        `${c.payment_term_days} dias · ${c.billing_periodicity}`,
        `${Number(c.adjustment_percent).toLocaleString('pt-BR')}%`,
        <StatusBadge key="s" status={c.status} />,
      ])}
      emptyMessage="Nenhum contrato cadastrado para a clínica."
      newHref={canManage ? '/app/convenios/contratos/novo' : undefined}
      newLabel="Novo contrato"
      msg={sp.msg}
      erro={sp.erro}
      filters={
        <form method="get" action="/app/convenios/contratos" className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-white p-4 shadow-card">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="q" className="text-[13px] font-bold text-ink-600">Pesquisar</label>
            <input id="q" name="q" defaultValue={sp.q} placeholder="Número ou operadora" className="mt-1 h-10 w-full rounded-xl border border-line px-3 text-[15px]" />
          </div>
          <div>
            <label htmlFor="status" className="text-[13px] font-bold text-ink-600">Situação</label>
            <select id="status" name="status" defaultValue={sp.status ?? ''} className="mt-1 h-10 rounded-xl border border-line bg-white px-3 text-[15px]">
              <option value="">Todas</option>
              <option value="elaboracao">Em elaboração</option>
              <option value="aguardando_assinatura">Aguardando assinatura</option>
              <option value="ativo">Ativo</option>
              <option value="suspenso">Suspenso</option>
              <option value="renovacao">Em renovação</option>
              <option value="encerrado">Encerrado</option>
              <option value="cancelado">Cancelado</option>
            </select>
          </div>
          <button type="submit" className="h-10 rounded-xl bg-navy-900 px-5 text-[15px] font-bold text-white">Filtrar</button>
        </form>
      }
    />
  );
}
