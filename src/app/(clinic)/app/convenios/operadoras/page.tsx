import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Plus, Search } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listInsurers } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Operadoras · Convênios · ClinicOS' };

const entityLabels: Record<string, string> = {
  operadora_saude: 'Operadora de saúde',
  seguradora_saude: 'Seguradora',
  cooperativa_medica: 'Cooperativa médica',
  medicina_grupo: 'Medicina de grupo',
  autogestao: 'Autogestão',
  filantropica: 'Entidade filantrópica',
  administradora_beneficios: 'Administradora de benefícios',
  operadora_odontologica: 'Operadora odontológica',
  outra: 'Outra',
};

export default async function OperadorasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; q?: string; status?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const rows = await listInsurers(
    { userId: access.user.id, clinicId: access.user.activeClinicId },
    { q: sp.q, status: sp.status },
  );
  const canCreate = access.permissions.has('convenios:operadoras');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Convênios"
        title="Operadoras"
        description="Cadastre e mantenha as operadoras conveniadas com a clínica."
        actions={canCreate ? (
          <Link href="/app/convenios/operadoras/novo" className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-[15px] font-bold text-white transition hover:bg-navy-800">
            <Plus className="h-4 w-4" /> Nova operadora
          </Link>
        ) : null}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <form method="get" action="/app/convenios/operadoras" className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-white p-4 shadow-card">
        <div className="min-w-[240px] flex-1">
          <label htmlFor="q" className="text-[13px] font-bold text-ink-600">Pesquisar</label>
          <div className="relative mt-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input id="q" name="q" defaultValue={sp.q} placeholder="Nome, código ou CNPJ" className="h-10 w-full rounded-xl border border-line bg-white pl-9 pr-3 text-[15px] outline-none focus:border-navy-600" />
          </div>
        </div>
        <div>
          <label htmlFor="status" className="text-[13px] font-bold text-ink-600">Situação</label>
          <select id="status" name="status" defaultValue={sp.status ?? ''} className="mt-1 h-10 rounded-xl border border-line bg-white px-3 text-[15px]">
            <option value="">Todas</option>
            <option value="ativo">Ativas</option>
            <option value="inativo">Inativas</option>
          </select>
        </div>
        <button type="submit" className="h-10 rounded-xl bg-navy-900 px-5 text-[15px] font-bold text-white hover:bg-navy-800">Filtrar</button>
      </form>

      <TableShell>
        <Table>
          <thead><tr><Th>Código</Th><Th>Operadora</Th><Th>CNPJ / ANS</Th><Th>Tipo</Th><Th>Situação</Th><Th>Cadastro</Th><Th /></tr></thead>
          <tbody>
            {rows.length === 0 ? (
              <TableEmpty colSpan={7}>Nenhuma operadora encontrada. Cadastre a primeira operadora da clínica.</TableEmpty>
            ) : rows.map((r) => (
              <tr key={r.id}>
                <Td><span className="font-mono text-[13px] text-ink-500">{r.code}</span></Td>
                <Td>
                  <Link href={`/app/convenios/operadoras/${r.id}`} className="font-semibold text-navy-900 hover:underline">{r.name}</Link>
                  {r.trade_name ? <p className="text-[13px] text-ink-500">{r.trade_name}</p> : null}
                </Td>
                <Td><span className="font-mono text-[13px]">{r.cnpj ?? '—'}</span>{r.ans_registration ? <p className="text-[13px] text-ink-500">ANS {r.ans_registration}</p> : null}</Td>
                <Td><Badge tone="navy">{entityLabels[r.entity_type] ?? r.entity_type}</Badge></Td>
                <Td><StatusBadge status={r.status} /></Td>
                <Td className="text-[13px] text-ink-500">{String(r.created_at).slice(0, 10)}</Td>
                <Td><Link href={`/app/convenios/operadoras/${r.id}`} className="text-[15px] font-semibold text-navy-900 hover:underline">Detalhes</Link></Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </TableShell>
    </div>
  );
}
