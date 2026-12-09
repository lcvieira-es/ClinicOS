import 'server-only';
import { withTenant, type Queryable } from '@/lib/db';
import { ActionError } from '@/lib/clinic/validation';
import { assertClinicReference } from '@/lib/clinic/financeiro';
import { normalizeReportPeriod } from '@/lib/clinic/financeiro-etapa6';
import {
  getPaymentProvider,
  type ChargeEventKind,
  type ChargeMethod,
} from '@/lib/clinic/payments/provider';

const number = (v: unknown) => Number(v ?? 0) || 0;
const round2 = (n: number) => Math.round(n * 100) / 100;

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}

export const CHARGE_STATUSES = ['pendente', 'processando', 'paga', 'falhou', 'expirada', 'estornada', 'cancelada'] as const;
export const CHARGE_METHODS: ChargeMethod[] = ['pix', 'cartao_credito'];

export const CHARGE_STATUS_LABELS: Record<string, string> = {
  pendente: 'Pendente',
  processando: 'Processando',
  paga: 'Paga',
  falhou: 'Falhou',
  expirada: 'Expirada',
  estornada: 'Estornada',
  cancelada: 'Cancelada',
};

export const CHARGE_METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  cartao_credito: 'Cartão de crédito',
};

export interface ChargeRow {
  id: string;
  provider: string;
  provider_ref: string | null;
  method: string;
  status: string;
  amount: string;
  fee_amount: string;
  net_amount: string;
  refunded_amount: string;
  transaction_id: string | null;
  transaction_description: string | null;
  patient_name: string | null;
  description: string | null;
  qr_code_text: string | null;
  expires_at: string | null;
  paid_at: string | null;
  provider_payload: Record<string, unknown> | null;
  created_at: string;
}

export interface ChargeFilters {
  status?: string;
  method?: string;
  search?: string;
}

const CHARGE_SELECT = `
  select cc.id,
         cc.provider,
         cc.provider_ref,
         cc.method::text as method,
         cc.status,
         cc.amount::text as amount,
         cc.fee_amount::text as fee_amount,
         cc.net_amount::text as net_amount,
         cc.refunded_amount::text as refunded_amount,
         cc.transaction_id::text as transaction_id,
         ft.description as transaction_description,
         p.full_name as patient_name,
         cc.description,
         cc.qr_code_text,
         cc.expires_at::text as expires_at,
         cc.paid_at::text as paid_at,
         cc.provider_payload,
         cc.created_at::text as created_at
    from payment_charges cc
    left join financial_transactions ft on ft.id = cc.transaction_id and ft.clinic_id = cc.clinic_id
    left join patients p on p.id = cc.patient_id and p.clinic_id = cc.clinic_id`;

/**
 * Expira cobranças Pix pendentes cujo prazo passou (housekeeping antes da listagem).
 * Evento é registrado para manter o log completo.
 */
async function expireDueCharges(tx: Queryable, clinicId: string): Promise<void> {
  const stale = await tx.query<{ id: string; provider: string }>(
    `update payment_charges
        set status = 'expirada', updated_at = now()
      where clinic_id = $1
        and status = 'pendente'
        and expires_at is not null
        and expires_at < now()
      returning id, provider`,
    [clinicId],
  );
  for (const row of stale) {
    await tx.query(
      `insert into payment_events (clinic_id, charge_id, provider, provider_event_id, event_type, status, processed_at)
       values ($1, $2, $3, $4, 'expired', 'processado', now())
       on conflict (provider, provider_event_id) do nothing`,
      [clinicId, row.id, row.provider, `auto_expire:${row.id}`],
    );
  }
}

/** Lista de cobrancas da clinica com filtros (status, metodo, busca). */
export async function listCharges(
  userId: string,
  clinicId: string,
  filters: ChargeFilters = {},
): Promise<ChargeRow[]> {
  return withTenant({ userId, clinicId }, async (tx) => {
    await expireDueCharges(tx, clinicId);

    const where = ['cc.clinic_id = $1'];
    const params: unknown[] = [clinicId];
    if (filters.status && (CHARGE_STATUSES as readonly string[]).includes(filters.status)) {
      params.push(filters.status);
      where.push(`cc.status = $${params.length}`);
    }
    if (filters.method && CHARGE_METHODS.includes(filters.method as ChargeMethod)) {
      params.push(filters.method);
      where.push(`cc.method = $${params.length}::payment_method`);
    }
    if (filters.search) {
      params.push(`%${filters.search}%`);
      const i = params.length;
      where.push(`(cc.description ilike $${i} or p.full_name ilike $${i} or ft.description ilike $${i} or cc.provider_ref ilike $${i})`);
    }

    return tx.query<ChargeRow>(
      `${CHARGE_SELECT}
        where ${where.join(' and ')}
        order by cc.created_at desc
        limit 200`,
      params,
    );
  });
}

