import type { Metadata } from 'next';
import Link from 'next/link';
import { ButtonLink } from '@/components/ui/button';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listCalls } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Histórico · Chamador · ClinicOS' };

export default async function HistoricoPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; unitId?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const calls = await listCalls(
    { userId: access.user.id, clinicId: access.user.activeClinicId },
    { unitId: sp.unitId, limit: 200 },
  );
  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Chamador" title="Histórico de chamadas" description="Todas as chamadas e rechamadas são preservadas para auditoria." actions={<ButtonLink href="/app/chamador" variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" />Voltar</ButtonLink>} />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <Card>
        <CardHeader title="Chamadas registradas" description={`${calls.length} registro(s)`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Senha</Th><Th>Paciente</Th><Th>Consultório</Th><Th>Unidade</Th><Th>Especialidade</Th><Th>Tipo</Th><Th>Responsável</Th><Th>Horário</Th></tr></thead><tbody>
            {calls.length === 0 ? <TableEmpty colSpan={8}>Nenhuma chamada registrada.</TableEmpty> : calls.map((c) => (
              <tr key={c.id}>
                <Td className="font-mono font-bold text-navy-900">{c.ticket_text}</Td><Td className="font-semibold">{c.patient_name}</Td>
                <Td>{c.room ?? '—'}</Td><Td>{c.unit_name}</Td><Td>{c.specialty || '—'}</Td>
                <Td>{c.call_type === 'rechamada' ? 'Rechamada' : 'Chamada'}</Td>
                <Td>{c.called_by_name ?? '—'}</Td><Td className="font-mono text-[13px]">{c.called_at}</Td>
              </tr>
            ))}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
