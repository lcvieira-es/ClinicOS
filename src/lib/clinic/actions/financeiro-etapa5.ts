'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import { assertClinicReference, parseIsoDateStrict } from '@/lib/clinic/financeiro';

function clean(v: FormDataEntryValue | null) { const s = String(v ?? '').trim(); return s || null; }
function back(msg?: string, erro?: string) { const q = new URLSearchParams(); if (msg) q.set('msg', msg); if (erro) q.set('erro', erro); const s=q.toString(); redirect(`/app/financeiro${s?`?${s}`:''}`); }

/** Valor monetário opcional: vazio/`0` viram `0`. Rejeita negativos e inválidos. */
function parseMoneyOptional(value: FormDataEntryValue | null, label: string): number {
  const raw = String(value ?? '').trim();
  if (!raw) return 0;
  const n = Number(raw.replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0) throw new ActionError(`${label} inválido.`);
  return Math.round(n * 100) / 100;
}

function parsePercent(value: FormDataEntryValue | null, label: string, fallback?: number): number {
  const raw = String(value ?? '').trim();
  if (!raw) {
    if (fallback !== undefined) return fallback;
    throw new ActionError(`${label} é obrigatória.`);
  }
  const n = Number(raw.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new ActionError(`${label} deve estar entre 0 e 100.`);
  return Math.round(n * 1000) / 1000;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

type Tx = { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> };

// ---------------------------------------------------------------------------
// Regras de comissão
// ---------------------------------------------------------------------------

export async function createPayoutRuleAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  try {
    const professionalId = clean(formData.get('professionalId'));
    const appointmentType = clean(formData.get('appointmentType'));
    const categoryId = clean(formData.get('categoryId'));
    const procedureMatch = clean(formData.get('procedureMatch'));
    const percent = parsePercent(formData.get('commissionPercent'), 'Comissão');
    const priority = Math.max(0, Math.min(999, Math.trunc(Number(String(formData.get('priority') ?? '0')) || 0)));
    const validFrom = clean(formData.get('validFrom'));
    const validUntil = clean(formData.get('validUntil'));
    if (validFrom) parseIsoDateStrict(validFrom, 'Vigência inicial');
    if (validUntil) parseIsoDateStrict(validUntil, 'Vigência final');
    if (validFrom && validUntil && validUntil < validFrom) throw new ActionError('Vigência final anterior à inicial.');
    if (!professionalId && !appointmentType && !categoryId && !procedureMatch) {
      throw new ActionError('Defina ao menos um critério (profissional, tipo, categoria ou procedimento).');
    }

    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      await assertClinicReference(tx, access.user.activeClinicId, 'professionals', professionalId, 'Profissional');
      await assertClinicReference(tx, access.user.activeClinicId, 'financial_categories', categoryId, 'Categoria');
      await tx.query(
        `insert into payout_rules (clinic_id, professional_id, appointment_type, category_id, procedure_match, commission_percent, priority, valid_from, valid_until, created_by)
         values ($1,$2::uuid,$3,$4::uuid,$5,$6,$7,$8::date,$9::date,$10::uuid)`,
        [access.user.activeClinicId, professionalId, appointmentType, categoryId, procedureMatch, percent, priority, validFrom, validUntil, access.user.id],
      );
    });
    revalidatePath('/app/financeiro'); back('Regra de comissão criada.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function togglePayoutRuleAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const id = String(formData.get('ruleId') ?? '');
  if (!isUuid(id)) back(undefined, 'Regra inválida.');
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(
        `update payout_rules set is_active = not is_active, updated_at = now()
          where id = $1 and clinic_id = $2 returning id`,
        [id, access.user.activeClinicId],
      );
      if (!rows[0]) throw new ActionError('Regra não encontrada.');
    });
    revalidatePath('/app/financeiro'); back('Regra atualizada.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

// ---------------------------------------------------------------------------
// Repasse detalhado (itens + desconto + imposto)
// ---------------------------------------------------------------------------

interface RuleRow {
  id: string; professional_id: string | null; appointment_type: string | null;
  category_id: string | null; procedure_match: string | null;
  commission_percent: string; priority: number; valid_from: string | null; valid_until: string | null;
}

interface TxRow {
  id: string; amount: string; description: string; paid_at: string;
  appointment_id: string | null; appointment_type: string | null; category_id: string | null;
}

/** Escolhe a regra mais específica aplicável; `null` = usar percentual padrão. */
function pickRule(rules: RuleRow[], tx: TxRow, professionalId: string): RuleRow | null {
  let best: RuleRow | null = null;
  let bestScore = -1;
  for (const r of rules) {
    if (r.professional_id && r.professional_id !== professionalId) continue;
    if (r.appointment_type && r.appointment_type !== tx.appointment_type) continue;
    if (r.category_id && r.category_id !== tx.category_id) continue;
    if (r.procedure_match && !tx.description.toLowerCase().includes(r.procedure_match.toLowerCase())) continue;
    if (r.valid_from && tx.paid_at < r.valid_from) continue;
    if (r.valid_until && tx.paid_at > r.valid_until) continue;
    let score = 0;
    if (r.professional_id) score += 8;
    if (r.procedure_match) score += 4;
    if (r.appointment_type) score += 2;
    if (r.category_id) score += 1;
    score = score * 1000 + r.priority;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best;
}

export async function createDetailedPayoutAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const clinicId = access.user.activeClinicId;
  try {
    const professionalId = String(formData.get('professionalId') ?? '');
    if (!isUuid(professionalId)) throw new ActionError('Profissional inválido.');
    const periodStart = parseIsoDateStrict(String(formData.get('periodStart') ?? ''), 'Início');
    const periodEnd = parseIsoDateStrict(String(formData.get('periodEnd') ?? ''), 'Fim');
    const defaultPercentRaw = clean(formData.get('commissionPercent'));
    const discount = parseMoneyOptional(formData.get('discountAmount'), 'Desconto');
    const tax = parseMoneyOptional(formData.get('taxAmount'), 'Imposto');
    const notes = clean(formData.get('notes'));

    const result = await withTenant({ userId: access.user.id, clinicId }, async (tx) => {
      await assertClinicReference(tx, clinicId, 'professionals', professionalId, 'Profissional');

      const dup = await tx.query<{ id: string }>(
        `select id from medical_payouts
          where clinic_id = $1 and professional_id = $2 and period_start = $3::date and period_end = $4::date
            and status <> 'cancelado' limit 1`,
        [clinicId, professionalId, periodStart, periodEnd],
      );
      if (dup[0]) throw new ActionError('Já existe um repasse para este profissional neste período.');

      const prof = await tx.query<{ commission_percent: string }>(
        `select commission_percent::text from professionals where id = $1 and clinic_id = $2 limit 1`,
        [professionalId, clinicId],
      );
      if (!prof[0]) throw new ActionError('Profissional não encontrado.');
      const fallbackPercent = defaultPercentRaw
        ? parsePercent(defaultPercentRaw, 'Comissão padrão')
        : Number(prof[0].commission_percent || 0);

      const rules = await tx.query<RuleRow>(
        `select id, professional_id::text as professional_id, appointment_type,
                category_id::text as category_id, procedure_match,
                commission_percent::text, priority, valid_from::text, valid_until::text
           from payout_rules
          where clinic_id = $1 and is_active
            and (professional_id is null or professional_id = $2)`,
        [clinicId, professionalId],
      );

      const txs = await tx.query<TxRow>(
        `select ft.id, ft.amount::text, ft.description, ft.paid_at::text,
                ft.appointment_id::text as appointment_id,
                a.type::text as appointment_type,
                ft.category_id::text as category_id
           from financial_transactions ft
           left join appointments a on a.id = ft.appointment_id and a.clinic_id = ft.clinic_id
          where ft.clinic_id = $1
            and ft.professional_id = $2
            and ft.type = 'receita'
            and ft.status = 'pago'
            and ft.paid_at between $3::date and $4::date
            and ft.origin_type in ('consulta','procedimento','manual','convenio')
            and not exists (
              select 1 from medical_payout_items i
                join medical_payouts p on p.id = i.payout_id and p.status <> 'cancelado'
               where i.transaction_id = ft.id
            )
          order by ft.paid_at, ft.created_at`,
        [clinicId, professionalId, periodStart, periodEnd],
      );
      if (txs.length === 0) throw new ActionError('Nenhuma receita paga disponível no período (evitando duplicidade).');

      const items = txs.map((t) => {
        const rule = pickRule(rules, t, professionalId);
        const percent = rule ? Number(rule.commission_percent) : fallbackPercent;
        const commission = round2(Number(t.amount) * (percent / 100));
        return { tx: t, rule, percent, commission };
      });

      const gross = round2(items.reduce((s, i) => s + Number(i.tx.amount), 0));
      const commissionTotal = round2(items.reduce((s, i) => s + i.commission, 0));
      const net = round2(commissionTotal - discount - tax);
      if (net < 0) throw new ActionError('Desconto e impostos maiores que a comissão total do período.');
      const effectivePercent = gross > 0 ? Math.round((commissionTotal / gross) * 100000) / 1000 : 0;

      const inserted = await tx.query<{ id: string }>(
        `insert into medical_payouts
           (clinic_id, professional_id, period_start, period_end, gross_amount, commission_percent,
            commission_amount, discount_amount, tax_amount, payout_amount, status, notes, created_by)
         values ($1,$2::uuid,$3::date,$4::date,$5,$6,$7,$8,$9,$10,'aberto',$11,$12::uuid)
         returning id`,
        [clinicId, professionalId, periodStart, periodEnd, gross, effectivePercent,
         commissionTotal, discount, tax, net, notes, access.user.id],
      );
      const payoutId = inserted[0].id;

      for (const item of items) {
        await tx.query(
          `insert into medical_payout_items
             (clinic_id, payout_id, transaction_id, appointment_id, description, amount,
              commission_percent, commission_amount, rule_id, source)
           values ($1,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7,$8,$9::uuid,'transacao')`,
          [clinicId, payoutId, item.tx.id, item.tx.appointment_id, item.tx.description,
           Number(item.tx.amount), item.percent, item.commission, item.rule?.id ?? null],
        );
      }
      return { count: items.length, net };
    });

    revalidatePath('/app/financeiro');
    back(`Repasse detalhado gerado com ${result.count} itens (líquido R$ ${result.net.toFixed(2).replace('.', ',')}).`);
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

// ---------------------------------------------------------------------------
// Ajustes, itens manuais e cancelamento de repasse
// ---------------------------------------------------------------------------

/** Recalcula totais do repasse a partir dos itens + desconto/imposto vigentes. */
async function recalcPayout(tx: Tx, payoutId: string, clinicId: string) {
  const rows = await tx.query<{ gross: string; commission: string; discount: string; tax: string }>(
    `select (select coalesce(sum(amount),0) from medical_payout_items where payout_id = $1)::text as gross,
            (select coalesce(sum(commission_amount),0) from medical_payout_items where payout_id = $1)::text as commission,
            p.discount_amount::text as discount, p.tax_amount::text as tax
       from medical_payouts p
      where p.id = $1 and p.clinic_id = $2`,
    [payoutId, clinicId],
  );
  const row = rows[0];
  if (!row) throw new ActionError('Repasse não encontrado.');
  const gross = round2(Number(row.gross));
  const commission = round2(Number(row.commission));
  const discount = Number(row.discount);
  const tax = Number(row.tax);
  const net = round2(commission - discount - tax);
  if (net < 0) throw new ActionError('Desconto e impostos maiores que a comissão total.');
  const percent = gross > 0 ? Math.round((commission / gross) * 100000) / 1000 : 0;
  await tx.query(
    `update medical_payouts
        set gross_amount = $3, commission_percent = $4, commission_amount = $5, payout_amount = $6, updated_at = now()
      where id = $1 and clinic_id = $2`,
    [payoutId, clinicId, gross, percent, commission, net],
  );
}

export async function updatePayoutAdjustmentsAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const clinicId = access.user.activeClinicId;
  const id = String(formData.get('payoutId') ?? '');
  if (!isUuid(id)) back(undefined, 'Repasse inválido.');
  try {
    const discount = parseMoneyOptional(formData.get('discountAmount'), 'Desconto');
    const tax = parseMoneyOptional(formData.get('taxAmount'), 'Imposto');
    const notes = clean(formData.get('notes'));
    await withTenant({ userId: access.user.id, clinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(
        `update medical_payouts set discount_amount = $3, tax_amount = $4, notes = coalesce($5, notes), updated_at = now()
          where id = $1 and clinic_id = $2 and status = 'aberto' returning id`,
        [id, clinicId, discount, tax, notes],
      );
      if (!rows[0]) throw new ActionError('Repasse não encontrado ou não está em aberto.');
      await recalcPayout(tx, id, clinicId);
    });
    revalidatePath('/app/financeiro'); back('Ajustes do repasse aplicados.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function addPayoutItemAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:create', '/app/financeiro');
  const clinicId = access.user.activeClinicId;
  const payoutId = String(formData.get('payoutId') ?? '');
  if (!isUuid(payoutId)) back(undefined, 'Repasse inválido.');
  try {
    const description = String(formData.get('description') ?? '').trim();
    if (description.length < 2) throw new ActionError('Descrição é obrigatória.');
    const amountRaw = String(formData.get('amount') ?? '').trim();
    const amount = Number(amountRaw.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(amount) || amount <= 0) throw new ActionError('Valor inválido.');
    const percent = parsePercent(formData.get('commissionPercent'), 'Comissão');
    const commission = round2(amount * (percent / 100));

    await withTenant({ userId: access.user.id, clinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(
        `select id from medical_payouts where id = $1 and clinic_id = $2 and status = 'aberto' limit 1`,
        [payoutId, clinicId],
      );
      if (!rows[0]) throw new ActionError('Repasse não encontrado ou não está em aberto.');
      await tx.query(
        `insert into medical_payout_items (clinic_id, payout_id, description, amount, commission_percent, commission_amount, source)
         values ($1,$2::uuid,$3,$4,$5,$6,'manual')`,
        [clinicId, payoutId, description, round2(amount), percent, commission],
      );
      await recalcPayout(tx, payoutId, clinicId);
    });
    revalidatePath('/app/financeiro'); back('Item adicionado ao repasse.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function removePayoutItemAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const clinicId = access.user.activeClinicId;
  const payoutId = String(formData.get('payoutId') ?? '');
  const itemId = String(formData.get('itemId') ?? '');
  if (!isUuid(payoutId) || !isUuid(itemId)) back(undefined, 'Item inválido.');
  try {
    await withTenant({ userId: access.user.id, clinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(
        `delete from medical_payout_items
          where id = $1 and clinic_id = $2 and payout_id = $3::uuid
            and exists (select 1 from medical_payouts p where p.id = $3::uuid and p.clinic_id = $2 and p.status = 'aberto')
          returning id`,
        [itemId, clinicId, payoutId],
      );
      if (!rows[0]) throw new ActionError('Item não encontrado ou repasse não está em aberto.');
      await recalcPayout(tx, payoutId, clinicId);
    });
    revalidatePath('/app/financeiro'); back('Item removido do repasse.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}

export async function cancelPayoutAction(formData: FormData) {
  const access = await guardAction('financeiro', 'financeiro:edit', '/app/financeiro');
  const id = String(formData.get('payoutId') ?? '');
  if (!isUuid(id)) back(undefined, 'Repasse inválido.');
  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const rows = await tx.query<{ id: string }>(
        `update medical_payouts set status = 'cancelado', updated_at = now()
          where id = $1 and clinic_id = $2 and status = 'aberto' returning id`,
        [id, access.user.activeClinicId],
      );
      if (!rows[0]) throw new ActionError('Repasse não encontrado ou não está em aberto.');
    });
    revalidatePath('/app/financeiro'); back('Repasse cancelado.');
  } catch (e) { if (isRedirectError(e)) throw e; back(undefined, errorMessage(e)); }
}