export interface ChargeSummary {
  total: number;
  openCount: number;
  openAmount: number;
  processingCount: number;
  paidCount: number;
  paidAmount: number;
  paidFees: number;
  failedCount: number;
  expiredCount: number;
  refundedCount: number;
  refundedAmount: number;
  netReceived: number;
}

export async function getChargeSummary(userId: string, clinicId: string): Promise<ChargeSummary> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<{
      status: string;
      count: number;
      amount: string;
      fees: string;
      refunded: string;
    }>(
      `select status,
              count(*)::int as count,
              coalesce(sum(amount), 0)::text as amount,
              coalesce(sum(fee_amount), 0)::text as fees,
              coalesce(sum(refunded_amount), 0)::text as refunded
         from payment_charges
        where clinic_id = $1
        group by status`,
      [clinicId],
    );

    const by = new Map(rows.map((r) => [r.status, r]));
    const g = (status: string) => by.get(status);
    const paidAmount = number(g('paga')?.amount);
    const paidFees = number(g('paga')?.fees);
    const refundedAmount = number(g('estornada')?.refunded);

    return {
      total: rows.reduce((s, r) => s + number(r.count), 0),
      openCount: number(g('pendente')?.count),
      openAmount: number(g('pendente')?.amount),
      processingCount: number(g('processando')?.count),
      paidCount: number(g('paga')?.count),
      paidAmount: round2(paidAmount),
      paidFees: round2(paidFees),
      failedCount: number(g('falhou')?.count),
      expiredCount: number(g('expirada')?.count),
      refundedCount: number(g('estornada')?.count),
      refundedAmount: round2(refundedAmount),
      netReceived: round2(paidAmount - paidFees - refundedAmount),
    };
  });
}

export interface OpenTitleOption {
  id: string;
  label: string;
  remaining: number;
  due_date: string;
  status: string;
}

export interface PatientOption {
  id: string;
  full_name: string;
}

/** Opcoes do formulario de nova cobranca: titulos de receita em aberto + pacientes. */
export async function listChargeOptions(
  userId: string,
  clinicId: string,
): Promise<{ titles: OpenTitleOption[]; patients: PatientOption[] }> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const [titles, patients] = await Promise.all([
      tx.query<{
        id: string;
        description: string;
        remaining: string;
        due_date: string;
        status: string;
      }>(
        `select ft.id,
                ft.description,
                greatest(ft.amount - coalesce(ft.discount_amount, 0)
                  + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
                  - coalesce(ft.paid_amount, 0), 0)::text as remaining,
                ft.due_date::text as due_date,
                ft.status::text as status
           from financial_transactions ft
          where ft.clinic_id = $1
            and ft.type = 'receita'
            and ft.status in ('pendente', 'atrasado')
          order by ft.due_date asc
          limit 200`,
        [clinicId],
      ),
      tx.query<{ id: string; full_name: string }>(
        `select id, full_name
           from patients
          where clinic_id = $1
          order by full_name asc
          limit 500`,
        [clinicId],
      ),
    ]);

    return {
      titles: titles.map((t) => ({
        id: t.id,
        label: `${t.description} · vence ${t.due_date.split('-').reverse().join('/')} · saldo R$ ${number(t.remaining).toFixed(2)}`,
        remaining: number(t.remaining),
        due_date: t.due_date,
        status: t.status,
      })),
      patients: patients.map((p) => ({ id: p.id, full_name: p.full_name })),
    };
  });
}

export interface CreateChargeRequest {
  method: string;
  amount: number;
  description: string;
  transactionId: string | null;
  patientId: string | null;
  idempotencyKey: string | null;
  payerEmail?: string | null;
  token?: string | null;
  paymentMethodId?: string | null;
}

