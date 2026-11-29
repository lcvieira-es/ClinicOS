import type { Metadata } from 'next';
import { createHash } from 'node:crypto';
import { notFound } from 'next/navigation';
import { trustedQuery } from '@/lib/db';
import { PainelDisplay } from '@/components/clinic/panel-display-client';

export const metadata: Metadata = { title: 'Painel de chamadas · ClinicOS', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default async function PainelPublicoPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  if (!token || token.length > 200) notFound();
  const hash = createHash('sha256').update(token).digest('hex');
  const rows = await trustedQuery<{ snapshot: { clinic: string } | null }>(
    `select app_chamador_public_snapshot($1) as snapshot`, [hash],
  );
  if (!rows[0]?.snapshot) notFound();

  return <PainelDisplay token={token} />;
}
