import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ConfigForm } from '@/components/clinic/config-form';
import { createContractAction } from '@/lib/clinic/actions/convenios-admin';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listInsurerOptions, listUnitOptions } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Novo contrato · Convênios · ClinicOS' };

export default async function NovoContratoPage() {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('convenios:contratos')) return <AccessRestricted homeHref="/app/convenios/contratos" homeLabel="Voltar" />;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [insurers, units] = await Promise.all([listInsurerOptions(ctx), listUnitOptions(ctx)]);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios · Contratos" title="Novo contrato" description="Cadastre a vigência e as condições contratuais com a operadora." actions={<Link href="/app/convenios/contratos" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900"><ArrowLeft className="h-4 w-4" /> Voltar</Link>} />
      <Card>
        <CardHeader title="Dados do contrato" description="Campos obrigatórios marcados com *" />
        <CardBody>
          <ConfigForm action={createContractAction} submitLabel="Cadastrar contrato" fields={[
            { name: 'insurerId', label: 'Operadora *', kind: 'select', options: [['', 'Selecione'], ...insurers.map((i) => [i.id, i.name] as [string, string])] },
            { name: 'unitId', label: 'Unidade credenciada', kind: 'select', options: [['', 'Todas as unidades'], ...units.map((u) => [u.id, u.name] as [string, string])] },
            { name: 'number', label: 'Número do contrato *', required: true },
            { name: 'contractType', label: 'Tipo de contrato' },
            { name: 'signedAt', label: 'Data de assinatura', type: 'date' },
            { name: 'startDate', label: 'Início da vigência *', type: 'date', required: true },
            { name: 'endDate', label: 'Término da vigência', type: 'date' },
            { name: 'paymentTermDays', label: 'Prazo de pagamento (dias)', type: 'number', defaultValue: '30' },
            { name: 'billingPeriodicity', label: 'Periodicidade de faturamento', kind: 'select', options: [['mensal','Mensal'],['semanal','Semanal'],['quinzenal','Quinzenal'],['bimestral','Bimestral'],['trimestral','Trimestral'],['semestral','Semestral'],['anual','Anual']] },
            { name: 'adjustmentIndex', label: 'Índice de reajuste' },
            { name: 'adjustmentBaseDate', label: 'Data-base do reajuste', type: 'date' },
            { name: 'adjustmentPercent', label: 'Percentual de reajuste (%)', type: 'number', defaultValue: '0' },
            { name: 'notes', label: 'Observações', kind: 'textarea', span: 2 },
          ]} />
        </CardBody>
      </Card>
    </div>
  );
}
