import Link from 'next/link';
import { Video, Settings, Plus, Clock, CheckCircle2, XCircle, Users } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listEligibleAppointmentsForTelemedicine, listTelemedicineSessions } from '@/lib/telemedicina/service';
import { createTelemedicineSessionAction } from '@/lib/clinic/actions/telemedicina';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { formatDateTime } from '@/lib/format';

export const metadata = { title: 'Telemedicina' };

const statusLabel: Record<string, string> = {
  agendada: 'Agendada',
  sala_espera: 'Sala de espera',
  em_andamento: 'Em andamento',
  concluida: 'Concluída',
  cancelada: 'Cancelada',
  nao_compareceu: 'Não compareceu',
  erro: 'Erro',
};

export default async function TelemedicinaPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('telemedicina');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;

  const sp = await searchParams;
  const user = access.user;
  const canCreate = access.permissions.has('telemedicina:create');
  const canSettings = access.permissions.has('telemedicina:settings');
  const canJoin = access.permissions.has('telemedicina:join');
  /** Sessões em que a videochamada pode ser acionada (ativas). */
  const joinableStatuses = new Set(['agendada', 'sala_espera', 'em_andamento']);
  const [sessions, eligible] = await Promise.all([
    listTelemedicineSessions(user.id, user.activeClinicId),
    canCreate ? listEligibleAppointmentsForTelemedicine(user.id, user.activeClinicId) : Promise.resolve([]),
  ]);

  const counts = {
    total: sessions.length,
    aguardando: sessions.filter((s) => s.status === 'agendada' || s.status === 'sala_espera').length,
    emAndamento: sessions.filter((s) => s.status === 'em_andamento').length,
    concluidas: sessions.filter((s) => s.status === 'concluida').length,
  };

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Operação"
        title="Telemedicina"
        description="Sessões de atendimento remoto vinculadas às consultas da clínica."
        actions={canSettings ? (
          <ButtonLink href="/app/telemedicina/configuracoes" variant="outline" size="md">
            <Settings className="h-4 w-4" /> Configurações
          </ButtonLink>
        ) : undefined}
      />

      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Sessões</p><p className="mt-1 text-2xl font-bold text-navy-900">{counts.total}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Aguardando</p><p className="mt-1 text-2xl font-bold text-amber-600">{counts.aguardando}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Em andamento</p><p className="mt-1 text-2xl font-bold text-navy-900">{counts.emAndamento}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Concluídas</p><p className="mt-1 text-2xl font-bold text-emerald-600">{counts.concluidas}</p></CardBody></Card>
      </div>

      {canCreate ? (
        <Card>
          <CardHeader title="Nova sessão de telemedicina" description="Selecione uma consulta agendada para criar a sessão remota. A consulta original permanece como registro principal." />
          <CardBody>
            {eligible.length === 0 ? (
              <p className="text-sm text-ink-500">Não há consultas elegíveis sem sessão de telemedicina. Agende ou confirme uma consulta primeiro.</p>
            ) : (
              <form action={createTelemedicineSessionAction} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <label className="block flex-1">
                  <span className="mb-1.5 block text-xs font-semibold text-ink-700">Consulta</span>
                  <select name="appointmentId" required className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink-900">
                    <option value="">Selecione...</option>
                    {eligible.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </select>
                </label>
                <Button type="submit"><Plus className="h-4 w-4" /> Criar sessão</Button>
              </form>
            )}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Sessões" description="Histórico e status das teleconsultas." />
        <CardBody className="p-0">
          {sessions.length === 0 ? (
            <EmptyState icon={Video} title="Nenhuma sessão de telemedicina" description="Crie uma sessão a partir de uma consulta agendada." className="py-8" />
          ) : (
            <div className="divide-y divide-line">
              {sessions.map((s) => {
                const joinable = canJoin && joinableStatuses.has(s.status);
                const callLabel = s.status === 'em_andamento' ? 'Entrar na sala' : 'Iniciar vídeo';
                return (
                  <div key={s.id} className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-surface-50">
                    <Link href={`/app/telemedicina/sessoes/${s.id}`} className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-navy-900">{s.patient_name}</p>
                      <p className="truncate text-xs text-ink-500">{s.professional_name} · {s.unit_name}</p>
                      <p className="mt-0.5 text-[11px] text-ink-400">{formatDateTime(s.scheduled_start)}</p>
                    </Link>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={s.status === 'concluida' ? 'realizada' : s.status === 'cancelada' ? 'cancelada' : s.status === 'em_andamento' ? 'em_atendimento' : s.status === 'sala_espera' ? 'aguardando' : 'agendada'} />
                      <span className="hidden text-[11px] text-ink-400 sm:inline">{statusLabel[s.status] ?? s.status}</span>
                      {joinable ? (
                        <Link
                          href={`/app/telemedicina/sessoes/${s.id}/sala`}
                          title={s.consent_captured_at ? 'Abrir sala de vídeo' : 'Atenção: consentimento ainda não registrado'}
                          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-navy-900 px-3 text-xs font-semibold text-white hover:bg-navy-800"
                        >
                          <Video className="h-3.5 w-3.5" /> {callLabel}
                        </Link>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
