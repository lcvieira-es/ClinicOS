import type { Metadata } from 'next';
import { requireModule } from '@/lib/clinic/module-guard';
import { listInventoryCycles } from '@/lib/clinic/estoque-fase6';
import { startInventoryCycleAction } from '@/lib/clinic/actions/estoque-fase6';
import { listInventoryUnits } from '@/lib/clinic/estoque';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { AccessRestricted } from '@/components/feedback/access-restricted';

export const metadata: Metadata = { title: 'Inventários · Estoque' };
export const dynamic = 'force-dynamic';

type InventariosSearchParams = Promise<{ msg?: string; erro?: string; status?: string }>;

export default async function InventariosPage({
  searchParams,
}: {
  searchParams: InventariosSearchParams;
}) {
  const access = await requireModule('estoque');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const sp = await searchParams;
  const user = access.user;

  const cycles = await listInventoryCycles(user.id, user.activeClinicId, { status: sp.status ?? undefined, limit: 20 });
  const units = await listInventoryUnits(user.id, user.activeClinicId);
  const status = sp.status === 'aberto' || sp.status === 'fechado' ? sp.status : null;

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Gestão"
        title="Inventários"
        description="Ciclos de inventário cíclico com contagens e ajustes de estoque."
        className="mb-[10px]"
        actions={
          <div className="flex gap-2">
            <a className="inline-flex items-center rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25" href="/app/estoque">Voltar ao estoque</a>
          </div>
        }
      />

      {sp.erro ? <div className="mb-4"><Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert></div> : null}
      {sp.msg ? <div className="mb-4"><Alert variant="success">{decodeURIComponent(sp.msg)}</Alert></div> : null}

      <Card>
        <CardHeader title="Ciclos de inventário" description="Abrir novo ciclo, registrar contagens e fechar com geração de ajustes." />
        <CardBody className="space-y-4">
          {access.permissions.has('estoque:create') ? (
            <form action={startInventoryCycleAction} className="grid gap-3 md:grid-cols-4">
              <Field label="Unidade (opcional)" htmlFor="invUnit">
                <Select id="invUnit" name="unitId" defaultValue="">
                  <option value="">Sem unidade específica</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </Select>
              </Field>
              <div className="md:col-span-2">
                <Field label="Observações" htmlFor="invNotes">
                  <Input id="invNotes" name="notes" placeholder="Ex.: conferência mensal de dezembro" />
                </Field>
              </div>
              <div className="flex items-end">
                <Button type="submit">Abrir ciclo</Button>
              </div>
            </form>
          ) : (
            <Alert variant="warning">Perfil sem permissão para abrir ciclos de inventário.</Alert>
          )}

          <form method="get" className="flex flex-wrap items-end gap-3">
            <div className="w-56">
              <Select name="status" defaultValue={status ?? ''}>
                <option value="">Todos</option>
                <option value="aberto">Aberto</option>
                <option value="fechado">Fechado</option>
              </Select>
            </div>
            <Button type="submit" variant="secondary">Filtrar</Button>
            {status ? (
              <a className="text-sm text-navy-700 underline" href="/app/estoque/inventarios">Limpar filtro</a>
            ) : null}
          </form>

          {cycles.length === 0 ? (
            <EmptyState title="Nenhum ciclo de inventário" description="Abra um ciclo para iniciar contagens e ajustes." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-ink-400">
                    <th className="py-2 pr-3">Aberto em</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Contagens</th>
                    <th className="py-2 pr-3">Ajustes gerados</th>
                    <th className="py-2 pr-3">Encerrado por</th>
                    <th className="py-2 pr-3">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {cycles.map((c) => (
                    <tr key={c.id} className="border-t border-line/70">
                      <td className="py-2 pr-3">{c.opened_at}</td>
                      <td className="py-2 pr-3">{c.status === 'aberto' ? <StatusBadge status="aberto" /> : <StatusBadge status="fechado" />}</td>
                      <td className="py-2 pr-3">{c.counted_items}</td>
                      <td className="py-2 pr-3">{c.adjusted_items}</td>
                      <td className="py-2 pr-3">{c.closed_at ?? '—'}</td>
                      <td className="py-2 pr-3">
                        <a className="text-sm font-semibold text-navy-900 underline" href={`/app/estoque/inventarios/${c.id}`}>Abrir</a>
                      </td>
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
