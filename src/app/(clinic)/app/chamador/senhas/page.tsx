import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { SenhasHeader } from '@/components/clinic/new-setting-form';
import { SettingsManager } from '@/components/clinic/settings-manager';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listSettings, listSpecialties, listRooms } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Configuração de senhas · Chamador · ClinicOS' };

export default async function SenhasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('clinic_chamador:manage')) return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [settings, specialties, rooms] = await Promise.all([
    listSettings(ctx), listSpecialties(ctx), listRooms(ctx),
  ]);

  return (
    <div className="animate-fade space-y-5">
      <SenhasHeader
        rooms={rooms.map((r) => ({ id: r.id, name: r.name, type: r.type }))}
        specialties={specialties}
      />

      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <SettingsManager
        settings={settings}
        rooms={rooms.map((r) => ({ id: r.id, name: r.name, type: r.type }))}
        specialties={specialties}
      />
    </div>
  );
}
