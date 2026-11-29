import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { ConfigForm } from '@/components/clinic/config-form';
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

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Chamador" title="Consultórios e unidades" description="Cada unidade possui filas e numeração independentes." actions={<Link href="/app/unidades" className="text-[15px] font-bold text-navy-900 hover:underline">Gerenciar unidades →</Link>} />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <Card>
        <CardHeader title="Unidades e consultórios" description={`${rooms.length} unidade(s)`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Nome</Th><Th>Tipo</Th><Th>Situação</Th></tr></thead><tbody>
            {rooms.length === 0 ? <TableEmpty colSpan={3}>Nenhuma unidade cadastrada.</TableEmpty> : rooms.map((r) => (
              <tr key={r.id}><Td className="font-semibold text-navy-900">{r.name}</Td><Td><Badge tone={r.type === 'consultorio' ? 'mint' : 'navy'}>{r.type}</Badge></Td><Td>Ativa</Td></tr>
            ))}
          </tbody></Table></TableShell>
          {canManage ? (
            <div className="mt-4 border-t border-line pt-4">
              <h3 className="mb-3 text-[16px] font-bold text-navy-900">Novo consultório</h3>
              <ConfigForm action={createRoomAction} submitLabel="Cadastrar consultório" fields={[
                { name: 'name', label: 'Nome do consultório *', required: true },
                { name: 'internalCode', label: 'Código interno' },
              ]} />
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
