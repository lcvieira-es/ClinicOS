import Link from 'next/link';
import { ArrowLeft, CalendarDays } from 'lucide-react';
import { notFound } from 'next/navigation';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getAppointment, getAppointmentStatusHistory } from '@/lib/clinic/agenda';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Alert } from '@/components/ui/alert';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import {
  callPatientAction, recallPatientAction, confirmPresenceAction,
  startServiceAction, noShowAction,
} from '@/lib/clinic/actions/chamador';
import { withTenant } from '@/lib/db';

export const metadata = { title: 'Consulta' };

export default async function ConsultaDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('consultas');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const { id } = await params;
  const sp = await searchParams;
  const user = access.user;

  const [appointment, history] = await Promise.all([
    getAppointment(user.id, user.activeClinicId, id),
    getAppointmentStatusHistory(user.id, user.activeClinicId, id),
  ]);

  if (!appointment) notFound();

  // Chamador: disponível apenas se o módulo estiver na assinatura e o perfil
  // tiver permissão para chamar. Nunca expor a ação se o módulo estiver bloqueado.
  const chamador = await withTenant(
    { userId: user.id, clinicId: user.activeClinicId },
    async (tx) => {
      const rows = await tx.query<{ enabled: boolean }>(
        `select exists (
           select 1 from clinic_modules cm join modules m on m.id = cm.module_id
          where cm.clinic_id=$1 and m.key='clinic_chamador'
            and cm.enabled and m.is_active
            and (cm.expires_at is null or cm.expires_at > now())
         ) as enabled`,
        [user.activeClinicId],
      );
      return {
        enabled: Boolean(rows[0]?.enabled) && access.permissions.has('clinic_chamador:call'),
        ticket: (
          await tx.query<{ id: string; ticket: string; status: string }>(
            `select id, ticket, status from queue_tickets
              where clinic_id=$1 and appointment_id=$2::uuid and deleted_at is null`,
            [user.activeClinicId, id],
          )
        )[0] ?? null,
      };
    },
  );

  const callAction = (
    action: (formData: FormData) => Promise<void>,
    label: string,
    variant: 'primary' | 'secondary' | 'danger' = 'secondary',
  ) => (
    <form action={action}>
      <input type="hidden" name="appointmentId" value={id} />
      <input type="hidden" name="back" value={`/app/consultas/${id}`} />
      <Button type="submit" size="sm" variant={variant}>{label}</Button>
    </form>
  );

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Operação · Consulta"
        title={appointment.patient_name}
        description={`${formatDateTime(appointment.scheduled_start)} · ${appointment.professional_name}`}
        actions={
          <ButtonLink href="/app/consultas" variant="outline" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            Lista
          </ButtonLink>
        }
      />

      {sp.erro ? (
        <Alert variant="danger" className="mb-4">
          {decodeURIComponent(sp.erro)}
        </Alert>
      ) : null}
      {sp.msg ? (
        <Alert variant="success" className="mb-4">
          {decodeURIComponent(sp.msg)}
        </Alert>
      ) : null}

      {chamador.enabled ? (
        <Card className="mb-5">
          <CardHeader
            title="Chamador"
            description={chamador.ticket
              ? `Senha ${chamador.ticket.ticket} · situação: ${chamador.ticket.status}`
              : 'Ainda não há senha para esta consulta.'}
          />
          <CardBody>
            <div className="flex flex-wrap gap-2">
              {['agendada', 'confirmada', 'aguardando'].includes(appointment.status)
                ? callAction(callPatientAction, chamador.ticket ? 'Chamar novamente' : 'Chamar paciente', 'primary')
                : null}
              {chamador.ticket?.status === 'called' ? callAction(recallPatientAction, 'Repetir chamada') : null}
              {chamador.ticket?.status === 'called' ? callAction(confirmPresenceAction, 'Confirmar presença') : null}
              {['waiting', 'called', 'present'].includes(appointment.status)
                ? callAction(startServiceAction, 'Iniciar atendimento', 'primary')
                : null}
              {['agendada', 'confirmada', 'aguardando'].includes(appointment.status)
                ? callAction(noShowAction, 'Registrar não comparecimento', 'danger')
                : null}
            </div>
            <p className="mt-3 text-[13px] text-ink-500">
              Chamadas e rechamadas são registradas no histórico e atualizam os painéis em tempo real.
            </p>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Dados do atendimento" />
          <CardBody>
            <dl className="grid gap-3 text-[15px] sm:grid-cols-2">
              <div>
                <dt className="text-ink-400">Paciente</dt>
                <dd className="font-semibold text-ink-700">
                  {appointment.patient_name}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Profissional</dt>
                <dd className="font-semibold text-ink-700">
                  {appointment.professional_name}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Unidade</dt>
                <dd className="font-semibold text-ink-700">
                  {appointment.unit_name}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Tipo</dt>
                <dd className="font-semibold text-ink-700 capitalize">
                  {appointment.type}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Início</dt>
                <dd className="font-semibold text-ink-700">
                  {formatDateTime(appointment.scheduled_start)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Fim</dt>
                <dd className="font-semibold text-ink-700">
                  {formatDateTime(appointment.scheduled_end)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Status</dt>
                <dd>
                  <StatusBadge status={appointment.status} className="text-[15px]" />
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Forma de pagamento</dt>
                <dd className="font-semibold text-ink-700">
                  {appointment.payment_method}
                </dd>
              </div>
              <div>
                <dt className="text-ink-400">Valor</dt>
                <dd className="font-semibold text-navy-900">
                  {formatCurrency(appointment.amount)}
                </dd>
              </div>
              {appointment.checked_in_at ? (
                <div>
                  <dt className="text-ink-400">Check-in</dt>
                  <dd className="font-semibold text-ink-700">
                    {formatDateTime(appointment.checked_in_at)}
                  </dd>
                </div>
              ) : null}
              {appointment.started_at ? (
                <div>
                  <dt className="text-ink-400">Início do atendimento</dt>
                  <dd className="font-semibold text-ink-700">
                    {formatDateTime(appointment.started_at)}
                  </dd>
                </div>
              ) : null}
              {appointment.finished_at ? (
                <div>
                  <dt className="text-ink-400">Conclusão</dt>
                  <dd className="font-semibold text-ink-700">
                    {formatDateTime(appointment.finished_at)}
                  </dd>
                </div>
              ) : null}
              {appointment.cancellation_reason ? (
                <div className="sm:col-span-2">
                  <dt className="text-ink-400">Motivo do cancelamento</dt>
                  <dd className="font-semibold text-red-600">
                    {appointment.cancellation_reason}
                  </dd>
                </div>
              ) : null}
              {appointment.notes ? (
                <div className="sm:col-span-2">
                  <dt className="text-ink-400">Observações</dt>
                  <dd className="text-ink-700">{appointment.notes}</dd>
                </div>
              ) : null}
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Histórico de status" description="Trilha de mudanças." />
          <CardBody className="space-y-3">
            {history.length === 0 ? (
              <p className="text-[15px] text-ink-500">Sem histórico registrado.</p>
            ) : (
              <ol className="space-y-3">
                {history.map((entry) => (
                  <li key={entry.id} className="flex gap-3">
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-mint-400" />
                    <div className="min-w-0">
                      <p className="text-[15px] font-bold text-ink-700">
                        {entry.from_status ? `${entry.from_status} → ` : ''}
                        {entry.to_status}
                      </p>
                      <p className="text-[15px] text-ink-400">
                        {formatDateTime(entry.created_at)}
                      </p>
                      {entry.notes ? (
                        <p className="text-[15px] text-ink-500">
                          {entry.notes}
                        </p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
