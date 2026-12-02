import { NextResponse } from 'next/server';
import {
  listPendingNotifications,
  markNotificationResult,
  sendNotification,
} from '@/lib/chamador/notifications';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/** Processa a fila de notificações do chamador. Falhas nunca afetam chamadas. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  let sent = 0;
  let failed = 0;
  try {
    const pending = await listPendingNotifications(20);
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
