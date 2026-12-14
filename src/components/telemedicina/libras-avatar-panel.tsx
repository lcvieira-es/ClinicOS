'use client';

import { Hand } from 'lucide-react';
import LibrasAvatarViewer from './libras-avatar-viewer';

export default function LibrasAvatarPanel() {
  // Asset real/homologado deve ser configurado pelo ambiente autorizado.
  const assetUrl = process.env.NEXT_PUBLIC_LIBRAS_AVATAR_GLB_URL || null;
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-sm font-semibold text-navy-900 flex items-center gap-2"><Hand className="h-4 w-4 text-mint" />Libras / Avatar (Fase 5 - base técnica)</p>
      <p className="mt-1 text-[11px] text-ink-500">Visualizador 3D preparado. Não interpreta Libras automaticamente e não substitui intérprete humano.</p>
      <div className="mt-4">
        <LibrasAvatarViewer assetUrl={assetUrl} />
      </div>
      <div className="mt-3 rounded-xl bg-amber-50 border border-amber-200 p-3 text-[11px] text-amber-800">
        Segurança: sem biblioteca de sinais homologada, sem tradução PT↔Libras automática. Para consentimento, urgência ou decisão clínica, usar intérprete humano qualificado.
      </div>
    </div>
  );
}