/** Cria a cobranca: registra localmente e aciona o provedor plugado. */
export async function createCharge(
  userId: string,
  clinicId: string,
  input: CreateChargeRequest,
): Promise<ChargeRow> {
  if (!CHARGE_METHODS.includes(input.method as ChargeMethod)) {
    throw new ActionError('Forma de pagamento inválida.');
  }
  if (!(input.amount > 0)) {
    throw new ActionError('Valor da cobrança deve ser maior que zero.');
  }
  const method = input.method as ChargeMethod;
  const provider = getPaymentProvider();

  let payerEmail = input.payerEmail;
  if (method === 'pix' && !payerEmail && input.patientId) {
    const patientRow = await withTenant({ userId, clinicId }, (tx) =>
      tx.query<{ email: string | null }>(
        `select email from patients where id = $1 and clinic_id = $2 limit 1`,
        [input.patientId, clinicId],
      ),
    );
    payerEmail = patientRow[0]?.email ?? null;
  }

  const created = await withTenant({ userId, clinicId }, async (tx) => {
    let transactionId: string | null = null;
    if (input.transactionId) {
      const rows = await tx.query<{
        id: string;
        remaining: string;
        status: string;
      }>(
        `select ft.id,
                greatest(ft.amount - coalesce(ft.discount_amount, 0)
                  + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
                  - coalesce(ft.paid_amount, 0), 0)::text as remaining,
                ft.status::text as status
           from financial_transactions ft
          where ft.id = $1 and ft.clinic_id = $2 and ft.type = 'receita'
          for update`,
        [input.transactionId, clinicId],
      );
      const title = rows[0];
      if (!title) throw new ActionError('Título de receita não encontrado.');
      if (!['pendente', 'atrasado'].includes(title.status)) {
        throw new ActionError('Título não está em aberto para cobrança.');
      }
      if (input.amount > number(title.remaining) + 0.001) {
        throw new ActionError(
          `Valor maior que o saldo em aberto do título (R$ ${number(title.remaining).toFixed(2)}).`,
        );
      }
      transactionId = title.id;
    }

    let patientId: string | null = null;
    if (input.patientId) {
      patientId = await assertClinicReference(tx, clinicId, 'patients', input.patientId, 'Paciente');
    }

    if (input.idempotencyKey) {
      const existing = await tx.query<{ id: string }>(
        `select id from payment_charges where clinic_id = $1 and idempotency_key = $2 limit 1`,
        [clinicId, input.idempotencyKey],
      );
      if (existing[0]) return existing[0].id;
    }

    const inserted = await tx.query<{ id: string }>(
      `insert into payment_charges
         (clinic_id, provider, method, status, amount, transaction_id, patient_id, description, idempotency_key, created_by, updated_by)
       values ($1, $2, $3::payment_method, 'pendente', $4, $5::uuid, $6::uuid, $7, $8, $9::uuid, $9::uuid)
       on conflict (clinic_id, idempotency_key) where idempotency_key is not null do nothing
       returning id`,
      [clinicId, provider.name, method, input.amount, transactionId, patientId, input.description, input.idempotencyKey, userId],
    );
    if (!inserted[0]) {
      const existing = await tx.query<{ id: string }>(
        `select id from payment_charges where clinic_id = $1 and idempotency_key = $2 limit 1`,
        [clinicId, input.idempotencyKey],
      );
      if (existing[0]) return existing[0].id;
      throw new ActionError('Não foi possível registrar a cobrança.');
    }
    return inserted[0].id;
  });

  // Aciona o provedor fora da transacao (chamada externa); em falha, marca 'falhou'.
  try {
    const result = await provider.createCharge({
      chargeId: created,
      amount: input.amount,
      method,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      payerEmail,
      token: input.token,
      paymentMethodId: input.paymentMethodId,
    });
    await withTenant({ userId, clinicId }, (tx) =>
      tx.query(
        `update payment_charges
            set provider_ref = $2,
                status = $3,
                qr_code_text = $4,
                expires_at = $5::timestamptz,
                fee_amount = $6,
                provider_payload = $7::jsonb,
                updated_at = now()
          where id = $1 and clinic_id = $8`,
        [
          created,
          result.providerRef,
          result.status,
          result.qrCodeText,
          result.expiresAt,
          result.feeAmount,
          JSON.stringify(result.providerPayload),
          clinicId,
        ],
      ),
    );
  } catch (error) {
    await withTenant({ userId, clinicId }, (tx) =>
      tx.query(
        `update payment_charges
            set status = 'falhou',
                provider_payload = $2::jsonb,
                updated_at = now()
          where id = $1 and clinic_id = $3`,
        [created, JSON.stringify({ error: String(error instanceof Error ? error.message : error) }), clinicId],
      ),
    );
    throw new ActionError('Falha ao criar a cobrança no provedor de pagamento.');
  }

  const rows = await withTenant({ userId, clinicId }, (tx) =>
    tx.query<ChargeRow>(`${CHARGE_SELECT} where cc.id = $1 and cc.clinic_id = $2`, [created, clinicId]),
  );
  if (!rows[0]) throw new ActionError('Cobrança não encontrada após criação.');
  return rows[0];
}

