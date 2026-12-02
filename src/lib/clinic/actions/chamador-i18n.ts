'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { requireModule } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isUuid } from '@/lib/clinic/validation';

type Addon = 'clinic_chamador_i18n' | 'clinic_chamador_whatsapp';

async function requireAddon(back: string, addon: Addon) {
  const access = await requireModule('chamador');
  const message = !access.allowed
    ? 'Módulo indisponível para a clínica.'
    : !access.permissions.has('clinic_chamador:manage')
      ? 'Seu perfil não pode configurar o chamador.'
      : !access.modules.has(addon)
        ? 'Recurso não disponível para a assinatura atual.'
        : '';
  if (message) redirect(`${back}?erro=${encodeURIComponent(message)}`);
  return { userId: access.user.id, clinicId: access.user.activeClinicId };
}

function fail(message: string, back: string): never {
  redirect(`${back}?erro=${encodeURIComponent(message)}`);
}
function ok(message: string, back: string): never {
  revalidatePath('/app/chamador');
  revalidatePath(back);
  redirect(`${back}?msg=${encodeURIComponent(message)}`);
}

function e164(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) return null;
  return `+${digits}`;
}

const languageSchema = z.object({
  code: z.string().trim().regex(/^[a-zA-Z]{2,3}(-[a-zA-Z]{2,4})?$/, 'Código BCP-47 inválido.'),
  name: z.string().trim().min(2, 'Nome do idioma obrigatório.').max(120),
  englishName: z.string().trim().max(120).optional(),
  active: z.string().optional(),
});

export async function saveLanguageAction(formData: FormData) {
  const back = '/app/chamador/idiomas';
  const ctx = await requireAddon(back, 'clinic_chamador_i18n');
  const parsed = languageSchema.safeParse({
    code: formData.get('code'),
    name: formData.get('name'),
    englishName: formData.get('englishName'),
    active: formData.get('active'),
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? 'Dados inválidos.', back);
  const d = parsed.data;
  try {
    await withTenant(ctx, (tx) =>
      tx.query(
        `insert into queue_languages (code, name, english_name, active, built_in)
         values ($1,$2,$3,$4,false)
         on conflict (code) do update set name=excluded.name,
           english_name=excluded.english_name,
           active=excluded.active, updated_at=now()`,
        [d.code.toLowerCase(), d.name, d.englishName || null, d.active === 'on'],
      ),
    );
    ok('Idioma salvo.', back);
  } catch (error) { fail(errorMessage(error), back); }
}

export async function saveTranslationAction(formData: FormData) {
  const back = '/app/chamador/traducoes';
  const ctx = await requireAddon(back, 'clinic_chamador_i18n');
  const languageCode = String(formData.get('languageCode') ?? '').trim();
  const key = String(formData.get('key') ?? '').trim();
  const value = String(formData.get('value') ?? '').trim();
  if (!languageCode || !key || !value) fail('Preencha idioma, chave e texto.', back);
  try {
    await withTenant(ctx, (tx) =>
      tx.query(
        `insert into queue_translations (clinic_id, language_code, key, value)
         values ($1,$2,$3,$4)
         on conflict (coalesce(clinic_id, '00000000-0000-0000-0000-000000000000'::uuid), language_code, key)
         do update set value=excluded.value, updated_at=now()`,
        [ctx.clinicId, languageCode, key, value],
      ),
    );
    ok('Tradução salva.', back);
  } catch (error) { fail(errorMessage(error), back); }
}

export async function deleteTranslationAction(formData: FormData) {
  const back = '/app/chamador/traducoes';
  const ctx = await requireAddon(back, 'clinic_chamador_i18n');
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail('Tradução inválida.', back);
  try {
    await withTenant(ctx, (tx) =>
      tx.query(
        `delete from queue_translations where id=$1::uuid and clinic_id=$2`,
        [id, ctx.clinicId],
      ),
    );
    ok('Tradução excluída.', back);
  } catch (error) { fail(errorMessage(error), back); }
}

export async function saveNotificationSettingsAction(formData: FormData) {
  const back = '/app/chamador/notificacoes';
  const ctx = await requireAddon(back, 'clinic_chamador_whatsapp');
  const unitId = String(formData.get('unitId') ?? '').trim();
  const enabled = formData.get('enabled') === 'on';
  const payload = {
    enabled,
    languageCode: String(formData.get('languageCode') ?? '').trim() || null,
    sendOnFirstCall: formData.get('sendOnFirstCall') === 'on',
    sendOnRecall: formData.get('sendOnRecall') === 'on',
    phoneNumberId: String(formData.get('phoneNumberId') ?? '').trim() || null,
    businessAccountId: String(formData.get('businessAccountId') ?? '').trim() || null,
    apiVersion: String(formData.get('apiVersion') ?? 'v21.0').trim() || 'v21.0',
    accessTokenRef: String(formData.get('accessTokenRef') ?? '').trim() || null,
    webhookVerifyTokenRef: String(formData.get('webhookVerifyTokenRef') ?? '').trim() || null,
    appSecretRef: String(formData.get('appSecretRef') ?? '').trim() || null,
  };
  try {
    await withTenant(ctx, async (tx) => {
      await tx.query(
        `insert into queue_notification_settings
           (clinic_id, unit_id, enabled, language_code, send_on_first_call, send_on_recall,
            phone_number_id, business_account_id, api_version,
            access_token_ref, webhook_verify_token_ref, app_secret_ref)
         values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
         on conflict (clinic_id, coalesce(unit_id, '00000000-0000-0000-0000-000000000000'::uuid))
         do update set enabled=excluded.enabled, language_code=excluded.language_code,
           send_on_first_call=excluded.send_on_first_call, send_on_recall=excluded.send_on_recall,
           phone_number_id=excluded.phone_number_id, business_account_id=excluded.business_account_id,
           api_version=excluded.api_version, access_token_ref=excluded.access_token_ref,
           webhook_verify_token_ref=excluded.webhook_verify_token_ref,
           app_secret_ref=excluded.app_secret_ref, updated_at=now()`,
        [ctx.clinicId, unitId || null, payload.enabled, payload.languageCode,
          payload.sendOnFirstCall, payload.sendOnRecall, payload.phoneNumberId,
          payload.businessAccountId, payload.apiVersion, payload.accessTokenRef,
          payload.webhookVerifyTokenRef, payload.appSecretRef],
      );
    });
    ok('Configuração de notificações salva.', back);
  } catch (error) { fail(errorMessage(error), back); }
}

const templateSchema = z.object({
  languageCode: z.string().min(2),
  key: z.string().trim().min(2).max(60),
  templateName: z.string().trim().min(2).max(120),
  body: z.string().trim().min(5).max(4000),
  approved: z.string().optional(),
});

export async function saveWhatsappTemplateAction(formData: FormData) {
  const back = '/app/chamador/notificacoes';
  const ctx = await requireAddon(back, 'clinic_chamador_whatsapp');
  const parsed = templateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? 'Dados inválidos.', back);
  const d = parsed.data;
  try {
    await withTenant(ctx, async (tx) => {
      await tx.query(
        `insert into queue_whatsapp_templates
           (clinic_id, language_code, key, template_name, body, approved)
         values ($1,$2,$3,$4,$5,$6)
         on conflict (clinic_id, language_code, key)
         do update set template_name=excluded.template_name, body=excluded.body,
           approved=excluded.approved, updated_at=now()`,
        [ctx.clinicId, d.languageCode, d.key, d.templateName, d.body, d.approved === 'on'],
      );
    });
    ok('Template salvo.', back);
  } catch (error) { fail(errorMessage(error), back); }
}

