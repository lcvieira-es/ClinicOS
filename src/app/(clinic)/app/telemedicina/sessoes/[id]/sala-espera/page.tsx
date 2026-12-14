import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getTelemedicineSession, registerWaitingRoomEntry } from '@/lib/telemedicina/service';
import { PageHeader } from '@/components/ui/page-header';
import { Alert } from '@/components/ui/alert';
import WaitingRoomClient from '@/components/telemedicina/waiting-room-client';

export const metadata = { title: 'Sala de espera - Telemedicina' };

export default async function TelemedicinaSalaEsperaPage({ params }: { params: Promise<{ id: string }> }) {
  const access = await requireModule('telemedicina');
  if (!access.allowed || !access.permissions.has('telemedicina:join')) return <AccessRestricted homeHref="/app/telemedicina" homeLabel="Voltar à telemedicina" />;
  const { id } = await params;
  const session = await getTelemedicineSession(access.user.id, access.user.activeClinicId, id);
  if (!session) notFound();
  await registerWaitingRoomEntry(access.user.id, access.user.activeClinicId, session.id).catch(() => {});

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Telemedicina"
        title={`Sala de espera: ${session.patient_name}`}
        description="Teste câmera/microfone e confirme os dados antes de entrar no atendimento."
        actions={<Link href={`/app/telemedicina/sessoes/${session.id}`} className="inline-flex h-9 items-center gap-2 rounded-xl border border-line px-3 text-xs font-semibold text-ink-700 hover:bg-surface-50"><ArrowLeft className="h-4 w-4" />Voltar à sessão</Link>}
      />
      <Alert variant="info">Este teste é local no navegador. O vídeo só é compartilhado após entrar na sala de atendimento.</Alert>
      <WaitingRoomClient sessionId={session.id} />
    </div>
  );
}
