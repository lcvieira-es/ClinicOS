import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { DeleteConfirm } from '@/components/clinic/delete-confirm';
import { deleteSpecialtyAction } from '@/lib/clinic/actions/chamador';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listSpecialtyItems } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Especialidades · Chamador · ClinicOS' };

const btn = 'inline-flex items-center justify-center rounded-lg border px-3 py-1.5 text-[13px] font-semibold transition';

export default async function EspecialidadesPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const canManage = access.permissions.has('clinic_chamador:manage');
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const specialties = await listSpecialtyItems(ctx);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador"
        title="Especialidades"
        description="Conteúdo, prefixo e origem de cada especialidade utilizada nas senhas."
        actions={<div className="flex items-center gap-3">{canManage ? <ButtonLink href="/app/chamador/especialidades/novo" size="sm">Nova especialidade</ButtonLink> : null}<ButtonLink href="/app/chamador" variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" />Voltar</ButtonLink></div>}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <Card>
        <CardHeader
          title="Especialidades cadastradas"
          description={`${specialties.length} especialidade(s) no catálogo da clínica`}
        />
        <CardBody>
          <TableShell><Table>
            <thead><tr>
              <Th>Especialidade</Th><Th>Conteúdo</Th><Th>Prefixo</Th><Th>Origem</Th><Th>Ações</Th>
            </tr></thead>
            <tbody>
              {specialties.length === 0 ? (
                <TableEmpty colSpan={5}>
                  Nenhuma especialidade cadastrada. Clique em &quot;Nova especialidade&quot; para começar.
                </TableEmpty>
              ) : specialties.map((s) => (
                <tr key={s.id}>
                  <Td className="font-semibold text-navy-900">{s.name}</Td>
                  <Td className="max-w-[320px] text-[14px] text-ink-600">
                    {s.content ? (
                      <span className="line-clamp-2">{s.content}</span>
                    ) : (
                      <span className="text-ink-400">Sem conteúdo cadastrado</span>
                    )}
                  </Td>
                  <Td className="font-mono font-bold">{s.prefix ?? 'C (padrão)'}</Td>
                  <Td><Badge tone="neutral">{s.origin}</Badge></Td>
                  <Td>
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/app/chamador/especialidades/${s.id}`}
                        className={`${btn} border-line bg-white text-navy-900 hover:bg-sky-25`}
                      >
                        Detalhes
                      </Link>
                      {canManage ? (
                        <>
                          <Link
                            href={`/app/chamador/especialidades/${s.id}/editar`}
                            className={`${btn} border-line bg-white text-navy-900 hover:bg-sky-25`}
                          >
                            Editar
                          </Link>
                          <form action={deleteSpecialtyAction} className="inline">
                            <input type="hidden" name="id" value={s.id} />
                            <button
                              type="button"
                              className={`${btn} delete-trigger border-red-200 bg-white text-red-600 hover:bg-danger-soft`}
                            >
                              Excluir
                            </button>
                          </form>
                        </>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table></TableShell>
        </CardBody>
      </Card>

      {canManage ? <DeleteConfirm /> : null}
    </div>
  );
}
