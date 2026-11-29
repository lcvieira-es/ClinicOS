import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { InsurerForm } from '@/components/clinic/insurer-form';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';

export const metadata: Metadata = { title: 'Nova operadora · Convênios · ClinicOS' };

export default async function NovaOperadoraPage() {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('convenios:operadoras')) {
    return <AccessRestricted homeHref="/app/convenios/operadoras" homeLabel="Voltar às operadoras" />;
  }

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Convênios · Operadoras"
        title="Nova operadora"
        description="Preencha a identificação e, em seguida, os demais dados da operadora."
        actions={<Link href="/app/convenios/operadoras" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900 hover:bg-sky-50"><ArrowLeft className="h-4 w-4" /> Voltar</Link>}
      />
      <Card>
        <CardHeader title="Cadastro de operadora" description="O código interno é gerado automaticamente" />
        <CardBody><InsurerForm action="create" /></CardBody>
      </Card>
    </div>
  );
}
