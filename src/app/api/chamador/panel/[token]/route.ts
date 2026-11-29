import { createHash } from 'node:crypto';
import { trustedQuery } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/** SSE público do painel: o token é enviado como hash; nada de prontuário é exposto. */
export async function GET(
  _request: Request,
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
  let timer: ReturnType<typeof setInterval> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const push = async () => {
        if (closed) return;
        try {
          const rows = await trustedQuery<{ snapshot: Record<string, unknown> }>(
            `select app_chamador_public_snapshot($1) as snapshot`, [hash],
          );
          const snapshot = rows[0]?.snapshot;
          if (snapshot) {
            controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(snapshot)}\n\n`));
          } else {
            controller.enqueue(encoder.encode(`event: error\ndata: {"message":"acesso expirado"}\n\n`));
            closed = true;
            if (timer) clearInterval(timer);
            controller.close();
          }
        } catch {
          controller.enqueue(encoder.encode(`event: error\ndata: {"message":"falha na conexão"}\n\n`));
        }
      };
      controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(first[0].snapshot)}\n\n`));
      timer = setInterval(push, 2000);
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
