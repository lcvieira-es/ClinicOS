import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { ArrowDirectionIcon, ArrowDirectionPicker } from '@/components/clinic/arrow-direction-picker';
import { createRoomAction, updateRoomDirectionAction } from '@/lib/clinic/actions/chamador';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listRooms } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Consultórios · Chamador · ClinicOS' };

export default async function ConsultoriosPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const rooms = await listRooms({ userId: access.user.id, clinicId: access.user.activeClinicId });
  const canManage = access.permissions.has('clinic_chamador:manage');
  const isAdmin = access.role === 'clinic_admin';

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Chamador" title="Consultórios e unidades" description="Cada unidade possui filas e numeração independentes." actions={<Link href="/app/unidades" className="text-[15px] font-bold text-navy-900 hover:underline">Gerenciar unidades →</Link>} />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <Card>
        <CardHeader title="Unidades e consultórios" description={`${rooms.length} unidade(s)`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Nome</Th><Th>Tipo</Th><Th>Direção no painel</Th><Th>Situação</Th></tr></thead><tbody>
            {rooms.length === 0 ? <TableEmpty colSpan={4}>Nenhuma unidade cadastrada.</TableEmpty> : rooms.map((r) => (
              <tr key={r.id}>
                <Td className="font-semibold text-navy-900">{r.name}</Td>
                <Td><Badge tone={r.type === 'consultorio' ? 'mint' : 'navy'}>{r.type}</Badge></Td>
                <Td>
                  {r.arrow_direction ? (
                    <span className="inline-flex items-center gap-2 text-[13px] font-semibold text-navy-900">
                      <ArrowDirectionIcon direction={r.arrow_direction} className="h-4 w-4 text-mint-600" />
                      {r.arrow_direction}
                    </span>
                  ) : <span className="text-[13px] text-ink-400">Não definida</span>}
                </Td>
                <Td>Ativa</Td>
              </tr>
            ))}
          </tbody></Table></TableShell>

          {isAdmin && rooms.length > 0 ? (
            <div className="mt-5 space-y-4 border-t border-line pt-4">
              <h3 className="text-[16px] font-bold text-navy-900">Direção da seta por consultório</h3>
              <p className="text-[13px] text-ink-500">Disponível apenas para administradores. A seta piscante aparece no painel público quando a senha for chamada.</p>
              {rooms.map((r) => (
                <form key={r.id} action={updateRoomDirectionAction} className="rounded-2xl border border-line bg-slate-50/60 p-4 space-y-3">
                  <input type="hidden" name="id" value={r.id} />
                  <p className="text-[14px] font-bold text-navy-900">{r.name}</p>
                  <ArrowDirectionPicker defaultValue={r.arrow_direction} />
                  <Button type="submit" variant="secondary">Salvar direção</Button>
                </form>
              ))}
            </div>
          ) : null}

          {canManage ? (
            <div className="mt-5 border-t border-line pt-4">
              <h3 className="mb-3 text-[16px] font-bold text-navy-900">Novo consultório</h3>
              <form action={createRoomAction} className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Nome do consultório *" htmlFor="name">
                    <Input id="name" name="name" required placeholder="Consultório 01" />
                  </Field>
                  <Field label="Código interno" htmlFor="internalCode">
                    <Input id="internalCode" name="internalCode" placeholder="C-01" />
                  </Field>
                </div>
                {isAdmin ? <ArrowDirectionPicker /> : null}
                <Button type="submit">Cadastrar consultório</Button>
              </form>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
