import "server-only";

import { trustedQuery } from "@/lib/db";

export interface WhatsappOperationalSummary {
  clinicId: string;
  messages: {
    pending: number;
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    pendingConfirmation: number;
  };
  webhooks: {
    received: number;
    failed: number;
    ignored: number;
  };
  integrations: {
    active: number;
    inactive: number;
    withExpiredToken: number;
  };
}

export async function getWhatsappOperationalSummary(clinicId: string): Promise<WhatsappOperationalSummary> {
  const [msgRows, whRows, intRows] = await Promise.all([
    trustedQuery<{ status: string; pending_confirmation: string; total: string }>(
      `select status::text as status,
              case when status = 'pendente' and direction = 'enviada' and external_id is null then '1' else '0' end as pending_confirmation,
              count(*)::text as total
         from whatsapp_messages
        where clinic_id = $1::uuid
        group by status::text, case when status = 'pendente' and direction = 'enviada' and external_id is null then '1' else '0' end`,
      [clinicId],
    ),
    trustedQuery<{ status: string; total: string }>(
      `select status::text as status, count(*)::text as total
         from whatsapp_webhook_events
        where clinic_id = $1::uuid
        group by status::text`,
      [clinicId],
    ),
    trustedQuery<{ active: string; inactive: string; expired: string }>(
      `select
          count(*) filter (where is_active = true)::text as active,
          count(*) filter (where is_active = false)::text as inactive,
          count(*) filter (where token_expires_at is not null and token_expires_at <= now())::text as expired
         from whatsapp_integrations
        where clinic_id = $1::uuid`,
      [clinicId],
    ),
  ]);

  const messages = { pending: 0, sent: 0, delivered: 0, read: 0, failed: 0, pendingConfirmation: 0 };
  for (const row of msgRows) {
    const n = Number(row.total ?? 0);
    if (row.status === 'pendente') messages.pending += n;
    if (row.status === 'enviada') messages.sent += n;
    if (row.status === 'entregue') messages.delivered += n;
    if (row.status === 'lida') messages.read += n;
    if (row.status === 'erro') messages.failed += n;
    if (row.pending_confirmation === '1') messages.pendingConfirmation += n;
  }

  const webhooks = { received: 0, failed: 0, ignored: 0 };
  for (const row of whRows) {
    const n = Number(row.total ?? 0);
    if (row.status === 'received') webhooks.received += n;
    if (row.status === 'failed') webhooks.failed += n;
    if (row.status === 'ignored') webhooks.ignored += n;
  }

  const i = intRows[0] ?? { active: '0', inactive: '0', expired: '0' };
  return {
    clinicId,
    messages,
    webhooks,
    integrations: {
      active: Number((i as any).active ?? 0),
      inactive: Number((i as any).inactive ?? 0),
      withExpiredToken: Number((i as any).expired ?? 0),
    },
  };
}
