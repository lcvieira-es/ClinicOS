import { NextResponse } from 'next/server';
import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { withTenant } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireClinicUser();
  const allowed = await hasPermission(user.id, user.activeClinicId, 'convenios:documentos');
  if (!allowed) return NextResponse.json({ error: 'sem permissão' }, { status: 403 });

  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return NextResponse.json({ error: 'inválido' }, { status: 400 });
  }

  const rows = await withTenant(
    { userId: user.id, clinicId: user.activeClinicId },
    (tx) =>
      tx.query<{ file_name: string; mime_type: string; content: Uint8Array }>(
        `select file_name, mime_type, content from insurer_documents
          where id = $1::uuid and clinic_id = $2::uuid`,
        [id, user.activeClinicId],
      ),
  );
  const doc = rows[0];
  if (!doc) return NextResponse.json({ error: 'não encontrado' }, { status: 404 });

  return new NextResponse(Buffer.from(doc.content), {
    headers: {
      'Content-Type': doc.mime_type || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${doc.file_name.replace(/[^\w.\-]/g, '_')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
