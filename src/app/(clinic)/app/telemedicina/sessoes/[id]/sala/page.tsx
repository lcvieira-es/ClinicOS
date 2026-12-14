import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getTelemedicineSession } from '@/lib/telemedicina/service';
import { PageHeader } from '@/components/ui/page-header';
import { Alert } from '@/components/ui/alert';
import TelemedicineRoomClient from '@/components/telemedicina/telemedicine-room-client';
import UniversalAccessPanel from '@/components/telemedicina/universal-access-panel';
import LibrasAvatarPanel from '@/components/telemedicina/libras-avatar-panel';
import LibrasRecognitionPanel from '@/components/telemedicina/libras-recognition-panel';

export const metadata = { title: 'Sala de telemedicina' };

export default async function TelemedicinaSalaPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireModule('telemedicina');
  if (!access.allowed || !access.permissions.has('telemedicina:join')) {
    return <AccessRestricted homeHref="/app/telemedicina" homeLabel="Voltar à telemedicina" />;
  }
  const { id } = await params;
  const session = await getTelemedicineSession(access.user.id, access.user.activeClinicId, id);
  if (!session) notFound();

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Telemedicina"
        title={`Sala: ${session.patient_name}`}
        description="Atendimento remoto por vídeo. Verifique câmera, microfone e consentimento antes de iniciar."
        actions={<Link href={`/app/telemedicina/sessoes/${session.id}`} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line px-3 text-xs font-semibold text-ink-700 hover:bg-surface-50"><ArrowLeft className="h-4 w-4" />Voltar à sessão</Link>}
      />
      <Alert variant="info">
        <div className="flex items-start gap-2"><ShieldAlert className="mt-0.5 h-4 w-4" /><span>Ambiente de teleatendimento. Não grave sem autorização. A tradução/Libras (Universal Access) será adicionada nas fases seguintes.</span></div>
      </Alert>
      <div className="grid gap-4 xl:grid-cols-[2fr_1fr]"><TelemedicineRoomClient sessionId={session.id} /><div className="space-y-4"><UniversalAccessPanel sessionId={session.id} /><LibrasAvatarPanel /><LibrasRecognitionPanel sessionId={session.id} /></div></div>
    </div>
  );
}
