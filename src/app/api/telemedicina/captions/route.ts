import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireModulePermission } from '@/lib/clinic/module-guard';
import { addSessionCaption, listSessionCaptions } from '@/lib/telemedicina/universal-access-service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const getSchema = z.object({ sessionId: z.string().uuid() });
const postSchema = z.object({
  sessionId: z.string().uuid(),
  originalText: z.string().min(1).max(2000),
  translatedText: z.string().max(2000).optional().nullable(),
  sourceLanguage: z.string().max(20).optional().nullable(),
  targetLanguage: z.string().max(20).optional().nullable(),
  speakerLabel: z.string().max(120).optional().nullable(),
});

export async function GET(request: Request) {
  try {
    const access = await requireModulePermission('telemedicina', 'telemedicina:view');
    const { searchParams } = new URL(request.url);
    const parsed = getSchema.safeParse({ sessionId: searchParams.get('sessionId') });
    if (!parsed.success) return NextResponse.json({ error: 'Dados invalidos.' }, { status: 400 });
    const items = await listSessionCaptions(access.user.id, access.user.activeClinicId, parsed.data.sessionId);
    return NextResponse.json({ items });
  } catch {
    return NextResponse.json({ error: 'Sem permissao.' }, { status: 403 });
  }
}

export async function POST(request: Request) {
  try {
    const access = await requireModulePermission('telemedicina', 'telemedicina:edit');
    const body = await request.json().catch(() => null);
    const parsed = postSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: 'Dados invalidos.' }, { status: 400 });
    await addSessionCaption(access.user.id, access.user.activeClinicId, parsed.data.sessionId, {
      originalText: parsed.data.originalText,
      translatedText: parsed.data.translatedText ?? null,
      sourceLanguage: parsed.data.sourceLanguage ?? null,
      targetLanguage: parsed.data.targetLanguage ?? null,
      speakerLabel: parsed.data.speakerLabel ?? access.user.fullName ?? null,
      provider: 'manual',
    });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Falha ao salvar legenda.' }, { status: 400 });
  }
}
