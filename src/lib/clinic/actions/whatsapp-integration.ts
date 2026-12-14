'use server';

import { revalidatePath } from 'next/cache';
import { requireModulePermission } from '@/lib/clinic/module-guard';
import type { ClinicFormState } from '@/lib/clinic/form-state';
import { errorMessage, isRedirectError } from '@/lib/clinic/validation';
import {
  deactivateIntegration,
  getIntegrationByIdForClinic,
  listIntegrationsForClinic,
  upsertIntegrationForClinic,
} from '@/lib/whatsapp/integration-service';
import { decryptSecret } from '@/lib/whatsapp/crypto';
import { getPhoneNumberInfo } from '@/lib/whatsapp/meta-client';
import { trustedQuery } from '@/lib/db';

type ActionState = ClinicFormState & { details?: string };

function requireAdminRole(role: string) {
  if (role !== 'clinic_admin') {
    throw new Error('Apenas administradores da clinica podem gerenciar a integracao WhatsApp.');
  }
}

async function getIntegrationAccess() {
  const access = await requireModulePermission('whatsapp', 'whatsapp:view');
  requireAdminRole(access.role);
  return access;
}

export async function saveWhatsappIntegrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let userId: string; let clinicId: string;
  try {
    const access = await getIntegrationAccess();
    userId = access.user.id; clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }

  const phoneNumberId = String(formData.get('phoneNumberId') ?? '').trim();
  const wabaId = String(formData.get('wabaId') ?? '').trim() || null;
  const businessId = String(formData.get('businessId') ?? '').trim() || null;
  const displayPhoneNumber = String(formData.get('displayPhoneNumber') ?? '').trim() || null;
  const verifiedName = String(formData.get('verifiedName') ?? '').trim() || null;
  const accessToken = String(formData.get('accessToken') ?? '').trim() || null;

  if (!phoneNumberId) return { error: 'Informe o Phone Number ID.' };

  try {
    await upsertIntegrationForClinic(userId, {
      clinicId,
      phoneNumberId,
      wabaId,
      businessId,
      displayPhoneNumber,
      verifiedName,
      accessToken,
      connectionStatus: 'pending',
      isActive: false, // ativacao somente por acao explicita
    });
    revalidatePath('/app/whatsapp/integracao');
    revalidatePath('/app/whatsapp');
    return { success: accessToken ? 'Integracao salva e credencial atualizada (inativa ate teste/ativacao).' : 'Integracao salva (inativa ate teste/ativacao).' };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
}

export async function testWhatsappIntegrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let userId: string; let clinicId: string;
  try {
    const access = await getIntegrationAccess();
    userId = access.user.id; clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }

  const integrationId = String(formData.get('integrationId') ?? '').trim();
  if (!integrationId) return { error: 'Integracao nao informada.' };

  try {
    const integration = await getIntegrationByIdForClinic(userId, clinicId, integrationId);
    if (!integration) return { error: 'Integracao nao encontrada.' };

    // Buscar token criptografado (server-side) pela mesma clinica.
    const rows = await trustedQuery<{ access_token_encrypted: string; phone_number_id: string }>(
      `select access_token_encrypted, phone_number_id
         from whatsapp_integrations
        where id = $1::uuid and clinic_id = $2::uuid
        limit 1`,
      [integrationId, clinicId],
    );
    const row = rows[0];
    if (!row?.access_token_encrypted) return { error: 'Credencial nao encontrada para esta integracao.' };

    let token: string;
    try { token = decryptSecret(row.access_token_encrypted); }
    catch { return { error: 'Nao foi possivel descriptografar a credencial. Verifique a chave de criptografia.' }; }

    const result = await getPhoneNumberInfo({ accessToken: token, phoneNumberId: row.phone_number_id });
    if (!result.ok) {
      await trustedQuery(
        `update whatsapp_integrations set connection_status='error', updated_at=now() where id=$1::uuid and clinic_id=$2::uuid`,
        [integrationId, clinicId],
      ).catch(() => {});
      revalidatePath('/app/whatsapp/integracao');
      return { error: `Falha no teste de conexao: ${result.error ?? 'erro desconhecido'}` };
    }

    // Nao ativa automaticamente; apenas atualiza status tecnico.
    await trustedQuery(
      `update whatsapp_integrations
          set connection_status='connected', updated_at=now(),
              display_phone_number = coalesce($3, display_phone_number),
              verified_name = coalesce($4, verified_name)
        where id=$1::uuid and clinic_id=$2::uuid`,
      [integrationId, clinicId, result.data?.display_phone_number ?? null, result.data?.verified_name ?? null],
    ).catch(() => {});

    revalidatePath('/app/whatsapp/integracao');
    const details = [
      result.data?.id ? `ID: ${result.data.id}` : null,
      result.data?.display_phone_number ? `Numero: ${result.data.display_phone_number}` : null,
      result.data?.verified_name ? `Nome: ${result.data.verified_name}` : null,
      result.data?.code_verification_status ? `Verificacao: ${result.data.code_verification_status}` : null,
    ].filter(Boolean).join(' | ');
    return { success: 'Conexao validada com a Meta (sem envio de mensagem).', details: details || undefined };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
}

export async function activateWhatsappIntegrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let userId: string; let clinicId: string;
  try {
    const access = await getIntegrationAccess();
    userId = access.user.id; clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
  const integrationId = String(formData.get('integrationId') ?? '').trim();
  if (!integrationId) return { error: 'Integracao nao informada.' };
  try {
    // So ativa se pertence a clinica e esta em estado conectado.
    const rows = await trustedQuery<{ connection_status: string }>(
      `select connection_status from whatsapp_integrations where id=$1::uuid and clinic_id=$2::uuid limit 1`,
      [integrationId, clinicId],
    );
    const row = rows[0];
    if (!row) return { error: 'Integracao nao encontrada.' };
    if (row.connection_status !== 'connected') {
      return { error: 'Teste a conexao com sucesso antes de ativar a integracao.' };
    }
    await trustedQuery(
      `update whatsapp_integrations
          set is_active=false, updated_at=now()
        where clinic_id=$1::uuid and id <> $2::uuid`,
      [clinicId, integrationId],
    );
    await trustedQuery(
      `update whatsapp_integrations
          set is_active=true, connection_status='connected', updated_at=now(), updated_by=$3::uuid
        where id=$1::uuid and clinic_id=$2::uuid`,
      [integrationId, clinicId, userId],
    );
    revalidatePath('/app/whatsapp/integracao');
    revalidatePath('/app/whatsapp');
    return { success: 'Integracao ativada para esta clinica.' };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
}

export async function deactivateWhatsappIntegrationAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  let userId: string; let clinicId: string;
  try {
    const access = await getIntegrationAccess();
    userId = access.user.id; clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
  const integrationId = String(formData.get('integrationId') ?? '').trim();
  if (!integrationId) return { error: 'Integracao nao informada.' };
  try {
    await deactivateIntegration(userId, clinicId, integrationId);
    revalidatePath('/app/whatsapp/integracao');
    revalidatePath('/app/whatsapp');
    return { success: 'Integracao desativada.' };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
}