export async function deleteWhatsappTemplateAction(formData: FormData) {
  const back = '/app/chamador/notificacoes';
  const ctx = await requireAddon(back, 'clinic_chamador_whatsapp');
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail('Template inválido.', back);
  try {
    await withTenant(ctx, (tx) =>
      tx.query(`delete from queue_whatsapp_templates where id=$1::uuid and clinic_id=$2`, [id, ctx.clinicId]),
    );
    ok('Template excluído.', back);
  } catch (error) { fail(errorMessage(error), back); }
}

/** Preferências de comunicação do paciente (idioma, voz, visual e WhatsApp). */
export async function savePatientCommunicationAction(formData: FormData) {
  const back = String(formData.get('back') ?? '/app/chamador/especialidades');
  const ctx = await requireAddon(back, 'clinic_chamador_i18n');
  const patientId = String(formData.get('patientId') ?? '').trim();
  if (!isUuid(patientId)) fail('Paciente inválido.', back);
  const languageCode = String(formData.get('languageCode') ?? '').trim() || null;
  const pronunciation = String(formData.get('pronunciation') ?? '').trim() || null;
  const phone = e164(String(formData.get('phone') ?? ''));
  const consent = formData.get('consent') === 'on';
  try {
    await withTenant(ctx, async (tx) => {
      await tx.query(
        `insert into queue_patient_preferences
           (clinic_id, patient_id, language_code, announce_voice, display_visual,
            whatsapp_notify, pronunciation_override)
         values ($1,$2::uuid,$3,$4,$5,$6,$7)
         on conflict (clinic_id, patient_id) do update set
           language_code=excluded.language_code, announce_voice=excluded.announce_voice,
           display_visual=excluded.display_visual, whatsapp_notify=excluded.whatsapp_notify,
           pronunciation_override=excluded.pronunciation_override, updated_at=now()`,
        [ctx.clinicId, patientId, languageCode, formData.get('announceVoice') === 'on',
          formData.get('displayVisual') === 'on', formData.get('whatsappNotify') === 'on', pronunciation],
      );
      await tx.query(
        `update queue_notification_consents
            set granted=false, revoked_at=now()
          where clinic_id=$1 and patient_id=$2::uuid and channel='whatsapp' and granted and revoked_at is null`,
        [ctx.clinicId, patientId],
      );
      if (consent && phone) {
        await tx.query(
          `insert into queue_notification_consents
             (clinic_id, patient_id, channel, granted, phone_e164, source, granted_at)
           values ($1,$2::uuid,'whatsapp',true,$3,'formulario_chamador',now())`,
          [ctx.clinicId, patientId, phone],
        );
      }
    });
    ok('Preferências de comunicação salvas.', back);
  } catch (error) { fail(errorMessage(error), back); }
}
