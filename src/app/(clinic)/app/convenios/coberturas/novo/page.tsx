import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ConfigForm } from '@/components/clinic/config-form';
import { createCoverageAction } from '@/lib/clinic/actions/convenios-admin';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listInsurerOptions, listPlanOptions } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Nova cobertura · Convênios · ClinicOS' };

export default async function NovaCoberturaPage() {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('convenios:coberturas')) return <AccessRestricted homeHref="/app/convenios/coberturas" homeLabel="Voltar" />;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const insurers = await listInsurerOptions(ctx);
  const plans = await listPlanOptions(ctx);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios · Coberturas" title="Nova cobertura" description="Informe o procedimento conforme o catálogo TUSS oficial." actions={<Link href="/app/convenios/coberturas" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900"><ArrowLeft className="h-4 w-4" /> Voltar</Link>} />
      <Alert variant="info" title="Catálogo TUSS">Não existem códigos fictícios neste módulo. Informe apenas códigos oficiais obtidos da operadora ou da fonte ANS. A estrutura aceita importação futura de catálogo.</Alert>
      <Card>
        <CardHeader title="Dados da cobertura" description="Campos obrigatórios marcados com *" />
        <CardBody>
          <ConfigForm action={createCoverageAction} submitLabel="Cadastrar cobertura" fields={[
            { name: 'insurerId', label: 'Operadora *', kind: 'select', options: [['', 'Selecione'], ...insurers.map((i) => [i.id, i.name] as [string, string])] },
            { name: 'planId', label: 'Plano *', kind: 'select', options: [['', 'Selecione'], ...plans.map((p) => [p.id, p.name] as [string, string])] },
            { name: 'tussCode', label: 'Código TUSS', hint: 'Somente números, conforme tabela oficial' },
            { name: 'description', label: 'Descrição do procedimento *', required: true },
            { name: 'specialty', label: 'Especialidade' },
            { name: 'attendanceType', label: 'Tipo de atendimento' },
            { name: 'coverage', label: 'Cobertura assistencial', kind: 'select', options: [['coberto','Coberto'],['parcial','Parcial'],['nao_coberto','Não coberto']] },
            { name: 'requiresAuthorization', label: 'Exige autorização', kind: 'checkbox' },
            { name: 'requiresAudit', label: 'Exige auditoria médica', kind: 'checkbox' },
            { name: 'usageLimit', label: 'Limite de utilização', type: 'number' },
            { name: 'gracePeriodDays', label: 'Prazo de carência (dias)', type: 'number' },
            { name: 'validFrom', label: 'Vigência inicial', type: 'date' },
            { name: 'validUntil', label: 'Vigência final', type: 'date' },
            { name: 'notes', label: 'Observações', kind: 'textarea', span: 2 },
          ]} />
        </CardBody>
      </Card>
    </div>
  );
}
