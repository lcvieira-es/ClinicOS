import type { Metadata } from 'next';
import { ArrowLeft } from 'lucide-react';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getSpecialtyItem } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Detalhes da especialidade · Chamador · ClinicOS' };

export default async function SpecialtyDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const canManage = access.permissions.has('clinic_chamador:manage');
  const { id } = await params;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const specialty = await getSpecialtyItem(ctx, id);
  if (!specialty) notFound();

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador · Especialidades"
        title={specialty.name}
        description="Conteúdo cadastrado e utilização nas senhas da clínica."
        actions={
          <div className="flex items-center gap-2">
            <ButtonLink href="/app/chamador/especialidades" variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Lista
            </ButtonLink>
            {canManage ? (
              <ButtonLink href={`/app/chamador/especialidades/${specialty.id}/editar`} size="sm">
                Editar
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      <Card>
        <CardHeader title="Conteúdo" description="Texto cadastrado para esta especialidade." />
        <CardBody>
          {specialty.content ? (
            <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink-700">{specialty.content}</p>
          ) : (
            <p className="text-[15px] text-ink-400">Nenhum conteúdo cadastrado para esta especialidade.</p>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <CardHeader title="Configuração de senhas" description="Prefixo em uso nas senhas desta especialidade." />
          <CardBody className="space-y-2 text-[15px]">
            <p><span className="font-semibold text-ink-600">Prefixo: </span><span className="font-mono font-bold">{specialty.prefix ?? 'C (padrão)'}</span></p>
            <p><span className="font-semibold text-ink-600">Situação: </span><Badge tone={specialty.active ? 'success' : 'neutral'}>{specialty.active ? 'Ativa' : 'Inativa'}</Badge></p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Profissionais" description="Profissionais que atendem nesta especialidade." />
          <CardBody>
            {specialty.professionals.length === 0 ? (
              <p className="text-[15px] text-ink-400">Nenhum profissional vinculado.</p>
            ) : (
              <ul className="space-y-1 text-[15px] text-ink-700">
                {specialty.professionals.map((name) => <li key={name}>• {name}</li>)}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
