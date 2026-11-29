import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { getAuthenticatedSnapshot } from '@/lib/clinic/chamador';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/** SSE autenticado da central da recepção e da interface do profissional. */
export async function GET(request: Request) {
  const user = await requireClinicUser();
  const allowed = await hasPermission(user.id, user.activeClinicId, 'clinic_chamador:view');
  if (!allowed) return Response.json({ error: 'sem permissão' }, { status: 403 });

  const url = new URL(request.url);
  const unitId = url.searchParams.get('unitId') || undefined;
  const ctx = { userId: user.id, clinicId: user.activeClinicId };
  const encoder = new TextEncoder();
  let timer: ReturnType<typeof setInterval> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const push = async () => {
        if (closed) return;
        try {
          const snapshot = await getAuthenticatedSnapshot(ctx, unitId);
          controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`));
        } catch (error) {
          controller.enqueue(encoder.encode(
            `event: error\ndata: ${JSON.stringify({ message: 'Falha ao carregar fila.' })}\n\n`,
          ));
        }
      };
      await push();
      timer = setInterval(push, 2500);
      heartbeat = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(': keep-alive\n\n'));
      }, 15000);
    },
    cancel() {
      closed = true;
      if (timer) clearInterval(timer);
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform, private',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
