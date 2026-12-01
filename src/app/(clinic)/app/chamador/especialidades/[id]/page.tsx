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
        <CardHeader title="Dados da especialidade" description="Campos cadastrados no chamador." />
        <CardBody className="space-y-4 text-[15px]">
          <div>
            <p className="font-semibold text-ink-600">Especialidade</p>
            <p className="text-ink-900">{specialty.name}</p>
          </div>
          <div>
            <p className="font-semibold text-ink-600">Conteúdo</p>
            {specialty.content ? (
              <p className="whitespace-pre-wrap leading-relaxed text-ink-700">{specialty.content}</p>
            ) : (
              <p className="text-ink-400">Nenhum conteúdo cadastrado para esta especialidade.</p>
            )}
          </div>
          <div>
            <p className="font-semibold text-ink-600">Prefixo</p>
            <p className="font-mono font-bold text-ink-900">{specialty.prefix ?? 'C (padrão)'}</p>
          </div>
          <div>
            <p className="font-semibold text-ink-600">Origem</p>
            <p className="text-ink-900">{specialty.origin}</p>
          </div>
          <div>
            <span className="font-semibold text-ink-600">Situação: </span>
            <Badge tone={specialty.active ? 'success' : 'neutral'}>{specialty.active ? 'Ativa' : 'Inativa'}</Badge>
          </div>
        </CardBody>
      </Card>

      <div className="grid gap-5 lg:grid-cols-1">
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
