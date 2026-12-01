import type { Metadata } from 'next';
import { ArrowLeft } from 'lucide-react';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { SpecialtyForm } from '@/components/clinic/specialty-form';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getSpecialtyItem } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Editar especialidade · Chamador · ClinicOS' };

export default async function EditSpecialtyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('clinic_chamador:manage')) {
    return <AccessRestricted homeHref="/app/chamador/especialidades" homeLabel="Voltar" />;
  }
  const { id } = await params;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const specialty = await getSpecialtyItem(ctx, id);
  if (!specialty) notFound();

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador · Especialidades"
        title="Editar especialidade"
        description={`Altere o nome e o conteúdo de "${specialty.name}".`}
        actions={
          <ButtonLink href={`/app/chamador/especialidades/${specialty.id}`} variant="outline" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            Detalhes
          </ButtonLink>
        }
      />
      <SpecialtyForm mode="edit" specialty={specialty} />
    </div>
  );
}
