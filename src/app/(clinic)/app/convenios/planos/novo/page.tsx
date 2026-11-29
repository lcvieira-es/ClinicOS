import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ConfigForm } from '@/components/clinic/config-form';
import { createPlanAction } from '@/lib/clinic/actions/convenios-admin';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listInsurerOptions } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Novo plano · Convênios · ClinicOS' };

export default async function NovoPlanoPage() {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('convenios:planos')) return <AccessRestricted homeHref="/app/convenios/planos" homeLabel="Voltar" />;
  const insurers = await listInsurerOptions({ userId: access.user.id, clinicId: access.user.activeClinicId });

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios · Planos" title="Novo plano" description="Cadastre um produto da operadora." actions={<Link href="/app/convenios/planos" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900"><ArrowLeft className="h-4 w-4" /> Voltar</Link>} />
      <Card>
        <CardHeader title="Dados do plano" description="Campos obrigatórios marcados com *" />
        <CardBody>
          <ConfigForm action={createPlanAction} submitLabel="Cadastrar plano" fields={[
            { name: 'insurerId', label: 'Operadora *', kind: 'select', options: [['', 'Selecione'], ...insurers.map((i) => [i.id, i.name] as [string, string])] },
            { name: 'name', label: 'Nome do plano *', required: true },
            { name: 'code', label: 'Código na operadora *', required: true },
            { name: 'ansProductRegistration', label: 'Registro do produto ANS', hint: 'Quando aplicável' },
            { name: 'contractingType', label: 'Tipo de contratação', kind: 'select', options: [['coletivo_empresarial','Coletivo empresarial'],['individual_familiar','Individual ou familiar'],['coletivo_adesao','Coletivo por adesão']] },
            { name: 'segmentation', label: 'Segmentação assistencial', kind: 'select', options: [['ambulatorial','Ambulatorial'],['hospitalar_com_obstetricia','Hospitalar com obstetrícia'],['hospitalar_sem_obstetricia','Hospitalar sem obstetrícia'],['referencia','Referência'],['odontologica','Odontológica']] },
            { name: 'geographicCoverage', label: 'Abrangência geográfica' },
            { name: 'accommodation', label: 'Tipo de acomodação' },
            { name: 'hasCoparticipation', label: 'Possui coparticipação', kind: 'checkbox' },
            { name: 'coparticipationValue', label: 'Valor da coparticipação (R$)', type: 'number' },
            { name: 'coparticipationPercent', label: 'Percentual de coparticipação (%)', type: 'number' },
            { name: 'graceRules', label: 'Regras de carência', kind: 'textarea' },
            { name: 'specialties', label: 'Especialidades disponíveis', hint: 'Separe por vírgula', span: 2 },
            { name: 'commercializationStart', label: 'Início da comercialização', type: 'date' },
            { name: 'notes', label: 'Observações', kind: 'textarea', span: 2 },
          ]} />
        </CardBody>
      </Card>
    </div>
  );
}
