import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createTelemedicineAccessToken, getLiveKitServerConfig } from '@/lib/telemedicina/livekit';
import { resolveTelemedicineInvite } from '@/lib/telemedicina/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ token: z.string().min(10).max(200) });

export async function POST(request: Request) {
  const cfg = getLiveKitServerConfig();
  if (!cfg) return NextResponse.json({ error: 'LiveKit nao configurado.' }, { status: 503 });
  const body = await request.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: 'Token invalido.' }, { status: 400 });
  const invite = await resolveTelemedicineInvite(parsed.data.token);
  if (!invite || invite.invalid) return NextResponse.json({ error: 'Convite invalido ou expirado.' }, { status: 403 });

  const token = await createTelemedicineAccessToken({
    roomName: invite.room_name,
    identity: `guest:${invite.session_id.slice(0, 8)}`,
    name: invite.patient_name || 'Paciente',
    role: 'patient',
    ttlSeconds: 60 * 60,
  });
  return NextResponse.json({ token: token.token, url: token.url, roomName: invite.room_name, name: invite.patient_name });
}
