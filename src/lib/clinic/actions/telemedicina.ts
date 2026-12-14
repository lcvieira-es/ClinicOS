'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction, requireModulePermission } from '@/lib/clinic/module-guard';
import type { ClinicFormState } from '@/lib/clinic/form-state';
import { errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import {
  createTelemedicineSession,
  createTelemedicineInvite,
  recordTelemedicineConsent,
  updateTelemedicineSessionStatus,
  upsertTelemedicineSettings,
} from '@/lib/telemedicina/service';

export async function createTelemedicineSessionAction(formData: FormData) {
  const appointmentId = String(formData.get('appointmentId') ?? '');
  const access = await guardAction('telemedicina', 'telemedicina:create', '/app/telemedicina');
  if (!isUuid(appointmentId)) redirect('/app/telemedicina?erro=' + encodeURIComponent('Consulta invalida.'));
  try {
    const { id } = await createTelemedicineSession(access.user.id, access.user.activeClinicId, appointmentId);
    revalidatePath('/app/telemedicina');
    revalidatePath('/app/consultas');
    redirect(`/app/telemedicina/sessoes/${id}?msg=${encodeURIComponent('Sessao de telemedicina criada.')}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect('/app/telemedicina?erro=' + encodeURIComponent(errorMessage(error)));
  }
}

export async function updateTelemedicineStatusAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '');
  const status = String(formData.get('status') ?? '');
  const reason = String(formData.get('reason') ?? '').trim() || null;
  const permission = status === 'cancelada' ? 'telemedicina:cancel' : 'telemedicina:start';
  const access = await guardAction('telemedicina', permission, '/app/telemedicina');
  if (!isUuid(sessionId)) redirect('/app/telemedicina?erro=' + encodeURIComponent('Sessao invalida.'));
  try {
    await updateTelemedicineSessionStatus(access.user.id, access.user.activeClinicId, sessionId, status, reason);
    revalidatePath('/app/telemedicina');
    revalidatePath(`/app/telemedicina/sessoes/${sessionId}`);
    redirect(`/app/telemedicina/sessoes/${sessionId}?msg=${encodeURIComponent('Status atualizado.')}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(`/app/telemedicina/sessoes/${sessionId}?erro=${encodeURIComponent(errorMessage(error))}`);
  }
}

export async function recordTelemedicineConsentAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '');
  const granted = String(formData.get('granted') ?? '') === 'true';
  const access = await guardAction('telemedicina', 'telemedicina:edit', '/app/telemedicina');
  if (!isUuid(sessionId)) redirect('/app/telemedicina?erro=' + encodeURIComponent('Sessao invalida.'));
  try {
    await recordTelemedicineConsent(access.user.id, access.user.activeClinicId, sessionId, { granted, consentType: 'teleconsulta' });
    revalidatePath(`/app/telemedicina/sessoes/${sessionId}`);
    redirect(`/app/telemedicina/sessoes/${sessionId}?msg=${encodeURIComponent(granted ? 'Consentimento registrado.' : 'Recusa registrada.')}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(`/app/telemedicina/sessoes/${sessionId}?erro=${encodeURIComponent(errorMessage(error))}`);
  }
}

export async function saveTelemedicineSettingsAction(
  _prev: ClinicFormState,
  formData: FormData,
): Promise<ClinicFormState> {
  try {
    const access = await requireModulePermission('telemedicina', 'telemedicina:settings');
    const enabled = formData.get('enabled') === 'on';
    const waitingRoomEnabled = formData.get('waitingRoomEnabled') === 'on';
    const consentRequired = formData.get('consentRequired') === 'on';
    const recordingEnabled = formData.get('recordingEnabled') === 'on';
    const maxParticipants = Math.min(50, Math.max(2, Number(formData.get('maxParticipants') ?? 10) || 10));
    const defaultRoomDurationMin = Math.min(480, Math.max(5, Number(formData.get('defaultRoomDurationMin') ?? 60) || 60));
    await upsertTelemedicineSettings(access.user.id, access.user.activeClinicId, {
      enabled, waitingRoomEnabled, consentRequired, recordingEnabled, maxParticipants, defaultRoomDurationMin,
    });
    revalidatePath('/app/telemedicina');
    revalidatePath('/app/telemedicina/configuracoes');
    return { success: 'Configuracoes de telemedicina salvas.' };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
}


export async function createTelemedicineInviteAction(formData: FormData) {
  const sessionId = String(formData.get('sessionId') ?? '');
  const access = await guardAction('telemedicina', 'telemedicina:edit', '/app/telemedicina');
  if (!isUuid(sessionId)) redirect('/app/telemedicina?erro=' + encodeURIComponent('Sessao invalida.'));
  try {
    const { token, expiresAt } = await createTelemedicineInvite(access.user.id, access.user.activeClinicId, sessionId, 'patient');
    revalidatePath(`/app/telemedicina/sessoes/${sessionId}`);
    redirect(`/app/telemedicina/sessoes/${sessionId}?invite=${encodeURIComponent(token)}&exp=${encodeURIComponent(expiresAt)}&msg=${encodeURIComponent('Link de acesso gerado (mostrado uma vez).')}`);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    redirect(`/app/telemedicina/sessoes/${sessionId}?erro=${encodeURIComponent(errorMessage(error))}`);
  }
}
