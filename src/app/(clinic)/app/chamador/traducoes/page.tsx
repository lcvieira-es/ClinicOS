import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink, Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Field, Input, Textarea } from '@/components/ui/input';
import {
  deleteTranslationAction,
  saveTranslationAction,
} from '@/lib/clinic/actions/chamador-i18n';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listLanguages, listTranslations } from '@/lib/chamador/i18n';

export const metadata: Metadata = { title: 'Traduções · Chamador · ClinicOS' };

export default async function TranslationsPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; lang?: string; q?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed || !access.modules.has('clinic_chamador_i18n')) {
    return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar ao chamador" />;
  }
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [languages, translations] = await Promise.all([
    listLanguages(ctx, true),
    listTranslations(ctx, { languageCode: sp.lang, q: sp.q }),
  ]);
  const canEdit = access.permissions.has('clinic_chamador:manage');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador · Multilíngue"
        title="Traduções"
        description="Textos de anúncio, instruções do painel e leitura fonética das senhas." actions={<ButtonLink href="/app/chamador" variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" />Voltar</ButtonLink>}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-card border border-line bg-white p-4">
        <div className="min-w-[180px] flex-1">
          <Field label="Idioma" htmlFor="lang">
            <select id="lang" name="lang" defaultValue={sp.lang ?? ''} className="h-10 w-full rounded-xl border border-line bg-white px-3 text-[15px]">
              <option value="">Todos</option>
              {languages.map((l) => <option key={l.code} value={l.code}>{l.name} ({l.code})</option>)}
            </select>
          </Field>
        </div>
        <div className="min-w-[200px] flex-1">
          <Field label="Buscar" htmlFor="q">
            <Input id="q" name="q" defaultValue={sp.q} placeholder="Chave ou texto" />
          </Field>
        </div>
        <Button type="submit" variant="secondary">Filtrar</Button>
      </form>

      <Card>
        <CardHeader title="Textos cadastrados" description={`${translations.length} tradução(ões)`} />
        <CardBody>
          <TableShell><Table>
            <thead><tr><Th>Idioma</Th><Th>Chave</Th><Th>Texto</Th><Th>Escopo</Th><Th /></tr></thead>
            <tbody>
              {translations.length === 0 ? (
                <TableEmpty colSpan={5}>Nenhuma tradução encontrada.</TableEmpty>
              ) : translations.map((t) => (
                <tr key={t.id}>
                  <Td className="font-mono">{t.language_code}</Td>
                  <Td className="font-mono text-[13px]">{t.key}</Td>
                  <Td className="max-w-[420px] break-words">{t.value}</Td>
                  <Td><Badge tone={t.clinic_id ? 'navy' : 'neutral'}>{t.clinic_id ? 'Clínica' : 'Global'}</Badge></Td>
                  <Td>
                    {canEdit && t.clinic_id ? (
                      <form action={deleteTranslationAction}>
                        <input type="hidden" name="id" value={t.id} />
                        <button type="submit" className="text-[13px] font-bold text-danger hover:underline">Excluir</button>
                      </form>
                    ) : null}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table></TableShell>
        </CardBody>
      </Card>

      {canEdit ? (
        <Card>
          <CardHeader title="Nova tradução" description="Sobrescreve o texto global quando salva com o mesmo idioma e chave." />
          <CardBody>
            <form action={saveTranslationAction} className="grid gap-4 sm:grid-cols-2">
              <Field label="Idioma *" htmlFor="languageCode">
                <select id="languageCode" name="languageCode" required className="h-10 w-full rounded-xl border border-line bg-white px-3 text-[15px]">
                  {languages.map((l) => <option key={l.code} value={l.code}>{l.name} ({l.code})</option>)}
                </select>
              </Field>
              <Field label="Chave *" htmlFor="key" hint="Ex.: panel.room, whatsapp.called, digit.2, letter.C">
                <Input id="key" name="key" required placeholder="panel.room" />
              </Field>
              <Field label="Texto *" htmlFor="value" className="sm:col-span-2">
                <Textarea id="value" name="value" required rows={3} placeholder="Dirija-se ao consultório {room}." />
              </Field>
              <div className="sm:col-span-2"><Button type="submit">Salvar tradução</Button></div>
            </form>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
