'use client';

import { useActionState } from 'react';
import { AlertCircle, CheckCircle2, Link2, PlugZap, Power, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/badge';
import {
  activateWhatsappIntegrationAction,
  deactivateWhatsappIntegrationAction,
  saveWhatsappIntegrationAction,
  testWhatsappIntegrationAction,
} from '@/lib/clinic/actions/whatsapp-integration';
import { formatDateTime } from '@/lib/format';

type Integration = {
  id: string;
  waba_id: string | null;
  phone_number_id: string;
  display_phone_number: string | null;
  verified_name: string | null;
  connection_status: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  has_token: boolean;
};

type Summary = {
  messages: { pending: number; sent: number; delivered: number; read: number; failed: number; pendingConfirmation: number };
  webhooks: { received: number; failed: number; ignored: number };
  integrations: { active: number; inactive: number; withExpiredToken: number };
} | null;

type Message = {
  id: string;
  patient_name: string | null;
  direction: string;
  body: string;
  status: string;
  created_at: string;
};

function Feedback({ state }: { state: { error?: string; success?: string; details?: string } }) {
  if (state.error) {
    return <div className="rounded-xl border border-red-200 bg-danger-soft/60 px-4 py-3 text-xs font-medium text-red-700" role="alert"><div className="flex items-center gap-2"><AlertCircle className="h-4 w-4" />{state.error}</div></div>;
  }
  if (state.success) {
    return <div className="rounded-xl border border-emerald-200 bg-success-soft/60 px-4 py-3 text-xs font-medium text-emerald-700" role="status"><div className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" />{state.success}</div>{state.details ? <p className="mt-1 text-[11px] text-emerald-700/90">{state.details}</p> : null}</div>;
  }
  return null;
}

function ActionForm({
  action,
  integrationId,
  label,
  icon: Icon,
  variant = 'secondary',
}: {
  action: (prev: any, fd: FormData) => Promise<any>;
  integrationId: string;
  label: string;
  icon: any;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-2">
      <input type="hidden" name="integrationId" value={integrationId} />
      <Button type="submit" variant={variant} size="sm" disabled={pending}>
        <Icon className={`h-4 w-4 ${pending ? 'animate-spin' : ''}`} />
        {pending ? 'Processando...' : label}
      </Button>
      <Feedback state={state} />
    </form>
  );
}

export default function WhatsappIntegrationClient({
  integrations,
  summary,
  recentMessages,
}: {
  integrations: Integration[];
  summary: Summary;
  recentMessages: Message[];
}) {
  const [saveState, saveAction, saving] = useActionState(saveWhatsappIntegrationAction, {});
  const current = integrations[0] ?? null;

  return (
    <div className="animate-fade space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-400">WhatsApp</p>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">Integracao WhatsApp Cloud API</h1>
          <p className="mt-1 text-xs text-ink-500">Conecte o numero oficial da clinica. Credenciais sao criptografadas no servidor e nunca exibidas.</p>
        </div>
        <a href="/app/whatsapp" className="inline-flex h-9 items-center rounded-xl border border-line px-3 text-xs font-semibold text-ink-700 hover:bg-surface-50">Voltar ao WhatsApp</a>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Enviadas</p><p className="mt-1 text-2xl font-bold text-navy-900">{summary?.messages.sent ?? 0}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Entregues/Lidas</p><p className="mt-1 text-2xl font-bold text-navy-900">{(summary?.messages.delivered ?? 0) + (summary?.messages.read ?? 0)}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Falhas</p><p className="mt-1 text-2xl font-bold text-red-600">{summary?.messages.failed ?? 0}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Pendentes confirmacao</p><p className="mt-1 text-2xl font-bold text-amber-600">{summary?.messages.pendingConfirmation ?? 0}</p></CardBody></Card>
      </div>

      <Card>
        <CardHeader title="Configuracao da integracao" description="Cada clinica usa seu proprio WABA/numero/token. O token e write-only." />
        <CardBody>
          <form action={saveAction} className="space-y-4">
            <Feedback state={saveState} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nome comercial verificado" htmlFor="verifiedName"><Input id="verifiedName" name="verifiedName" defaultValue={current?.verified_name ?? ''} placeholder="Clinica Exemplo" /></Field>
              <Field label="Numero exibido" htmlFor="displayPhoneNumber"><Input id="displayPhoneNumber" name="displayPhoneNumber" defaultValue={current?.display_phone_number ?? ''} placeholder="+55 11 99999-0000" /></Field>
              <Field label="WABA ID" htmlFor="wabaId"><Input id="wabaId" name="wabaId" defaultValue={current?.waba_id ?? ''} placeholder="WABA ID" /></Field>
              <Field label="Phone Number ID *" htmlFor="phoneNumberId"><Input id="phoneNumberId" name="phoneNumberId" required defaultValue={current?.phone_number_id ?? ''} placeholder="Phone Number ID" /></Field>
              <Field label="Business ID (opcional)" htmlFor="businessId"><Input id="businessId" name="businessId" defaultValue={''} placeholder="Business ID" /></Field>
              <Field label={current?.has_token ? 'Novo Access Token (deixe vazio para manter)' : 'Access Token *'} htmlFor="accessToken">
                <Input id="accessToken" name="accessToken" type="password" autoComplete="off" placeholder={current?.has_token ? '•••••••• (ja configurado)' : 'Cole o token aqui'} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-ink-400">O token nunca e exibido. Salvamento nao ativa automaticamente a integracao.</p>
              <Button type="submit" disabled={saving}><ShieldCheck className={`h-4 w-4 ${saving ? 'animate-pulse' : ''}`} />{saving ? 'Salvando...' : 'Salvar configuracao'}</Button>
            </div>
          </form>
        </CardBody>
      </Card>

      {current ? (
        <Card>
          <CardHeader title="Status e acoes" description="Teste a conexao antes de ativar. O teste nao envia mensagens." />
          <CardBody className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="text-ink-500">Status:</span>
              <StatusBadge status={current.is_active ? 'ativo' : 'inativo'} />
              <span className="rounded-full bg-surface-100 px-2.5 py-1 font-medium text-ink-700">Conexao: {current.connection_status}</span>
              <span className="text-ink-400">Atualizado: {formatDateTime(current.updated_at)}</span>
              <span className="text-ink-400">Token: {current.has_token ? 'configurado' : 'ausente'}</span>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              <ActionForm action={testWhatsappIntegrationAction} integrationId={current.id} label="Testar conexao" icon={PlugZap} variant="secondary" />
              <ActionForm action={activateWhatsappIntegrationAction} integrationId={current.id} label="Ativar integracao" icon={Power} variant="primary" />
              <ActionForm action={deactivateWhatsappIntegrationAction} integrationId={current.id} label="Desativar" icon={RefreshCw} variant="danger" />
            </div>
            <p className="text-[11px] text-ink-400">A ativacao so e permitida apos teste de conexao bem-sucedido. A desativacao nao remove historico.</p>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Monitoramento" description="Indicadores reais da clinica (sem dados ficticios)." />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 text-xs">
            <div className="rounded-xl border border-line p-3"><p className="text-ink-400">Webhooks recebidos</p><p className="mt-1 text-lg font-bold text-navy-900">{summary?.webhooks.received ?? 0}</p></div>
            <div className="rounded-xl border border-line p-3"><p className="text-ink-400">Webhooks com falha</p><p className="mt-1 text-lg font-bold text-navy-900">{summary?.webhooks.failed ?? 0}</p></div>
            <div className="rounded-xl border border-line p-3"><p className="text-ink-400">Webhooks ignorados</p><p className="mt-1 text-lg font-bold text-navy-900">{summary?.webhooks.ignored ?? 0}</p></div>
            <div className="rounded-xl border border-line p-3"><p className="text-ink-400">Integracoes ativas</p><p className="mt-1 text-lg font-bold text-navy-900">{summary?.integrations.active ?? 0}</p></div>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Mensagens recentes" description="Ultimas mensagens registradas para esta clinica." />
        <CardBody className="p-0">
          {recentMessages.length === 0 ? (
            <div className="px-5 py-8 text-center text-xs text-ink-400">Nenhuma mensagem registrada.</div>
          ) : (
            <div className="divide-y divide-line">
              {recentMessages.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink-900">{m.patient_name ?? 'Sem paciente'} <span className="font-normal text-ink-400">({m.direction})</span></p>
                    <p className="truncate text-[11px] text-ink-500">{m.body}</p>
                    <p className="text-[10px] text-ink-400">{formatDateTime(m.created_at)}</p>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] text-amber-800">
        <div className="flex items-start gap-2"><Link2 className="mt-0.5 h-4 w-4" /><p><strong>Webhook (Meta):</strong> <code>/api/chamador/whatsapp/webhook</code>. Configure o callback na Meta e use teste controlado antes de qualquer uso real. Esta tela não ativa integração automaticamente e não envia mensagens de teste.</p></div>
      </div>
    </div>
  );
}