/** Cancela uma cobranca aberta (pendente/processando) no provedor e localmente. */
export async function cancelCharge(
  userId: string,
  clinicId: string,
  chargeId: string,
): Promise<void> {
  await withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<{ id: string; status: string; provider: string; provider_ref: string | null }>(
      `select id, status, provider, provider_ref
         from payment_charges
        where id = $1 and clinic_id = $2
        for update`,
      [chargeId, clinicId],
    );
    const charge = rows[0];
    if (!charge) throw new ActionError('Cobrança não encontrada.');
    if (!['pendente', 'processando'].includes(charge.status)) {
      throw new ActionError('Somente cobranças abertas podem ser canceladas.');
    }

    const provider = getPaymentProvider(charge.provider);
    if (charge.provider_ref) {
      const result = await provider.cancelCharge(charge.provider_ref);
      if (result.status === 'falhou') throw new ActionError('O provedor recusou o cancelamento.');
    }

    await tx.query(
      `update payment_charges set status = 'cancelada', updated_by = $3::uuid, updated_at = now()
        where id = $1 and clinic_id = $2`,
      [chargeId, clinicId, userId],
    );
    await tx.query(
      `insert into payment_events (clinic_id, charge_id, provider, provider_event_id, event_type, status, processed_at)
       values ($1, $2, $3, $4, 'cancelled', 'processado', now())
       on conflict (provider, provider_event_id) do nothing`,
      [clinicId, chargeId, charge.provider, `cancel:${chargeId}`],
    );
  });
}

// ---------------------------------------------------------------------------
// Eventos de pagamento (webhook + simulacao) — camada transacional
// ---------------------------------------------------------------------------

export interface ChargeEventInput {
  provider: string;
  providerEventId: string;
  providerRef: string | null;
  kind: ChargeEventKind;
  paidAt: string | null;
  payload?: unknown;
}

export type ChargeEventOutcome = 'aplicado' | 'ignorado' | 'nao_encontrado';

const TRANSITIONS: Record<ChargeEventKind, { to: string; from: string[] }> = {
  paid: { to: 'paga', from: ['pendente', 'processando'] },
  failed: { to: 'falhou', from: ['pendente', 'processando'] },
  expired: { to: 'expirada', from: ['pendente', 'processando'] },
  cancelled: { to: 'cancelada', from: ['pendente', 'processando'] },
  refunded: { to: 'estornada', from: ['paga'] },
};

interface ChargeFullRow {
  id: string;
  clinic_id: string;
  provider: string;
  provider_ref: string | null;
  method: string;
  status: string;
  amount: string;
  fee_amount: string;
  transaction_id: string | null;
}

