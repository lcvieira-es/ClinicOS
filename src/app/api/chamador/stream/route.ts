import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { getAuthenticatedSnapshot } from '@/lib/clinic/chamador';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_STREAM_MS = 55_000; // reconexão automática do cliente antes de atingir o limite
const POLL_MS = 2500;

/** SSE autenticado da central da recepção e da interface do profissional. */
export async function GET(request: Request) {
  const user = await requireClinicUser();
  const allowed = await hasPermission(user.id, user.activeClinicId, 'clinic_chamador:view');
  if (!allowed) return Response.json({ error: 'sem permissão' }, { status: 403 });

  const url = new URL(request.url);
  const unitId = url.searchParams.get('unitId') || undefined;
  const ctx = { userId: user.id, clinicId: user.activeClinicId };
  const encoder = new TextEncoder();

  let poll: ReturnType<typeof setInterval> | undefined;
  let lifetime: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const stop = () => {
        if (closed) return;
        closed = true;
        if (poll) clearInterval(poll);
        if (lifetime) clearTimeout(lifetime);
        try { controller.close(); } catch { /* já fechado */ }
      };

      // Encerra imediatamente se o cliente desconectar (aba fechada/navegação).
      request.signal.addEventListener('abort', stop, { once: true });
      lifetime = setTimeout(stop, MAX_STREAM_MS);

      const push = async () => {
        if (closed) return;
        try {
          const snapshot = await getAuthenticatedSnapshot(ctx, unitId);
          if (closed) return;
          controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`));
        } catch {
          if (!closed) {
            controller.enqueue(encoder.encode(
              `event: error\ndata: {"message":"Falha ao carregar fila."}\n\n`,
            ));
          }
        }
      };

      await push();
      poll = setInterval(() => { void push(); }, POLL_MS);
    },
    cancel() {
      closed = true;
      if (poll) clearInterval(poll);
      if (lifetime) clearTimeout(lifetime);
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
