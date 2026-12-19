import { NextResponse } from 'next/server';
import { isCronAuthorized } from '@/lib/security/cron-auth';
import {
  enqueueDueAppointmentReminders,
  sendDueAppointmentNotifications,
} from '@/lib/whatsapp/appointment-notifications';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Lembretes de agendamento (WhatsApp).
 *
 * 1) Enfileira lembretes das consultas do dia seguinte (idempotentes,
 *    validados no banco: consentimento, opt-out, template aprovado).
 * 2) Envia tudo que esta vencido (lembretes do dia + confirmacoes com falha
 *    pendente de retentativa).
 *
 * Autenticacao obrigatoria via CRON_SECRET (isCronAuthorized). Falhas de envio
 * nunca afetam o fluxo clinico: sao registradas e retomadas na proxima execucao.
 */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  try {
    const enqueued = await enqueueDueAppointmentReminders();
    const { sent, failed } = await sendDueAppointmentNotifications();
    return NextResponse.json({ ok: true, enqueued, sent, failed });
  } catch {
    // Mensagem generica: nada de PHI, token ou detalhe interno na resposta.
    return NextResponse.json(
      { ok: false, error: 'Falha ao processar lembretes de agendamento.' },
      { status: 500 },
    );
  }
}
