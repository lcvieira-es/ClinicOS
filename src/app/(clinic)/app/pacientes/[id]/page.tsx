import Link from 'next/link';
import {
  ArrowLeft,
  CalendarDays,
  ShieldCheck,
  Trash2,
  UserX,
  RotateCcw,
} from 'lucide-react';
import { notFound } from 'next/navigation';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import {
  getPatient,
  getPatientAppointments,
  getPatientConsents,
} from '@/lib/clinic/patients';
import { listUnits } from '@/lib/clinic/units';
import { listInsuranceOptions } from '@/lib/clinic/patients';
import {
  setPatientStatusAction,
  deletePatientAction,
  grantPatientConsentAction,
  revokePatientConsentAction,
} from '@/lib/clinic/actions/patients';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { Table, TableShell, Td, Th } from '@/components/ui/table';
import { Alert } from '@/components/ui/alert';
import { Avatar } from '@/components/ui/avatar';
import { PatientForm } from '@/components/clinic/patient-form';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';
import { withTenant } from '@/lib/db';
import { listLanguages } from '@/lib/chamador/i18n';
import { savePatientCommunicationAction } from '@/lib/clinic/actions/chamador-i18n';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/input';

export const metadata = { title: 'Paciente' };

export default async function PatientDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('pacientes');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const { id } = await params;
  const sp = await searchParams;
  const user = access.user;
  const canEdit = access.permissions.has('pacientes:edit');
  const canDelete = access.permissions.has('pacientes:delete');
  const canSeeSensitive = access.permissions.has('pacientes:view_sensitive');

  const canCommunicate = access.modules.has('clinic_chamador_i18n');
  const [patient, consents, appointments, units, insurances, languages, communication] = await Promise.all([
    getPatient(user.id, user.activeClinicId, id),
    getPatientConsents(user.id, user.activeClinicId, id),
    getPatientAppointments(user.id, user.activeClinicId, id),
    canEdit ? listUnits(user.id, user.activeClinicId) : Promise.resolve([]),
    canEdit
      ? listInsuranceOptions(user.id, user.activeClinicId)
      : Promise.resolve([]),
    canCommunicate ? listLanguages({ userId: user.id, clinicId: user.activeClinicId }, true) : Promise.resolve([]),
    canCommunicate
      ? withTenant({ userId: user.id, clinicId: user.activeClinicId }, (tx) =>
          tx.query<{
            language_code: string | null; announce_voice: boolean; display_visual: boolean;
            whatsapp_notify: boolean; pronunciation_override: string | null; phone_e164: string | null;
          }>(
            `select p.language_code, p.announce_voice, p.display_visual, p.whatsapp_notify,
                    p.pronunciation_override,
                    (select phone_e164 from queue_notification_consents c
                      where c.clinic_id = p.clinic_id and c.patient_id = p.patient_id
                        and c.granted and c.revoked_at is null
                      order by c.created_at desc limit 1) as phone_e164
               from queue_patient_preferences p
              where p.clinic_id = $1 and p.patient_id = $2::uuid`,
            [user.activeClinicId, id],
          ),
        )
      : Promise.resolve([]),
  ]);

  if (!patient) notFound();
  const comm = communication[0];

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Cadastros · Paciente"
        title={patient.full_name}
        description={
          patient.social_name ? `Nome social: ${patient.social_name}` : undefined
        }
        actions={
          <ButtonLink href="/app/pacientes" variant="outline" size="sm">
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

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader title="Dados cadastrais" description="Edição inline." />
          <CardBody>
            {canEdit ? (
              <PatientForm
                mode="edit"
                patient={patient}
                units={units.map((unit) => ({ id: unit.id, name: unit.name }))}
                insurances={insurances}
                canSeeSensitive={canSeeSensitive}
              />
            ) : (
              <p className="text-[15px] text-ink-500">
                Seu perfil permite apenas visualizar o cadastro. Peça ao
                administrador para alterar os dados.
              </p>
            )}
          </CardBody>
        </Card>

        <div className="space-y-5">
          {canCommunicate ? (
            <Card>
              <CardHeader
                title="Comunicação e idioma"
                description="Idioma preferencial, anúncio por voz e consentimento WhatsApp."
              />
              <CardBody>
                <form action={savePatientCommunicationAction} className="space-y-3">
                  <input type="hidden" name="patientId" value={patient.id} />
                  <input type="hidden" name="back" value={`/app/pacientes/${patient.id}`} />
                  <Field label="Idioma preferencial" htmlFor="languageCode">
                    <select
                      id="languageCode"
                      name="languageCode"
                      defaultValue={comm?.language_code ?? ''}
                      className="h-10 w-full rounded-xl border border-line bg-white px-3 text-[15px]"
                    >
                      <option value="">Usar padrão da unidade/clínica</option>
                      {languages.map((l) => (
                        <option key={l.code} value={l.code}>{l.name} ({l.code})</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Telefone com código internacional" htmlFor="phone">
                    <Input id="phone" name="phone" defaultValue={comm?.phone_e164 ?? patient.whatsapp ?? patient.phone ?? ''} placeholder="+55 11 99999-9999" />
                  </Field>
                  <Field label="Pronúncia personalizada da senha" htmlFor="pronunciation">
                    <Input id="pronunciation" name="pronunciation" defaultValue={comm?.pronunciation_override ?? ''} placeholder="Ex.: Cê, vinte e três" />
                  </Field>
                  <div className="space-y-2 text-[14px] font-semibold text-ink-600">
                    <label className="flex items-center gap-2"><input type="checkbox" name="announceVoice" defaultChecked={comm?.announce_voice ?? true} className="h-4 w-4 accent-navy-900" /> Anúncio por voz</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="displayVisual" defaultChecked={comm?.display_visual ?? true} className="h-4 w-4 accent-navy-900" /> Exibição visual do nome</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="whatsappNotify" defaultChecked={comm?.whatsapp_notify ?? false} className="h-4 w-4 accent-navy-900" /> Notificar no WhatsApp</label>
                    <label className="flex items-center gap-2"><input type="checkbox" name="consent" defaultChecked={Boolean(comm?.phone_e164)} className="h-4 w-4 accent-navy-900" /> Autorizo receber notificações de chamada</label>
                  </div>
                  {canEdit ? <Button type="submit">Salvar preferências</Button> : null}
                </form>
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader
              title="Situação do cadastro"
              description="Status e consentimento LGPD."
            />
            <CardBody className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={patient.status} className="text-[15px]" />
                {patient.lgpd_consent_at ? (
                  <Badge tone="success" dot className="text-[15px]">
                    LGPD consentido em {formatDate(patient.lgpd_consent_at)}
                  </Badge>
                ) : (
                  <Badge tone="warning" dot className="text-[15px]">
                    Consentimento pendente
                  </Badge>
                )}
              </div>

              <dl className="grid gap-2 text-[15px]">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-400">CPF</dt>
                  <dd className="font-mono font-semibold text-ink-700">
                    {patient.cpf ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-400">Nascimento</dt>
                  <dd className="font-semibold text-ink-700">
                    {formatDate(patient.birth_date)}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-400">Sexo</dt>
                  <dd className="font-semibold text-ink-700">
                    {patient.sex ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-400">Cidade/UF</dt>
                  <dd className="font-semibold text-ink-700">
                    {[patient.city, patient.state].filter(Boolean).join(' / ') ||
                      '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-400">Convênio</dt>
                  <dd className="font-semibold text-ink-700">
                    {patient.insurance_provider_name ?? 'Particular'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-400">Unidade preferencial</dt>
                  <dd className="font-semibold text-ink-700">
                    {patient.preferred_unit_id ? 'Definida' : '—'}
                  </dd>
                </div>
              </dl>

              {canEdit ? (
                <div className="space-y-2">
                  {patient.status === 'ativo' ? (
                    <form action={setPatientStatusAction}>
                      <input type="hidden" name="patientId" value={patient.id} />
                      <input type="hidden" name="status" value="inativo" />
                      <button
                        type="submit"
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-[15px] font-semibold text-ink-700 transition hover:bg-sky-25"
                      >
                        <UserX className="h-3.5 w-3.5" strokeWidth={2} />
                        Inativar cadastro
                      </button>
                    </form>
                  ) : (
                    <form action={setPatientStatusAction}>
                      <input type="hidden" name="patientId" value={patient.id} />
                      <input type="hidden" name="status" value="ativo" />
                      <button
                        type="submit"
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-[15px] font-semibold text-ink-700 transition hover:bg-sky-25"
                      >
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={2} />
                        Reativar cadastro
                      </button>
                    </form>
                  )}
                  {patient.status !== 'arquivado' ? (
                    <form action={setPatientStatusAction}>
                      <input type="hidden" name="patientId" value={patient.id} />
                      <input type="hidden" name="status" value="arquivado" />
                      <button
                        type="submit"
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-amber-200 bg-warning-soft/40 px-3 py-2 text-[15px] font-semibold text-amber-700 transition hover:bg-warning-soft"
                      >
                        Arquivar cadastro
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : null}

              {canEdit ? (
                <div className="flex gap-2">
                  {patient.lgpd_consent_at ? (
                    <form
                      action={revokePatientConsentAction}
                      className="flex-1"
                    >
                      <input type="hidden" name="patientId" value={patient.id} />
                      <button
                        type="submit"
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-[15px] font-semibold text-ink-700 transition hover:bg-sky-25"
                      >
                        Revogar LGPD
                      </button>
                    </form>
                  ) : (
                    <form
                      action={grantPatientConsentAction}
                      className="flex-1"
                    >
                      <input type="hidden" name="patientId" value={patient.id} />
                      <button
                        type="submit"
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-navy-900 px-3 py-2 text-[15px] font-semibold text-white transition hover:bg-navy-800"
                      >
                        Registrar LGPD
                      </button>
                    </form>
                  )}
                </div>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Consentimentos LGPD"
              description="Histórico de aceites e revogações."
            />
            <CardBody className="space-y-2">
              {consents.length === 0 ? (
                <p className="text-[15px] text-ink-500">
                  Nenhum registro de consentimento.
                </p>
              ) : (
                consents.map((consent) => (
                  <div
                    key={consent.id}
                    className="rounded-xl border border-line bg-sky-25 px-3 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[15px] font-bold text-ink-700">
                        {consent.granted
                          ? 'Consentimento concedido'
                          : 'Consentimento revogado'}
                      </p>
                      <Badge
                        tone={consent.granted ? 'success' : 'danger'}
                        dot
                        className="text-[15px]"
                      >
                        {consent.granted ? 'Concedido' : 'Revogado'}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[15px] text-ink-400">
                      {formatDateTime(consent.granted_at ?? consent.revoked_at)}
                    </p>
                    {consent.document_version ? (
                      <p className="text-[15px] text-ink-400">
                        Versão {consent.document_version}
                      </p>
                    ) : null}
                  </div>
                ))
              )}
            </CardBody>
          </Card>

          {canDelete ? (
            <Card>
              <CardHeader
                title="Zona de perigo"
                description="Exclusão definitiva, apenas sem consultas vinculadas."
              />
              <CardBody>
                <form action={deletePatientAction}>
                  <input type="hidden" name="patientId" value={patient.id} />
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-danger px-3 py-2 text-xs font-semibold text-white transition hover:bg-red-700"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                    Excluir paciente
                  </button>
                </form>
                <p className="mt-2 text-[10px] leading-relaxed text-ink-400">
                  A exclusão é bloqueada se houver consultas na agenda.
                </p>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>

      <Card className="mt-5">
        <CardHeader
          title="Histórico de consultas"
          description="Atendimentos vinculados a este paciente."
          action={<Badge tone="neutral">{appointments.length}</Badge>}
        />
        <CardBody className="p-0">
          {appointments.length === 0 ? (
            <EmptyState
              icon={CalendarDays}
              title="Nenhuma consulta registrada"
              description="As consultas aparecerão aqui conforme forem agendadas."
              className="py-8"
            />
          ) : (
            <TableShell className="rounded-none border-0 shadow-none">
              <Table>
                <thead>
                  <tr>
                    <Th>Data</Th>
                    <Th>Profissional</Th>
                    <Th className="hidden sm:table-cell">Unidade</Th>
                    <Th>Tipo</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Valor</Th>
                  </tr>
                </thead>
                <tbody>
                  {appointments.map((appointment) => (
                    <tr key={appointment.id}>
                      <Td>{formatDateTime(appointment.scheduled_start)}</Td>
                      <Td>{appointment.professional_name}</Td>
                      <Td className="hidden sm:table-cell">
                        {appointment.unit_name}
                      </Td>
                      <Td className="capitalize">{appointment.type}</Td>
                      <Td>
                        <StatusBadge status={appointment.status} />
                      </Td>
                      <Td className="text-right font-semibold text-navy-900">
                        {formatCurrency(appointment.amount)}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableShell>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
