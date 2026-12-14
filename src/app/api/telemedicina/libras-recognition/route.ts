import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireModulePermission } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  sessionId: z.string().uuid(),
  note: z.string().max(500).optional().nullable(),
});

export async function POST(request: Request) {
  try {
    const access = await requireModulePermission('telemedicina', 'telemedicina:edit');
    const body = await request.json().catch(() => null);
    const parsed = schema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Dados invalidos.' }, { status: 400 });
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      await tx.query(
        `insert into telemedicine_libras_interpretations
          (clinic_id, session_id, direction, source_text, interpreted_text, confidence, validation_status, provider, metadata)
         values ($1::uuid,$2::uuid,'libras_to_pt',$3,null,null,'pending','not_configured',$4::jsonb)`,
        [access.user.activeClinicId, parsed.data.sessionId, parsed.data.note ?? 'captura_solicitada', JSON.stringify({ status: 'not_available', reason: 'recognition_provider_not_configured' })],
      );
    });
    return NextResponse.json({ ok: true, status: 'not_available', message: 'Reconhecimento de Libras não configurado/homologado. Registro marcado como pendente.' });
  } catch {
    return NextResponse.json({ error: 'Sem permissao ou falha.' }, { status: 400 });
  }
}
