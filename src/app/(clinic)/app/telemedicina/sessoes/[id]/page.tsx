import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getTelemedicineSession } from '@/lib/telemedicina/service';
import { createTelemedicineInviteAction, recordTelemedicineConsentAction, updateTelemedicineStatusAction } from '@/lib/clinic/actions/telemedicina';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/format';

export const metadata = { title: 'Sessão de telemedicina' };

const nextActions: Array<{ status: string; label: string; permission: string; variant?: 'primary' | 'secondary' | 'danger' }> = [
  { status: 'sala_espera', label: 'Mover para sala de espera', permission: 'telemedicina:edit', variant: 'secondary' },
  { status: 'em_andamento', label: 'Iniciar atendimento', permission: 'telemedicina:start', variant: 'primary' },
  { status: 'concluida', label: 'Concluir', permission: 'telemedicina:start', variant: 'primary' },
  { status: 'nao_compareceu', label: 'Não compareceu', permission: 'telemedicina:edit', variant: 'secondary' },
  { status: 'cancelada', label: 'Cancelar sessão', permission: 'telemedicina:cancel', variant: 'danger' },
];

export default async function TelemedicinaSessaoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; erro?: string; invite?: string; exp?: string }>;
}) {
  const access = await requireModule('telemedicina');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const { id } = await params;
  const sp = await searchParams;
  const session = await getTelemedicineSession(access.user.id, access.user.activeClinicId, id);
  if (!session) notFound();

  const can = (p: string) => access.permissions.has(p);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Telemedicina"
        title={session.patient_name}
        description={`Sessão remota · ${formatDateTime(session.scheduled_start)}`}
        actions={<div className="flex flex-wrap gap-2"><Link href="/app/telemedicina" className="inline-flex h-9 items-center gap-2 rounded-xl border border-line px-3 text-xs font-semibold text-ink-700 hover:bg-surface-50"><ArrowLeft className="h-4 w-4" />Voltar</Link>{can('telemedicina:join') ? <Link href={`/app/telemedicina/sessoes/${session.id}/sala-espera`} className="inline-flex h-9 items-center gap-2 rounded-xl border border-mint/40 bg-mint/10 px-3 text-xs font-semibold text-navy-900 hover:bg-mint/20">Sala de espera</Link> : null}{can('telemedicina:join') ? <Link href={`/app/telemedicina/sessoes/${session.id}/sala`} className="inline-flex h-9 items-center gap-2 rounded-xl bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800">Entrar na sala</Link> : null}</div>}
      />

      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.invite ? (
        <Alert variant="warning">
          <p className="font-semibold">Link do paciente (exibido uma vez)</p>
          <p className="mt-1 break-all text-xs">{`${process.env.NEXT_PUBLIC_APP_URL ?? ''}/telemedicina/acesso/${sp.invite}`}</p>
          {sp.exp ? <p className="mt-1 text-[11px]">Expira em: {decodeURIComponent(sp.exp)}</p> : null}
          <p className="mt-1 text-[11px]">Compartilhe apenas com o paciente autorizado. O token não é armazenado em texto puro.</p>
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Dados da sessão" description="Vinculada à consulta existente (sem duplicidade de registro)." />
          <CardBody className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2 items-center">
              <StatusBadge status={session.status === 'concluida' ? 'realizada' : session.status === 'cancelada' ? 'cancelada' : session.status === 'em_andamento' ? 'em_atendimento' : session.status === 'sala_espera' ? 'aguardando' : 'agendada'} />
              <span className="text-xs text-ink-500">Status: {session.status}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 text-xs text-ink-700">
              <p><span className="text-ink-400">Paciente:</span> {session.patient_name}</p>
              <p><span className="text-ink-400">Profissional:</span> {session.professional_name}</p>
              <p><span className="text-ink-400">Unidade:</span> {session.unit_name}</p>
              <p><span className="text-ink-400">Tipo consulta:</span> {session.appointment_type}</p>
              <p><span className="text-ink-400">Início agendado:</span> {formatDateTime(session.scheduled_start)}</p>
              <p><span className="text-ink-400">Fim agendado:</span> {formatDateTime(session.scheduled_end)}</p>
              <p><span className="text-ink-400">Sala (provider):</span> {session.room_name}</p>
              <p><span className="text-ink-400">Consentimento:</span> {session.consent_captured_at ? formatDateTime(session.consent_captured_at) : 'Pendente'}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              <strong>Sala de vídeo:</strong> base preparada (sessão/sala/participantes/auditoria). A videoconferência LiveKit será habilitada na Fase 2 após configuração de credenciais e infraestrutura de mídia. Nenhuma chamada de vídeo externa é realizada nesta fase.
            </div>
          </CardBody>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Consentimento" description="Registro obrigatório antes do atendimento remoto." />
            <CardBody className="space-y-2">
              {can('telemedicina:edit') ? (
                <div className="flex gap-2">
                  <form action={recordTelemedicineConsentAction}>
                    <input type="hidden" name="sessionId" value={session.id} />
                    <input type="hidden" name="granted" value="true" />
                    <Button type="submit" size="sm"><ShieldCheck className="h-4 w-4" />Registrar consentimento</Button>
                  </form>
                  <form action={recordTelemedicineConsentAction}>
                    <input type="hidden" name="sessionId" value={session.id} />
                    <input type="hidden" name="granted" value="false" />
                    <Button type="submit" size="sm" variant="secondary">Registrar recusa</Button>
                  </form>
                </div>
              ) : <p className="text-xs text-ink-500">Sem permissão para registrar consentimento.</p>}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Link do paciente" description="Gere um link temporário (6h) para sala de espera." />
            <CardBody>
              {can('telemedicina:edit') ? (
                <form action={createTelemedicineInviteAction}>
                  <input type="hidden" name="sessionId" value={session.id} />
                  <Button type="submit" size="sm" variant="secondary" className="w-full justify-center">Gerar link do paciente</Button>
                </form>
              ) : <p className="text-xs text-ink-500">Sem permissão.</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Ações da sessão" description="Transições operacionais auditadas." />
            <CardBody className="space-y-2">
              {nextActions.filter((a) => can(a.permission) && a.status !== session.status).map((a) => (
                <form key={a.status} action={updateTelemedicineStatusAction}>
                  <input type="hidden" name="sessionId" value={session.id} />
                  <input type="hidden" name="status" value={a.status} />
                  <Button type="submit" size="sm" variant={a.variant ?? 'secondary'} className="w-full justify-center">{a.label}</Button>
                </form>
              ))}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
