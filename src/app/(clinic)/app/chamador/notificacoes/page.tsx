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
  deleteWhatsappTemplateAction,
  saveNotificationSettingsAction,
  saveWhatsappTemplateAction,
} from '@/lib/clinic/actions/chamador-i18n';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { withTenant } from '@/lib/db';
import { listRooms } from '@/lib/clinic/chamador';
import { listLanguages } from '@/lib/chamador/i18n';

export const metadata: Metadata = { title: 'Notificações · Chamador · ClinicOS' };

interface SettingsRow {
  id: string; unit_id: string | null; unit_name: string | null; enabled: boolean;
  language_code: string | null; send_on_first_call: boolean; send_on_recall: boolean;
  phone_number_id: string | null; business_account_id: string | null; api_version: string;
  access_token_ref: string | null; webhook_verify_token_ref: string | null; app_secret_ref: string | null;
}
interface TemplateRow { id: string; language_code: string; key: string; template_name: string; body: string; approved: boolean }
interface LogRow { id: string; language_code: string | null; status: string; phone_e164: string | null; error: string | null; attempts: number; created_at: string }

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed || !access.modules.has('clinic_chamador_whatsapp')) {
    return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar ao chamador" />;
  }
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const canEdit = access.permissions.has('clinic_chamador:manage');
  const [languages, rooms, rows] = await Promise.all([
    listLanguages(ctx, true),
    listRooms(ctx),
    withTenant(ctx, async (tx) => ({
      settings: await tx.query<SettingsRow>(
        `select s.id, s.unit_id::text as unit_id, u.name as unit_name, s.enabled,
                s.language_code, s.send_on_first_call, s.send_on_recall,
                s.phone_number_id, s.business_account_id, s.api_version,
                s.access_token_ref, s.webhook_verify_token_ref, s.app_secret_ref
           from queue_notification_settings s left join clinic_units u on u.id = s.unit_id
          where s.clinic_id = $1 order by u.name nulls first`,
        [ctx.clinicId],
      ),
      templates: await tx.query<TemplateRow>(
        `select id, language_code, key, template_name, body, approved
           from queue_whatsapp_templates where clinic_id=$1 order by language_code, key`,
        [ctx.clinicId],
      ),
      logs: await tx.query<LogRow>(
        `select id, language_code, status, phone_e164, error, attempts, created_at::text as created_at
           from queue_notification_logs where clinic_id=$1 order by created_at desc limit 50`,
        [ctx.clinicId],
      ),
    })),
  ]);
  const refs = [...new Set(rows.settings.flatMap((s) => [
    s.access_token_ref, s.webhook_verify_token_ref, s.app_secret_ref,
  ]).filter((x): x is string => Boolean(x)))];

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador · WhatsApp"
        title="Notificações de chamada"
        description="Integração oficial WhatsApp Business Platform. Falhas aqui nunca interrompem o painel." actions={<ButtonLink href="/app/chamador" variant="outline" size="sm"><ArrowLeft className="h-3.5 w-3.5" />Voltar</ButtonLink>}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <Card>
        <CardHeader title="Configurações" description="Credenciais são informadas por referência a variáveis de ambiente — nunca expostas no navegador." />
        <CardBody>
          <TableShell><Table>
            <thead><tr><Th>Unidade</Th><Th>Habilitado</Th><Th>Idioma</Th><Th>1ª chamada</Th><Th>Rechamada</Th><Th>Número</Th></tr></thead>
            <tbody>
              {rows.settings.length === 0 ? <TableEmpty colSpan={6}>Nenhuma configuração. Use o formulário abaixo.</TableEmpty> : rows.settings.map((s) => (
                <tr key={s.id}>
                  <Td>{s.unit_name ?? 'Todas as unidades'}</Td>
                  <Td><Badge tone={s.enabled ? 'success' : 'neutral'}>{s.enabled ? 'Sim' : 'Não'}</Badge></Td>
                  <Td className="font-mono">{s.language_code ?? 'Padrão'}</Td>
                  <Td>{s.send_on_first_call ? 'Sim' : 'Não'}</Td>
                  <Td>{s.send_on_recall ? 'Sim' : 'Não'}</Td>
                  <Td className="font-mono text-[13px]">{s.phone_number_id ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table></TableShell>
          <p className="mt-3 text-[13px] text-ink-500">
            Variáveis configuradas: {refs.length === 0 ? 'nenhuma referência cadastrada' : refs.map((r) => `${r}=${process.env[r] ? 'presente' : 'ausente'}`).join(', ')}
          </p>
        </CardBody>
      </Card>

      {canEdit ? (
        <Card>
          <CardHeader title="Configurar integração" description="Deixe a unidade em branco para aplicar a toda a clínica." />
          <CardBody>
            <form action={saveNotificationSettingsAction} className="grid gap-4 sm:grid-cols-2">
              <Field label="Unidade" htmlFor="unitId">
                <select id="unitId" name="unitId" className="h-10 w-full rounded-xl border border-line bg-white px-3 text-[15px]">
                  <option value="">Todas as unidades</option>
                  {rooms.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.type})</option>)}
                </select>
              </Field>
              <Field label="Idioma padrão" htmlFor="languageCode">
                <select id="languageCode" name="languageCode" className="h-10 w-full rounded-xl border border-line bg-white px-3 text-[15px]">
                  <option value="">Preferência do paciente / clínica</option>
                  {languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                </select>
              </Field>
              <Field label="Phone Number ID (Meta)" htmlFor="phoneNumberId"><Input id="phoneNumberId" name="phoneNumberId" /></Field>
              <Field label="Business Account ID" htmlFor="businessAccountId"><Input id="businessAccountId" name="businessAccountId" /></Field>
              <Field label="Versão da API" htmlFor="apiVersion"><Input id="apiVersion" name="apiVersion" defaultValue="v21.0" /></Field>
              <Field label="Ref. do token de acesso (env)" htmlFor="accessTokenRef"><Input id="accessTokenRef" name="accessTokenRef" placeholder="WHATSAPP_ACCESS_TOKEN" /></Field>
              <Field label="Ref. do token de verificação (env)" htmlFor="webhookVerifyTokenRef"><Input id="webhookVerifyTokenRef" name="webhookVerifyTokenRef" placeholder="WHATSAPP_WEBHOOK_VERIFY_TOKEN" /></Field>
              <Field label="Ref. do segredo do app (env)" htmlFor="appSecretRef"><Input id="appSecretRef" name="appSecretRef" placeholder="WHATSAPP_APP_SECRET" /></Field>
              <label className="flex items-center gap-2 text-[14px] font-semibold text-ink-600"><input type="checkbox" name="enabled" className="h-4 w-4 accent-navy-900" /> Habilitar notificações</label>
              <label className="flex items-center gap-2 text-[14px] font-semibold text-ink-600"><input type="checkbox" name="sendOnFirstCall" defaultChecked className="h-4 w-4 accent-navy-900" /> Enviar na primeira chamada</label>
              <label className="flex items-center gap-2 text-[14px] font-semibold text-ink-600"><input type="checkbox" name="sendOnRecall" className="h-4 w-4 accent-navy-900" /> Enviar em rechamadas</label>
              <div className="sm:col-span-2"><Button type="submit">Salvar configuração</Button></div>
            </form>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Templates por idioma" description="Templates aprovados pela Meta quando exigidos." />
        <CardBody>
          <TableShell><Table>
            <thead><tr><Th>Idioma</Th><Th>Chave</Th><Th>Template</Th><Th>Aprovado</Th><Th /></tr></thead>
            <tbody>
              {rows.templates.length === 0 ? <TableEmpty colSpan={5}>Nenhum template cadastrado.</TableEmpty> : rows.templates.map((t) => (
                <tr key={t.id}>
                  <Td className="font-mono">{t.language_code}</Td><Td className="font-mono">{t.key}</Td>
                  <Td>{t.template_name}</Td>
                  <Td><Badge tone={t.approved ? 'success' : 'neutral'}>{t.approved ? 'Sim' : 'Não'}</Badge></Td>
                  <Td>{canEdit ? <form action={deleteWhatsappTemplateAction}><input type="hidden" name="id" value={t.id} /><button type="submit" className="text-[13px] font-bold text-danger hover:underline">Excluir</button></form> : null}</Td>
                </tr>
              ))}
            </tbody>
          </Table></TableShell>
          {canEdit ? (
            <form action={saveWhatsappTemplateAction} className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Idioma" htmlFor="tplLang"><select id="tplLang" name="languageCode" className="h-10 w-full rounded-xl border border-line bg-white px-3 text-[15px]">{languages.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}</select></Field>
              <Field label="Chave *" htmlFor="tplKey"><Input id="tplKey" name="key" required placeholder="called" /></Field>
              <Field label="Nome do template *" htmlFor="tplName"><Input id="tplName" name="templateName" required placeholder="chamada_senha_v1" /></Field>
              <Field label="Corpo *" htmlFor="tplBody"><Textarea id="tplBody" name="body" required rows={2} placeholder="Olá, {patient}! Sua senha {ticket} foi chamada..." /></Field>
              <label className="flex items-center gap-2 text-[14px] font-semibold text-ink-600"><input type="checkbox" name="approved" className="h-4 w-4 accent-navy-900" /> Aprovado</label>
              <div className="sm:col-span-2"><Button type="submit">Salvar template</Button></div>
            </form>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Histórico de notificações" description="Estados reportados pela API e pelos webhooks." />
        <CardBody>
          <TableShell><Table>
            <thead><tr><Th>Quando</Th><Th>Idioma</Th><Th>Destino</Th><Th>Status</Th><Th>Tentativas</Th><Th>Erro</Th></tr></thead>
            <tbody>
              {rows.logs.length === 0 ? <TableEmpty colSpan={6}>Nenhuma notificação registrada.</TableEmpty> : rows.logs.map((l) => (
                <tr key={l.id}>
                  <Td className="text-[13px]">{l.created_at.slice(0, 19).replace('T', ' ')}</Td>
                  <Td className="font-mono">{l.language_code ?? '—'}</Td>
                  <Td className="font-mono text-[13px]">{l.phone_e164 ?? '—'}</Td>
                  <Td><Badge tone={l.status === 'failed' ? 'danger' : l.status === 'read' || l.status === 'delivered' ? 'success' : 'neutral'}>{l.status}</Badge></Td>
                  <Td>{l.attempts}</Td><Td className="text-[13px] text-danger">{l.error ?? '—'}</Td>
                </tr>
              ))}
            </tbody>
          </Table></TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
