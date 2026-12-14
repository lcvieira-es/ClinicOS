import Link from 'next/link';
import { resolveTelemedicineInvite } from '@/lib/telemedicina/service';
import { formatDateTime } from '@/lib/format';

export const metadata = { title: 'Acesso à teleconsulta' };

export default async function PublicTelemedicinaAcessoPage({ params }: { params: Promise<{ token: string }> }) {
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
    <main className="min-h-screen bg-surface-50 flex items-center justify-center p-6">
      <div className="max-w-lg w-full rounded-2xl border border-line bg-white p-6">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mint">ClinicOS Telemedicina</p>
        <h1 className="mt-2 text-2xl font-bold text-navy-900">Sua teleconsulta</h1>
        <div className="mt-4 space-y-2 text-sm text-ink-700">
          <p><span className="text-ink-400">Paciente:</span> {invite.patient_name}</p>
          <p><span className="text-ink-400">Profissional:</span> {invite.professional_name}</p>
          <p><span className="text-ink-400">Horário:</span> {formatDateTime(invite.scheduled_start)}</p>
        </div>
        <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          Antes de entrar, verifique câmera/microfone e esteja em local reservado. Ao entrar, você concorda com o atendimento remoto.
        </div>
        <Link href={`/telemedicina/acesso/${encodeURIComponent(token)}/sala`} className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800">
          Entrar na sala de espera
        </Link>
      </div>
    </main>
  );
}
