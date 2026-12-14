'use server';

import { revalidatePath } from 'next/cache';
import { requireModulePermission } from '@/lib/clinic/module-guard';
import type { ClinicFormState } from '@/lib/clinic/form-state';
import { errorMessage, isRedirectError } from '@/lib/clinic/validation';
import { sendOfficialTemplateMessage, sendOfficialTextMessage } from '@/lib/whatsapp/message-service';
import { normalizePhoneE164 } from '@/lib/whatsapp/phone-utils';

const UUID_OPT = (value: string) =>
  value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;

export async function sendWhatsappAction(
  _previous: ClinicFormState & { waLink?: string },
  formData: FormData,
): Promise<ClinicFormState & { waLink?: string }> {
  let userId: string;
  let clinicId: string;
  try {
    const access = await requireModulePermission('whatsapp', 'whatsapp:send');
    userId = access.user.id;
    clinicId = access.user.activeClinicId;
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }

  const patientId = UUID_OPT(String(formData.get('patientId') ?? '').trim());
  const phoneRaw = String(formData.get('phone') ?? '').trim();
  const content = String(formData.get('content') ?? '').trim();
  const template = String(formData.get('template') ?? '').trim();

  if (!content && !template) {
    return { error: 'Informe o conteudo da mensagem ou um template.' };
  }

  const phone = normalizePhoneE164(phoneRaw);
  if (!phone) {
    return { error: 'Informe um telefone valido com DDD (ex.: 11999990000).' };
  }

  try {
    // Janela 24h: mensagem livre so e permitida quando ha conversa recente.
    // Para iniciar conversa fora da janela, usar template aprovado.
    const result = template
      ? await sendOfficialTemplateMessage({
          clinicId,
          to: phone,
          templateName: template,
          languageCode: 'pt_BR',
          bodyPreview: content || `Template: ${template}`,
          patientId,
          userId,
          source: 'manual_whatsapp_action',
        })
      : await sendOfficialTextMessage({
          clinicId,
          to: phone,
          body: content,
          patientId,
          userId,
          source: 'manual_whatsapp_action',
          allowOutsideWindow: false,
        });

    revalidatePath('/app/whatsapp');

    if (!result.ok) {
      return { error: result.error ?? 'Falha ao enviar mensagem pelo WhatsApp.' };
    }

    return {
      success: result.providerMessageId
        ? `Mensagem enviada pela API oficial (id: ${result.providerMessageId}).`
        : 'Mensagem enviada pela API oficial.',
    };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    return { error: errorMessage(error) };
  }
}
