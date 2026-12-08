import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink, Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Field, Input } from '@/components/ui/input';
import { saveLanguageAction } from '@/lib/clinic/actions/chamador-i18n';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listLanguages } from '@/lib/chamador/i18n';

export const metadata: Metadata = { title: 'Idiomas · Chamador · ClinicOS' };

export default async function LanguagesPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed || !access.modules.has('clinic_chamador_i18n')) {
    return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar ao chamador" />;
  }
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const languages = await listLanguages(ctx);
  const canEdit = access.permissions.has('clinic_chamador:manage');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador · Multilíngue"
        title="Idiomas"
        description="Catálogo extensível. Novos idiomas podem ser adicionados sem alterar componentes." actions={<ButtonLink href="/app/chamador" variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" />Voltar</ButtonLink>}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <Card>
        <CardHeader title="Idiomas cadastrados" description={`${languages.length} idioma(s)`} />
        <CardBody>
          <TableShell><Table>
            <thead><tr><Th>Código BCP-47</Th><Th>Nome nativo</Th><Th>Nome em inglês</Th><Th>Situação</Th><Th>Origem</Th></tr></thead>
            <tbody>
              {languages.length === 0 ? (
                <TableEmpty colSpan={5}>Nenhum idioma cadastrado.</TableEmpty>
              ) : languages.map((l) => (
                <tr key={l.code}>
                  <Td className="font-mono font-bold text-navy-900">{l.code}</Td>
                  <Td>{l.name}</Td>
                  <Td>{l.english_name ?? '—'}</Td>
                  <Td><Badge tone={l.active ? 'success' : 'neutral'}>{l.active ? 'Ativo' : 'Inativo'}</Badge></Td>
                  <Td>{l.built_in ? 'Catálogo inicial' : 'Personalizado'}</Td>
                </tr>
              ))}
            </tbody>
          </Table></TableShell>
        </CardBody>
      </Card>

      {canEdit ? (
        <Card>
          <CardHeader title="Adicionar idioma" description="Use um código BCP-47, por exemplo pt-BR ou en-US." />
          <CardBody>
            <form action={saveLanguageAction} className="grid gap-4 sm:grid-cols-2">
              <Field label="Código BCP-47 *" htmlFor="code">
                <Input id="code" name="code" required placeholder="pt-BR" />
              </Field>
              <Field label="Nome nativo *" htmlFor="name">
                <Input id="name" name="name" required placeholder="Português (Brasil)" />
              </Field>
              <Field label="Nome em inglês" htmlFor="englishName">
                <Input id="englishName" name="englishName" placeholder="Portuguese (Brazil)" />
              </Field>
              <label className="flex items-end gap-2 pb-2 text-[14px] font-semibold text-ink-600">
                <input type="checkbox" name="active" defaultChecked className="h-4 w-4 accent-navy-900" />
                Ativo
              </label>
              <div className="sm:col-span-2">
                <Button type="submit">Salvar idioma</Button>
              </div>
            </form>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
