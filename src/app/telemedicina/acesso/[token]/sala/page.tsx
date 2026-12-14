import { resolveTelemedicineInvite } from '@/lib/telemedicina/service';
import PublicTelemedicineRoomClient from '@/components/telemedicina/public-telemedicine-room-client';

export const metadata = { title: 'Sala de teleconsulta' };

export default async function PublicTelemedicinaSalaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await resolveTelemedicineInvite(token);
  if (!invite || invite.invalid) {
    return (
      <main className="min-h-screen bg-surface-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-line bg-white p-6 text-center">
          <h1 className="text-xl font-bold text-navy-900">Link indisponível</h1>
          <p className="mt-2 text-sm text-ink-600">Este link de teleconsulta é inválido, expirou ou foi revogado.</p>
        </div>
      </main>
    );
  }
  return (
    <main className="min-h-screen bg-surface-50 p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="rounded-2xl border border-line bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mint">ClinicOS Telemedicina</p>
          <h1 className="mt-1 text-xl font-bold text-navy-900">Atendimento de {invite.patient_name}</h1>
          <p className="text-xs text-ink-500">Profissional: {invite.professional_name}</p>
        </div>
        <PublicTelemedicineRoomClient token={token} />
      </div>
    </main>
  );
}