/** Baixa o titulo vinculado a cobranca (parcial ou total) — idempotente. */
async function settleChargeTransaction(tx: Queryable, charge: ChargeFullRow, paidDate: string): Promise<void> {
  if (!charge.transaction_id) return;

  const rows = await tx.query<{
    id: string;
    remaining: string;
    status: string;
  }>(
    `select ft.id,
            greatest(ft.amount - coalesce(ft.discount_amount, 0)
              + coalesce(ft.interest_amount, 0) + coalesce(ft.penalty_amount, 0)
              - coalesce(ft.paid_amount, 0), 0)::text as remaining,
            ft.status::text as status
       from financial_transactions ft
      where ft.id = $1 and ft.clinic_id = $2
      for update`,
    [charge.transaction_id, charge.clinic_id],
  );
  const title = rows[0];
  if (!title || !['pendente', 'atrasado'].includes(title.status)) return;

  const remaining = number(title.remaining);
  const payAmount = round2(Math.min(number(charge.amount), Math.max(remaining, 0)));
  if (payAmount <= 0) return;

  const idempotencyKey = `charge:${charge.id}:paid`;
  const inserted = await tx.query<{ id: string }>(
    `insert into financial_payments
       (clinic_id, transaction_id, amount, paid_at, payment_method, notes, idempotency_key, created_by)
     values ($1, $2, $3, $4::date, $5::payment_method, $6, $7, null)
     on conflict (clinic_id, idempotency_key) where idempotency_key is not null do nothing
     returning id`,
    [
      charge.clinic_id,
      charge.transaction_id,
      payAmount,
      paidDate,
      charge.method,
      `Baixa automática via gateway (${charge.provider})`,
      idempotencyKey,
    ],
  );
  if (!inserted[0]) return; // já baixado por este evento

  const titleRows = await tx.query<{ paid_amount: number; amount: number; discount_amount: number; interest_amount: number; penalty_amount: number }>(
    `select paid_amount::numeric as paid_amount, amount::numeric as amount,
            coalesce(discount_amount, 0)::numeric as discount_amount,
            coalesce(interest_amount, 0)::numeric as interest_amount,
            coalesce(penalty_amount, 0)::numeric as penalty_amount
       from financial_transactions
      where id = $1 and clinic_id = $2`,
    [charge.transaction_id, charge.clinic_id],
  );
  const t = titleRows[0];
  if (!t) return;
  const newPaid = round2(number(t.paid_amount) + payAmount);
  const dueTotal = round2(
    number(t.amount) - number(t.discount_amount) + number(t.interest_amount) + number(t.penalty_amount),
  );
  const fullyPaid = newPaid + 0.001 >= dueTotal;

  await tx.query(
    `update financial_transactions
        set paid_amount = $3,
            status = case when $4::boolean then 'pago'::transaction_status else status end,
            paid_at = case when $4::boolean then $5::date else paid_at end,
            payment_method = $6::payment_method,
            updated_at = now()
      where id = $1 and clinic_id = $2`,
    [charge.transaction_id, charge.clinic_id, newPaid, fullyPaid, paidDate, charge.method],
  );
}

/** Lanca a despesa "Taxas de pagamento" da cobranca paga — idempotente. */
async function registerChargeFee(tx: Queryable, charge: ChargeFullRow): Promise<void> {
  const fee = round2(number(charge.fee_amount));
  if (fee <= 0) return;

  const existing = await tx.query<{ id: string }>(
    `select id from financial_transactions
      where clinic_id = $1 and origin_type = 'integracao_externa' and origin_id = $2::uuid
        and type = 'despesa'
      limit 1`,
    [charge.clinic_id, charge.id],
  );
  if (existing[0]) return;

  await tx.query(
    `insert into financial_categories (clinic_id, name, type, is_system)
     values ($1, 'Taxas de pagamento', 'despesa', false)
     on conflict do nothing`,
    [charge.clinic_id],
  );
  const category = await tx.query<{ id: string }>(
    `select id from financial_categories
      where clinic_id = $1 and type = 'despesa' and lower(name) = 'taxas de pagamento'
      limit 1`,
    [charge.clinic_id],
  );

  const today = todayIso();
  await tx.query(
    `insert into financial_transactions
       (clinic_id, category_id, type, description, amount, due_date, competence_date, status,
        paid_amount, paid_at, notes, origin_type, origin_id, supplier_name, created_by, updated_by)
     values ($1, $2::uuid, 'despesa', $3, $4, $5::date, $5::date, 'pago', $4, $5::date, $6, 'integracao_externa', $7::uuid, $8, null, null)`,
    [
      charge.clinic_id,
      category[0]?.id ?? null,
      `Taxas de pagamento — ${charge.method === 'pix' ? 'Pix' : 'Cartão de crédito'}`,
      fee,
      today,
      `Taxa do gateway ${charge.provider} sobre a cobrança ${charge.id}`,
      charge.id,
      charge.provider,
    ],
  );
}

