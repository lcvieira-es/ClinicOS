import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { withTenant } from '@/lib/db';
import {
  listInsurerOptions,
  listPatientInsurances,
  listPlanOptions,
} from '@/lib/clinic/convenios-data';
import { PatientInsuranceForm } from '@/components/clinic/patient-insurance-form';
import { setPatientInsuranceStatusAction } from '@/lib/clinic/actions/convenios-admin';

export const metadata: Metadata = { title: 'Vínculos de pacientes · Convênios · ClinicOS' };

export default async function PacientesConveniosPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; paciente?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [links, insurers, plans, patients] = await Promise.all([
    listPatientInsurances(ctx),
    listInsurerOptions(ctx),
    listPlanOptions(ctx),
    withTenant(ctx, (tx) =>
      tx.query<{ id: string; name: string }>(
        `select id, full_name as name from patients where clinic_id=$1 order by full_name limit 500`,
        [access.user.activeClinicId],
      ),
    ),
  ]);
  const canManage = access.permissions.has('convenios:operadoras');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios" title="Vínculos de pacientes" description="Carteirinhas, planos e situação dos convênios dos pacientes." />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <Card>
        <CardHeader title="Vínculos cadastrados" description={`${links.length} vínculo(s)`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Paciente</Th><Th>Operadora</Th><Th>Plano</Th><Th>Carteirinha</Th><Th>Titularidade</Th><Th>Validade</Th><Th>Situação</Th><Th /></tr></thead>
              <tbody>
                {links.length === 0 ? <TableEmpty colSpan={8}>Nenhum vínculo cadastrado.</TableEmpty> : links.map((l) => (
                  <tr key={String(l.id)}>
                    <Td className="font-semibold text-navy-900">{String(l.patient_name)}</Td>
                    <Td>{String(l.insurer_name)}</Td><Td>{String(l.plan_name ?? '—')}</Td>
                    <Td className="font-mono text-[13px]">{String(l.card_number ?? '—')}</Td>
                    <Td>{String(l.holder_type)}</Td><Td>{String(l.expiry_date ?? '—')}</Td>
                    <Td><StatusBadge status={String(l.status)} /></Td>
                    <Td>{l.is_primary ? <span className="text-[13px] font-bold text-navy-900">Principal</span> : null}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canManage ? (
            <>
              <div className="mt-4 border-t border-line pt-4">
                <h3 className="mb-3 text-[16px] font-bold text-navy-900">Novo vínculo</h3>
                <PatientInsuranceForm patients={patients} insurers={insurers} plans={plans} defaultPatientId={sp.paciente} />
              </div>
              <form action={setPatientInsuranceStatusAction} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
                <div><label htmlFor="linkId" className="text-[13px] font-bold text-ink-600">ID do vínculo</label><input id="linkId" name="id" className="mt-1 h-10 rounded-xl border border-line px-3 text-[15px]" required /></div>
                <div>
                  <label htmlFor="linkStatus" className="text-[13px] font-bold text-ink-600">Nova situação</label>
                  <select id="linkStatus" name="status" className="mt-1 h-10 rounded-xl border border-line bg-white px-3 text-[15px]">
                    <option value="ativo">Ativo</option><option value="inativo">Inativo</option>
                    <option value="suspenso">Suspenso</option><option value="expirado">Expirado</option>
                  </select>
                </div>
                <button type="submit" className="h-10 rounded-xl bg-navy-900 px-5 text-[15px] font-bold text-white">Atualizar</button>
              </form>
            </>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
