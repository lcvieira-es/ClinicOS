import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ConfigForm } from '@/components/clinic/config-form';
import { createPriceTableAction } from '@/lib/clinic/actions/convenios-admin';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listInsurerOptions, listPlanOptions } from '@/lib/clinic/convenios-data';

export const metadata: Metadata = { title: 'Nova tabela · Convênios · ClinicOS' };

export default async function NovaTabelaPage() {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('convenios:tabelas_precos')) return <AccessRestricted homeHref="/app/convenios/tabelas" homeLabel="Voltar" />;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const insurers = await listInsurerOptions(ctx);
  const plans = await listPlanOptions(ctx);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios · Tabelas" title="Nova tabela de preços" description="Defina a vigência da tabela antes de adicionar os procedimentos." actions={<Link href="/app/convenios/tabelas" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900"><ArrowLeft className="h-4 w-4" /> Voltar</Link>} />
      <Card>
        <CardHeader title="Dados da tabela" description="Campos obrigatórios marcados com *" />
        <CardBody>
          <ConfigForm action={createPriceTableAction} submitLabel="Criar tabela" fields={[
            { name: 'insurerId', label: 'Operadora *', kind: 'select', options: [['', 'Selecione'], ...insurers.map((i) => [i.id, i.name] as [string, string])] },
            { name: 'planId', label: 'Plano', kind: 'select', options: [['', 'Todos os planos'], ...plans.map((p) => [p.id, p.name] as [string, string])] },
            { name: 'name', label: 'Nome da tabela *', required: true },
            { name: 'version', label: 'Versão', defaultValue: '1' },
            { name: 'validFrom', label: 'Início da vigência *', type: 'date', required: true },
            { name: 'validUntil', label: 'Fim da vigência', type: 'date' },
            { name: 'notes', label: 'Observações', kind: 'textarea', span: 2 },
          ]} />
        </CardBody>
      </Card>
    </div>
  );
}
