import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listIntegrationsForClinic } from '@/lib/whatsapp/integration-service';
import { getWhatsappOperationalSummary } from '@/lib/whatsapp/monitoring';
import { listWhatsappMessages } from '@/lib/clinic/whatsapp';
import WhatsappIntegrationClient from './whatsapp-integration-client';

export const metadata = { title: 'Integracao WhatsApp' };

export default async function WhatsappIntegracaoPage() {
  const access = await requireModule('whatsapp');
  if (!access.allowed || access.role !== 'clinic_admin') {
    return <AccessRestricted homeHref="/app/whatsapp" homeLabel="Voltar ao WhatsApp" />;
  }

  const user = access.user;
  const [integrations, summary, messages] = await Promise.all([
    listIntegrationsForClinic(user.id, user.activeClinicId),
    getWhatsappOperationalSummary(user.activeClinicId).catch(() => null),
    listWhatsappMessages(user.id, user.activeClinicId),
  ]);

  return (
    <WhatsappIntegrationClient
      integrations={integrations}
      summary={summary}
      recentMessages={messages.slice(0, 10)}
    />
  );
}
