import { NextResponse } from 'next/server';
import {
  claimPendingNotifications,
  markNotificationResult,
  sendNotification,
} from '@/lib/chamador/notifications';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/** Processa a fila de notificacoes do chamador. Falhas nunca afetam chamadas. */
function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    return Boolean(secret) && request.headers.get('authorization') === `Bearer ${secret}`;
  }
  // Desenvolvimento local: permite sem secret para nao quebrar fluxo local.
  if (!secret) return true;
  return request.headers.get('authorization') === `Bearer ${secret}`;
}

export async function GET(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  let sent = 0;
  let failed = 0;
  try {
    // Claim atomico evita dois workers processarem a mesma mensagem.
    const pending = await claimPendingNotifications(20);
    for (const item of pending) {
      try {
        const result = await sendNotification(item);
        await markNotificationResult(item.id, result);
        if (result.ok) sent += 1;
        else failed += 1;
      } catch (error) {
        failed += 1;
        await markNotificationResult(item.id, {
          ok: false,
          error: error instanceof Error ? error.message : 'falha no processamento',
        }).catch(() => {});
      }
    }
    return NextResponse.json({ processed: pending.length, sent, failed });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'falha no processamento' },
      { status: 500 },
    );
  }
}
