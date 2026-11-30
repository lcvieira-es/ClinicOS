import { createHash } from 'node:crypto';
import { trustedQuery } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_STREAM_MS = 55_000;
const POLL_MS = 2500;

/** SSE público do painel: o token é enviado como hash; nada de prontuário é exposto. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  if (!token || token.length > 200) return Response.json({ error: 'inválido' }, { status: 400 });
  const hash = createHash('sha256').update(token).digest('hex');

  const first = await trustedQuery<{ snapshot: Record<string, unknown> | null }>(
    `select app_chamador_public_snapshot($1) as snapshot`, [hash],
  );
  if (!first[0]?.snapshot) return Response.json({ error: 'acesso inválido ou expirado' }, { status: 401 });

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

      request.signal.addEventListener('abort', stop, { once: true });
      lifetime = setTimeout(stop, MAX_STREAM_MS);

      const push = async () => {
        if (closed) return;
        try {
          const rows = await trustedQuery<{ snapshot: Record<string, unknown> | null }>(
            `select app_chamador_public_snapshot($1) as snapshot`, [hash],
          );
          if (closed) return;
          const snapshot = rows[0]?.snapshot;
          if (snapshot) {
            controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`));
          } else {
            controller.enqueue(encoder.encode(`event: error\ndata: {"message":"acesso expirado"}\n\n`));
            stop();
          }
        } catch {
          if (!closed) {
            controller.enqueue(encoder.encode(`event: error\ndata: {"message":"falha na conexão"}\n\n`));
          }
        }
      };

      controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(first[0].snapshot)}\n\n`));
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
