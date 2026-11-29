import type { Metadata } from 'next';
import Link from 'next/link';
import { Building, ListChecks } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listSpecialties, listSettings } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Especialidades · Chamador · ClinicOS' };

export default async function EspecialidadesPage() {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [specialties, settings] = await Promise.all([listSpecialties(ctx), listSettings(ctx)]);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador"
        title="Especialidades"
        description="Numeração independente por especialidade dentro de cada unidade."
        actions={<Link href="/app/chamador/senhas" className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-[15px] font-bold text-white"><ListChecks className="h-4 w-4" /> Configurar prefixos</Link>}
      />
      <Card>
        <CardHeader title="Especialidades em uso" description={`${specialties.length} especialidade(s) identificadas nos profissionais e configurações`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Especialidade</Th><Th>Prefixo configurado</Th><Th>Origem</Th></tr></thead><tbody>
            {specialties.length === 0 ? <TableEmpty colSpan={3}>Nenhuma especialidade encontrada. Cadastre especialidades no perfil dos profissionais.</TableEmpty> : specialties.map((s) => {
              const setting = settings.find((x) => x.specialty === s);
              return (
                <tr key={s}>
                  <Td className="font-semibold text-navy-900">{s}</Td>
                  <Td className="font-mono font-bold">{setting?.prefix ?? 'C (padrão)'}</Td>
                  <Td>{setting ? 'Configuração + profissionais' : 'Profissionais'}</Td>
                </tr>
              );
            })}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>
      <p className="flex items-center gap-2 text-[13px] text-ink-500">
        <Building className="h-4 w-4" /> Para criar ou alterar especialidades de um profissional, use o cadastro de profissionais do ClinicOS.
      </p>
    </div>
  );
}
