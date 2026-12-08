import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink, Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { ArrowDirectionIcon, ArrowDirectionPicker } from '@/components/clinic/arrow-direction-picker';
import { createRoomAction } from '@/lib/clinic/actions/chamador';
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
      <PageHeader eyebrow="Chamador" title="Consultórios e unidades" description="Cada unidade possui filas e numeração independentes." actions={<div className="flex items-center gap-3"><ButtonLink href="/app/unidades" variant="primary" size="sm">Gerenciar unidades</ButtonLink><ButtonLink href="/app/chamador" variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" />Voltar</ButtonLink></div>} />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <Card>
        <CardHeader title="Unidades e consultórios" description={`${rooms.length} unidade(s)`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Nome</Th><Th>Tipo</Th><Th>Especialidades</Th><Th>Direção no painel</Th><Th>Situação</Th></tr></thead><tbody>
            {rooms.length === 0 ? <TableEmpty colSpan={5}>Nenhuma unidade cadastrada.</TableEmpty> : rooms.map((r) => (
              <tr key={r.id}>
                <Td className="font-semibold text-navy-900">{r.name}</Td>
                <Td><Badge tone={r.type === 'consultorio' ? 'mint' : 'navy'}>{r.type}</Badge></Td>
                <Td>{r.internal_code ?? '—'}</Td>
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
