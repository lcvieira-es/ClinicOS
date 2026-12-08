import { createHash } from 'node:crypto';
import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { withTenant, trustedQuery } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BYTES = 5 * 1024 * 1024;

/** Upload de imagem de fundo do painel (somente perfis autorizados, tenant isolado). */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await requireClinicUser();
  if (!await hasPermission(user.id, user.activeClinicId, 'clinic_chamador:panels')) {
    return Response.json({ error: 'sem permissão' }, { status: 403 });
  }
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return Response.json({ error: 'inválido' }, { status: 400 });
  }
  const form = await request.formData();
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ error: 'arquivo obrigatório' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: 'imagem excede 5 MB' }, { status: 400 });
  }
  if (!file.type.startsWith('image/')) {
    return Response.json({ error: 'formato deve ser imagem' }, { status: 400 });
  }
  const content = new Uint8Array(await file.arrayBuffer());
  const rows = await withTenant(
    { userId: user.id, clinicId: user.activeClinicId },
    (tx) =>
      tx.query(
        `update queue_panels set
           bg_image_name=$3, bg_image_mime=$4, bg_image_content=$5, updated_at=now(), updated_by=$6::uuid
         where id=$1::uuid and clinic_id=$2 returning id`,
        [id, user.activeClinicId, file.name.slice(0, 200), file.type, content, user.id],
      ),
  );
  if (!rows.length) return Response.json({ error: 'painel não encontrado' }, { status: 404 });
  return Response.json({ ok: true, name: file.name, size: file.size });
}

/** Imagem pública de fundo, autorizada pelo token do painel (hash SHA-256). */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const token = new URL(request.url).searchParams.get('token') ?? '';
  if (!token || token.length > 200) return Response.json({ error: 'inválido' }, { status: 400 });
  const hash = createHash('sha256').update(token).digest('hex');

  const rows = await trustedQuery<{
    content: Uint8Array | null; mime: string | null; name: string | null;
  }>(
    `select p.bg_image_content as content, p.bg_image_mime as mime, p.bg_image_name as name
       from queue_panels p
       join queue_panel_tokens t on t.panel_id = p.id and t.clinic_id = p.clinic_id
      where p.id = $1::uuid and t.token_hash = $2
        and t.revoked_at is null and t.expires_at > now()
        and p.active and p.deleted_at is null
      limit 1`,
    [id, hash],
  );
  const doc = rows[0];
  if (!doc?.content) return Response.json({ error: 'não encontrado' }, { status: 404 });

  return new Response(new Uint8Array(doc.content), {
    headers: {
      'Content-Type': doc.mime ?? 'image/png',
      'Content-Length': String(doc.content.byteLength),
      'Cache-Control': 'private, no-store',
    },
  });
}
