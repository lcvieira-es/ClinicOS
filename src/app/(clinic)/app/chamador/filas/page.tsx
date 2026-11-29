import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { ChamadorLive } from '@/components/clinic/chamador-client';
import { getAuthenticatedSnapshot, listAllowedUnits } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Central de filas · Chamador · ClinicOS' };

export default async function FilasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; unitId?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('clinic_chamador:view')) return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [snapshot, units] = await Promise.all([
    getAuthenticatedSnapshot(ctx, sp.unitId),
    listAllowedUnits(ctx),
  ]);
  const canCall = access.permissions.has('clinic_chamador:call');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Chamador"
        title="Central de filas"
        description="Atualização automática via SSE. Chamadas e rechamadas ficam registradas no histórico."
        actions={<Link href="/app/chamador" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900"><ArrowLeft className="h-4 w-4" /> Voltar</Link>}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <ChamadorLive initial={snapshot} units={units} canCall={canCall} back="/app/chamador/filas" />
    </div>
  );
}