/**
 * Aplica um evento de pagamento de forma idempotente (webhook real ou
 * simulacao do mock): registra o evento, transiciona a cobrança, baixa o
 * título e lança a taxa — tudo na mesma transação.
 */
export async function applyChargeEvent(
  tx: Queryable,
  event: ChargeEventInput,
  opts: { clinicId?: string; chargeId?: string } = {},
): Promise<ChargeEventOutcome> {
  const params: unknown[] = [event.provider];
  let lookup = '';
  if (opts.chargeId) {
    params.push(opts.chargeId);
    lookup = `and cc.id = $${params.length}::uuid`;
    if (opts.clinicId) {
      params.push(opts.clinicId);
      lookup += ` and cc.clinic_id = $${params.length}::uuid`;
    }
  } else {
    if (!event.providerRef) return 'nao_encontrado';
    params.push(event.providerRef);
    lookup = `and cc.provider_ref = $${params.length}`;
    if (opts.clinicId) {
      params.push(opts.clinicId);
      lookup += ` and cc.clinic_id = $${params.length}::uuid`;
    }
  }

  const chargeRows = await tx.query<ChargeFullRow>(
    `select cc.id, cc.clinic_id, cc.provider, cc.provider_ref, cc.method::text as method,
            cc.status, cc.amount::numeric as amount, cc.fee_amount::numeric as fee_amount,
            cc.transaction_id
       from payment_charges cc
      where cc.provider = $1 ${lookup}
      for update`,
    params,
  );
  const charge = chargeRows[0];
  if (!charge) return 'nao_encontrado';

  const eventRows = await tx.query<{ id: string }>(
    `insert into payment_events (clinic_id, charge_id, provider, provider_event_id, event_type, payload)
     values ($1, $2, $3, $4, $5, $6::jsonb)
     on conflict (provider, provider_event_id) do nothing
     returning id`,
    [
      charge.clinic_id,
      charge.id,
      event.provider,
      event.providerEventId,
      event.kind,
      JSON.stringify(event.payload ?? null),
    ],
  );
  if (!eventRows[0]) return 'ignorado'; // replay do mesmo evento

  const transition = TRANSITIONS[event.kind];
  if (!transition.from.includes(charge.status)) {
    await tx.query(
      `update payment_events set status = 'ignorado', error = $2, processed_at = now() where id = $1`,
      [eventRows[0].id, `Transição inválida: ${charge.status} → ${transition.to}`],
    );
    return 'ignorado';
  }

  const paidDate = event.paidAt ? event.paidAt.slice(0, 10) : todayIso();
  if (event.kind === 'refunded') {
    await tx.query(
      `update payment_charges set status = 'estornada', refunded_amount = amount, updated_at = now() where id = $1`,
      [charge.id],
    );
  } else {
    await tx.query(
      `update payment_charges
          set status = $2,
              paid_at = case when $2 = 'paga' then coalesce($3::timestamptz, now()) else paid_at end,
              updated_at = now()
        where id = $1`,
      [charge.id, transition.to, event.paidAt],
    );
  }

  if (event.kind === 'paid') {
    await settleChargeTransaction(tx, charge, paidDate);
    await registerChargeFee(tx, charge);
  }

  await tx.query(
    `update payment_events set status = 'processado', processed_at = now() where id = $1`,
    [eventRows[0].id],
  );
  return 'aplicado';
}

// ---------------------------------------------------------------------------
// Detalhe e conciliacao
// ---------------------------------------------------------------------------

export interface ChargeEventRow {
  id: string;
  provider: string;
  provider_event_id: string;
  event_type: string;
  status: string;
  error: string | null;
  received_at: string;
  processed_at: string | null;
}

export async function getChargeDetail(
  userId: string,
  clinicId: string,
  chargeId: string,
): Promise<{ charge: ChargeRow | null; events: ChargeEventRow[] }> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const [charges, events] = await Promise.all([
      tx.query<ChargeRow>(`${CHARGE_SELECT} where cc.id = $1 and cc.clinic_id = $2`, [chargeId, clinicId]),
      tx.query<ChargeEventRow>(
        `select id, provider, provider_event_id, event_type, status, error,
                received_at::text as received_at, processed_at::text as processed_at
           from payment_events
          where charge_id = $1 and clinic_id = $2
          order by received_at desc`,
        [chargeId, clinicId],
      ),
    ]);
    return { charge: charges[0] ?? null, events };
  });
}

