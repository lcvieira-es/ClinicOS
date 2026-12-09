import type { Metadata } from 'next';
import { requireModule } from '@/lib/clinic/module-guard';
import { getInventoryCycle, listInventoryCounts } from '@/lib/clinic/estoque-fase6';
import { listInventoryItems } from '@/lib/clinic/estoque';
import { countInventoryItemAction, closeInventoryCycleAction } from '@/lib/clinic/actions/estoque-fase6';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Button, ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { AccessRestricted } from '@/components/feedback/access-restricted';

export const metadata: Metadata = { title: 'Inventário · Estoque' };
export const dynamic = 'force-dynamic';

type InventarioDetailSearchParams = Promise<{ msg?: string; erro?: string }>;

export default async function InventarioDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: InventarioDetailSearchParams;
}) {
  const access = await requireModule('estoque');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const { id } = await params;
  const sp = await searchParams;
  const user = access.user;
  const canEdit = access.permissions.has('estoque:edit');

  const cycle = await getInventoryCycle(user.id, user.activeClinicId, id);
  if (!cycle) {
    return (
      <div className="animate-fade">
        <Card>
          <CardBody className="py-12 text-center">
            <p className="text-sm text-ink-500">Ciclo de inventário não encontrado para esta clínica.</p>
            <div className="mt-4 flex justify-center gap-2">
              <ButtonLink href="/app/estoque/inventarios" variant="outline" size="sm">
                Voltar para inventários
              </ButtonLink>
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  const items = await listInventoryItems(user.id, user.activeClinicId);
  const counts = cycle.status === 'aberto' ? await listInventoryCounts(user.id, user.activeClinicId, id) : [];
  const itemNameById = new Map(items.map((i) => [i.id, i.name]));

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Gestão"
        title={`Inventário · ${cycle.id.slice(0, 8)}`}
        description={
          cycle.status === 'aberto'
            ? 'Conferir itens e registrar contagens. Ao fechar, divergências geram ajustes de estoque.'
            : 'Ciclo encerrado com contagens e ajustes registrados.'
        }
        className="mb-[10px]"
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/app/estoque/inventarios" variant="outline" size="sm">
              Voltar
            </ButtonLink>
          </div>
        }
      />

      {sp.erro ? <div className="mb-4"><Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert></div> : null}
      {sp.msg ? <div className="mb-4"><Alert variant="success">{decodeURIComponent(sp.msg)}</Alert></div> : null}

      <Card>
        <CardHeader
          title="Ciclo"
          action={cycle.status === 'aberto' ? <StatusBadge status="aberto" /> : <StatusBadge status="fechado" />}
        />
        <CardBody className="space-y-2 text-sm text-ink-700">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Status</p>
              <p className="mt-1 font-semibold text-navy-900">{cycle.status === 'aberto' ? 'Aberto' : 'Fechado'}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Aberto em</p>
              <p className="mt-1 font-semibold text-navy-900">{cycle.opened_at}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Encerrado em</p>
              <p className="mt-1 font-semibold text-navy-900">{cycle.closed_at ?? '—'}</p>
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-ink-400">Itens contados</p>
              <p className="mt-1 font-semibold text-navy-900">{counts.length}</p>
            </div>
          </div>
          {cycle.notes ? <p className="text-xs text-ink-500">Observações: {cycle.notes}</p> : null}
        </CardBody>
      </Card>

      {cycle.status === 'aberto' && canEdit ? (
        <Card>
          <CardHeader title="Registrar contagem" description="Informe a quantidade contada; divergências geram ajuste ao fechar o ciclo." />
          <CardBody>
            {items.length === 0 ? (
              <EmptyState title="Sem itens para conferir" description="Cadastre itens de estoque antes de iniciar contagens." />
            ) : (
              <form action={countInventoryItemAction} className="grid gap-3 sm:grid-cols-3">
                <input type="hidden" name="cycleId" value={cycle.id} />
                <Field label="Item *" htmlFor="countItem">
                  <Select id="countItem" name="itemId" required defaultValue="">
                    <option value="">Selecione</option>
                    {items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.quantity} {i.unit_of_measure})
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Quantidade contada *" htmlFor="countedQty">
                  <Input id="countedQty" name="countedQty" type="number" step="0.001" min="0" required />
                </Field>
                <div className="flex items-end">
                  <Button type="submit">Salvar contagem</Button>
                </div>
              </form>
            )}
          </CardBody>
        </Card>
      ) : null}

      {cycle.status === 'aberto' && canEdit ? (
        <Card>
          <CardHeader title="Fechar ciclo" description="Gera ajustes (movimentações tipo 'ajuste') para os itens divergentes." />
          <CardBody>
            <form action={closeInventoryCycleAction}>
              <input type="hidden" name="cycleId" value={cycle.id} />
              <Button type="submit">Fechar ciclo e gerar ajustes</Button>
            </form>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Contagens" description="Registro das contagens realizadas neste ciclo." />
        <CardBody className="p-0">
          {counts.length === 0 ? (
            <div className="p-6">
              <EmptyState title="Nenhuma contagem" description="Registre contagens para este ciclo." />
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-ink-400">
                    <th className="py-2 pr-3">Item</th>
                    <th className="py-2 pr-3">Saldo esperado</th>
                    <th className="py-2 pr-3">Contado</th>
                    <th className="py-2 pr-3">Diferença</th>
                    <th className="py-2 pr-3">Contado em</th>
                  </tr>
                </thead>
                <tbody>
                  {counts.map((c) => (
                    <tr key={c.id} className="border-t border-line/70">
                      <td className="py-2 pr-3 font-medium text-navy-900">{itemNameById.get(c.item_id) ?? c.item_id}</td>
                      <td className="py-2 pr-3">{Number(c.expected_qty)}</td>
                      <td className="py-2 pr-3">{Number(c.counted_qty)}</td>
                      <td className="py-2 pr-3">{Number(c.difference)}</td>
                      <td className="py-2 pr-3">{c.counted_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
