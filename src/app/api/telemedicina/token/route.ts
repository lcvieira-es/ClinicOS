import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireModulePermission } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { createTelemedicineAccessToken, getLiveKitServerConfig } from '@/lib/telemedicina/livekit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({
  sessionId: z.string().uuid(),
});

export async function POST(request: Request) {
  const cfg = getLiveKitServerConfig();
  if (!cfg) {
    return NextResponse.json({ error: 'LiveKit nao configurado. Defina LIVEKIT_URL, LIVEKIT_API_KEY e LIVEKIT_API_SECRET.' }, { status: 503 });
  }

  let access;
  try {
    access = await requireModulePermission('telemedicina', 'telemedicina:join');
  } catch {
    return NextResponse.json({ error: 'Sem permissao para entrar na sala.' }, { status: 403 });
  }

  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'JSON invalido.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Dados invalidos.' }, { status: 400 });

  const { sessionId } = parsed.data;
  const user = access.user;

  const session = await withTenant({ userId: user.id, clinicId: user.activeClinicId }, async (tx) => {
    const rows = await tx.query<{ id: string; room_name: string; status: string; professional_user_id: string | null }>(
      `select s.id, s.room_name, s.status, p.user_id::text as professional_user_id
         from telemedicine_sessions s
         left join professionals p on p.id = s.professional_id
        where s.id = $1::uuid and s.clinic_id = $2::uuid
        limit 1`,
      [sessionId, user.activeClinicId],
    );
    return rows[0] ?? null;
  });

  if (!session) return NextResponse.json({ error: 'Sessao nao encontrada.' }, { status: 404 });
  if (['cancelada', 'concluida', 'nao_compareceu', 'erro'].includes(session.status)) {
    return NextResponse.json({ error: 'Sessao nao esta disponivel para entrada.' }, { status: 409 });
  }

  const role = session.professional_user_id === user.id || user.activeMembership.role === 'clinic_admin' ? 'professional' : 'assistant';
  const identity = `user:${user.id}`;
  const name = user.fullName || user.email;

  const token = await createTelemedicineAccessToken({
    roomName: session.room_name,
    identity,
    name,
    role,
  });

  // registro best-effort
  await withTenant({ userId: user.id, clinicId: user.activeClinicId }, async (tx) => {
    await tx.query(
      `insert into telemedicine_participants (clinic_id, session_id, user_id, role, display_name, status, joined_at, last_seen_at)
       values ($1::uuid,$2::uuid,$3::uuid,$4,$5,'joined',now(),now())`,
      [user.activeClinicId, sessionId, user.id, role, name],
    ).catch(() => {});
    await tx.query(
      `insert into telemedicine_events (clinic_id, session_id, actor_user_id, event_type, payload)
       values ($1::uuid,$2::uuid,$3::uuid,'join_token_issued',$4::jsonb)`,
      [user.activeClinicId, sessionId, user.id, JSON.stringify({ role })],
    ).catch(() => {});
  }).catch(() => {});

  return NextResponse.json({ token: token.token, url: token.url, roomName: session.room_name, identity, name, role });
}