export interface ReconciliationMethodLine {
  method: string;
  count: number;
  gross: number;
  fees: number;
  net: number;
  refunded: number;
}

export interface FeeExpenseRow {
  id: string;
  description: string;
  amount: number;
  paid_at: string | null;
  origin_id: string | null;
}

export interface ReconciliationReport {
  from: string;
  to: string;
  paidCount: number;
  gross: number;
  fees: number;
  net: number;
  refunded: number;
  feeExpenses: number;
  feeDifference: number;
  byMethod: ReconciliationMethodLine[];
  charges: ChargeRow[];
  feeExpensesList: FeeExpenseRow[];
}

/** Conciliacao: cobrancas pagas no periodo vs. despesas de taxa lancadas. */
export async function getReconciliation(
  userId: string,
  clinicId: string,
  opts: { de?: string; ate?: string },
): Promise<ReconciliationReport> {
  const { from, to } = normalizeReportPeriod({ de: opts.de, ate: opts.ate });
  return withTenant({ userId, clinicId }, async (tx) => {
    const [methodRows, feeRows, chargeRows] = await Promise.all([
      tx.query<{
        method: string;
        count: number;
        gross: string;
        fees: string;
        net: string;
        refunded: string;
      }>(
        `select cc.method::text as method,
                count(*)::int as count,
                coalesce(sum(cc.amount), 0)::text as gross,
                coalesce(sum(cc.fee_amount), 0)::text as fees,
                coalesce(sum(cc.net_amount), 0)::text as net,
                coalesce(sum(cc.refunded_amount), 0)::text as refunded
           from payment_charges cc
          where cc.clinic_id = $1
            and cc.status in ('paga', 'estornada')
            and cc.paid_at is not null
            and cc.paid_at::date between $2::date and $3::date
          group by 1
          order by 1`,
        [clinicId, from, to],
      ),
      tx.query<{ id: string; description: string; amount: string; paid_at: string | null; origin_id: string | null }>(
        `select ft.id, ft.description, ft.amount::text as amount,
                ft.paid_at::text as paid_at, ft.origin_id::text as origin_id
           from financial_transactions ft
          where ft.clinic_id = $1
            and ft.type = 'despesa'
            and ft.origin_type = 'integracao_externa'
            and exists (select 1 from payment_charges pc where pc.id = ft.origin_id and pc.clinic_id = ft.clinic_id)
            and ft.paid_at between $2::date and $3::date
          order by ft.paid_at desc, ft.created_at desc
          limit 200`,
        [clinicId, from, to],
      ),
      tx.query<ChargeRow>(
        `${CHARGE_SELECT}
          where cc.clinic_id = $1
            and cc.status in ('paga', 'estornada')
            and cc.paid_at is not null
            and cc.paid_at::date between $2::date and $3::date
          order by cc.paid_at desc
          limit 100`,
        [clinicId, from, to],
      ),
    ]);

    const byMethod: ReconciliationMethodLine[] = methodRows.map((r) => ({
      method: r.method,
      count: number(r.count),
      gross: round2(number(r.gross)),
      fees: round2(number(r.fees)),
      net: round2(number(r.net)),
      refunded: round2(number(r.refunded)),
    }));
    const gross = round2(byMethod.reduce((s, l) => s + l.gross, 0));
    const fees = round2(byMethod.reduce((s, l) => s + l.fees, 0));
    const net = round2(byMethod.reduce((s, l) => s + l.net, 0));
    const refunded = round2(byMethod.reduce((s, l) => s + l.refunded, 0));
    const feeExpenses = round2(feeRows.reduce((s, r) => s + number(r.amount), 0));

    return {
      from,
      to,
      paidCount: byMethod.reduce((s, l) => s + l.count, 0),
      gross,
      fees,
      net,
      refunded,
      feeExpenses,
      feeDifference: round2(fees - feeExpenses),
      byMethod,
      charges: chargeRows,
      feeExpensesList: feeRows.map((r) => ({
        id: r.id,
        description: r.description,
        amount: number(r.amount),
        paid_at: r.paid_at,
        origin_id: r.origin_id,
      })),
    };
  });
}
