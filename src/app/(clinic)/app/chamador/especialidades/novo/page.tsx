import type { Metadata } from 'next';
import { ArrowLeft } from 'lucide-react';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { SpecialtyForm } from '@/components/clinic/specialty-form';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';

export const metadata: Metadata = { title: 'Nova especialidade · Chamador · ClinicOS' };

export default async function NewSpecialtyPage() {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('clinic_chamador:manage')) {
    return <AccessRestricted homeHref="/app/chamador/especialidades" homeLabel="Voltar" />;
  }

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador · Especialidades"
        title="Nova especialidade"
        description="Cadastre o nome e o conteúdo da especialidade."
        actions={
          <ButtonLink href="/app/chamador/especialidades" variant="outline" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar
          </ButtonLink>
        }
      />
      <SpecialtyForm mode="create" />
    </div>
  );
}
