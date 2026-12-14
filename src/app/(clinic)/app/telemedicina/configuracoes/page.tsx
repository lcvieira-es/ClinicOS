import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getTelemedicineSettings } from '@/lib/telemedicina/service';
import { PageHeader } from '@/components/ui/page-header';
import { Alert } from '@/components/ui/alert';
import TelemedicineSettingsClient from './telemedicine-settings-client';

export const metadata = { title: 'Configurações de telemedicina' };

export default async function TelemedicinaConfiguracoesPage() {
  const access = await requireModule('telemedicina');
  if (!access.allowed || !access.permissions.has('telemedicina:settings')) {
    return <AccessRestricted homeHref="/app/telemedicina" homeLabel="Voltar à telemedicina" />;
  }
  const settings = await getTelemedicineSettings(access.user.id, access.user.activeClinicId);
  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Telemedicina" title="Configurações" description="Parâmetros da telemedicina por clínica (fundação Fase 1)." />
      <TelemedicineSettingsClient initial={{
        enabled: settings?.enabled ?? false,
        waiting_room_enabled: settings?.waiting_room_enabled ?? true,
        consent_required: settings?.consent_required ?? true,
        recording_enabled: settings?.recording_enabled ?? false,
        max_participants: settings?.max_participants ?? 10,
        default_room_duration_min: settings?.default_room_duration_min ?? 60,
      }} />
      <Alert variant="info">A integração de vídeo (LiveKit/WebRTC), tradução, legendas e Libras será implementada nas fases seguintes. Esta fase entrega a base operacional, de segurança e de dados.</Alert>
    </div>
  );
}
