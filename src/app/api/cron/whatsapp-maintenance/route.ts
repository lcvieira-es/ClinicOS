import { NextResponse } from 'next/server';
import { isCronAuthorized } from '@/lib/security/cron-auth';
import { trustedQuery } from '@/lib/db';
import {
  markPendingMessagesAsConfirmationTimeout,
  reconcileSentMessagesWithProviderId,
} from '@/lib/whatsapp/reconciliation';
import { minimizeWhatsappWebhookPayloads, purgeOldWhatsappWebhookEvents } from '@/lib/whatsapp/retention';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

interface ClinicResult {
  clinicId: string;
  reconciled: number;
  confirmationTimeouts: number;
  payloadsMinimized: number;
  eventsPurged: number;
  error?: string;
}

/** Manutencao do modulo WhatsApp oficial: reconciliacao de envios e retencao LGPD. */
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  try {
    // Somente clinicas com integracao ativa (nao mexe em clínicas sem WhatsApp).
    const clinics = await trustedQuery<{ id: string }>(
      `select distinct i.clinic_id::text as id
         from whatsapp_integrations i
        where i.is_active = true
        order by 1`,
    );

    const purgeEnabled = process.env.WHATSAPP_PURGE_WEBHOOK_EVENTS === 'true';
    const results: ClinicResult[] = [];
    let reconciledTotal = 0;
    let timeoutsTotal = 0;
    let minimizedTotal = 0;
    let purgedTotal = 0;
    let failed = 0;

    for (const clinic of clinics) {
      const entry: ClinicResult = {
        clinicId: clinic.id,
        reconciled: 0,
        confirmationTimeouts: 0,
        payloadsMinimized: 0,
        eventsPurged: 0,
      };
      try {
        // 1) Envios com external_id confirmado pela Meta mas pendentes localmente.
        entry.reconciled = await reconcileSentMessagesWithProviderId({ clinicId: clinic.id });
        // 2) Envios sem confirmacao apos 30min => erro operacional (sem reenvio automatico).
        entry.confirmationTimeouts = await markPendingMessagesAsConfirmationTimeout({
          clinicId: clinic.id,
          olderThanMinutes: 30,
        });
        // 3) LGPD: minimiza payloads antigos de webhook preservando a trilha de auditoria.
        entry.payloadsMinimized = await minimizeWhatsappWebhookPayloads({ clinicId: clinic.id });
        // 4) (opt-in) Expurga eventos antigos ja processados/ignorados.
        if (purgeEnabled) {
          entry.eventsPurged = await purgeOldWhatsappWebhookEvents({ clinicId: clinic.id });
        }
      } catch (error) {
        entry.error = error instanceof Error ? error.message : 'falha no processamento';
        failed += 1;
        console.error('[whatsapp-maintenance] erro na clinica', {
          clinicId: clinic.id,
          error: entry.error,
        });
      }
      reconciledTotal += entry.reconciled;
      timeoutsTotal += entry.confirmationTimeouts;
      minimizedTotal += entry.payloadsMinimized;
      purgedTotal += entry.eventsPurged;
      results.push(entry);
    }

    const ok = failed === 0;
    return NextResponse.json(
      {
        status: ok ? 'ok' : 'partial',
        clinicsProcessed: clinics.length,
        failed,
        reconciled: reconciledTotal,
        confirmationTimeouts: timeoutsTotal,
        payloadsMinimized: minimizedTotal,
        eventsPurged: purgedTotal,
        purgeEnabled,
        results,
        timestamp: new Date().toISOString(),
      },
      { status: ok ? 200 : 500 },
    );
  } catch (error) {
    console.error('[whatsapp-maintenance] falha geral:', error);
    return NextResponse.json(
      {
        status: 'error',
        message: error instanceof Error ? error.message : 'unknown',
        timestamp: new Date().toISOString(),
      },
      { status: 500 },
    );
  }
}
