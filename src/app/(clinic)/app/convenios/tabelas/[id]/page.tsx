import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { ConfigForm } from '@/components/clinic/config-form';
import { createPriceItemAction } from '@/lib/clinic/actions/convenios-admin';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listPriceItems } from '@/lib/clinic/convenios-data';
import { withTenant } from '@/lib/db';

export const metadata: Metadata = { title: 'Itens da tabela · Convênios · ClinicOS' };

export default async function TabelaItensPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const { id } = await params;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const meta = await withTenant(ctx, (tx) =>
    tx.query<{ name: string; version: string }>(
      `select name, version from price_tables where id=$1::uuid and deleted_at is null`,
      [id],
    ),
  );
  if (!meta[0]) notFound();
  const items = await listPriceItems(ctx, id);
  const canManage = access.permissions.has('convenios:tabelas_precos');
  const money = (v: string) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios · Tabelas" title={`${meta[0].name} · v${meta[0].version}`} description="Valores históricos são preservados; reajustes criam novas versões." actions={<Link href="/app/convenios/tabelas" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900"><ArrowLeft className="h-4 w-4" /> Voltar</Link>} />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <Card>
        <CardHeader title="Itens da tabela" description={`${items.length} procedimento(s)`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Procedimento</Th><Th>TUSS</Th><Th>Referência</Th><Th>Contratado</Th><Th>Reajuste</Th><Th>Vigência</Th></tr></thead>
              <tbody>
                {items.length === 0 ? <TableEmpty colSpan={6}>Nenhum item adicionado.</TableEmpty> : items.map((it) => (
                  <tr key={String(it.id)}>
                    <Td className="font-semibold text-navy-900">{String(it.procedure)}</Td>
                    <Td className="font-mono text-[13px]">{String(it.tuss_code ?? '—')}</Td>
                    <Td>{money(String(it.reference_amount))}</Td>
                    <Td>{money(String(it.contracted_amount))}</Td>
                    <Td>{Number(it.adjustment_percent).toLocaleString('pt-BR')}%</Td>
                    <Td>{String(it.valid_from ?? '—')} a {String(it.valid_until ?? '—')}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canManage ? (
            <div className="mt-4 border-t border-line pt-4">
              <h3 className="mb-3 text-[16px] font-bold text-navy-900">Adicionar procedimento</h3>
              <ConfigForm
                action={createPriceItemAction}
                submitLabel="Adicionar item"
                hidden={[{ name: 'tableId', value: id }]}
                fields={[
                  { name: 'procedure', label: 'Procedimento *', required: true },
                  { name: 'tussCode', label: 'Código TUSS', hint: 'Somente números oficiais' },
                  { name: 'referenceAmount', label: 'Valor de referência (R$)', type: 'number', defaultValue: '0' },
                  { name: 'contractedAmount', label: 'Valor contratado (R$)', type: 'number', defaultValue: '0' },
                  { name: 'adjustmentPercent', label: 'Percentual de reajuste (%)', type: 'number', defaultValue: '0' },
                  { name: 'validFrom', label: 'Vigência inicial', type: 'date' },
                  { name: 'validUntil', label: 'Vigência final', type: 'date' },
                ]}
              />
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
