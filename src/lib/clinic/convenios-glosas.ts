import 'server-only';

import { withTenant } from '@/lib/db';

interface Ctx {
  userId: string;
  clinicId: string;
}

export interface GuideItem {
  id: string;
  guide_number: string;
  guide_type: string | null;
  tuss_code: string | null;
  procedure_name: string | null;
  presented_amount: string;
  approved_amount: string | null;
  status: string;
  sent_at: string | null;
  approved_at: string | null;
  paid_at: string | null;
  notes: string | null;
  patient_name: string;
  provider_name: string | null;
  contract_number: string | null;
  plan_name: string | null;
  glosa_total: string;
  glosa_open: string;
  created_at: string;
}

export interface GlosaItem {
  id: string;
  claim_id: string;
  guide_number: string;
  claim_status: string;
  claim_presented: string;
  patient_name: string;
  provider_name: string | null;
  glosa_type: string;
  amount: string;
  reason_category: string;
  reason: string | null;
  status: string;
  contest_deadline: string | null;
  contested_at: string | null;
  resolved_at: string | null;
  recovered_amount: string;
  resolution_notes: string | null;
  created_at: string;
}

export interface GlosaSummary {
  total: number;
  amountTotal: number;
  amountOpen: number;
  recovered: number;
  openCount: number;
  contestedCount: number;
  recoveredCount: number;
  lostCount: number;
  overdueCount: number;
}

const GLOSA_REASONS: Record<string, string> = {
  cadastro: 'Cadastro',
  auditoria_tecnica: 'Auditoria técnica',
  prazo: 'Prazo',
  valor: 'Valor',
  duplicidade: 'Duplicidade',
  documentacao: 'Documentação',
  falta_autorizacao: 'Falta de autorização',
  outra: 'Outra',
};

export function glosaReasonLabel(key: string): string {
  return GLOSA_REASONS[key] ?? key;
}

export const GLOSA_REASON_KEYS = Object.keys(GLOSA_REASONS);

/** Guias da clínica com contrato/plano e somatório de glosas. */
export async function listGuides(
  ctx: Ctx,
  filters?: { status?: string; q?: string },
): Promise<GuideItem[]> {
  return withTenant(ctx, async (tx) => {
    const params: unknown[] = [ctx.clinicId];
    const conds = ['ic.clinic_id = $1'];
    const status = (filters?.status ?? '').trim();
    if (status) {
      params.push(status);
      conds.push(`ic.status = $${params.length}::claim_status`);
    }
    const q = (filters?.q ?? '').trim();
    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      conds.push(`(ic.guide_number ilike ${p} or ic.procedure_name ilike ${p} or p.full_name ilike ${p})`);
    }
    return tx.query<GuideItem>(
      `select ic.id,
              ic.guide_number,
              ic.guide_type,
              ic.tuss_code,
              ic.procedure_name,
              ic.presented_amount::text as presented_amount,
              ic.approved_amount::text as approved_amount,
              ic.status::text as status,
              ic.sent_at::text as sent_at,
              ic.approved_at::text as approved_at,
              ic.paid_at::text as paid_at,
              ic.notes,
              p.full_name as patient_name,
              ip.name as provider_name,
              c.number as contract_number,
              pl.name as plan_name,
              coalesce(g.total, 0)::text as glosa_total,
              coalesce(g.open, 0)::text as glosa_open,
              ic.created_at::text as created_at
         from insurance_claims ic
         join patients p on p.id = ic.patient_id and p.clinic_id = ic.clinic_id
         left join insurance_providers ip on ip.id = ic.provider_id
         left join insurance_contracts c on c.id = ic.contract_id and c.clinic_id = ic.clinic_id
         left join insurance_plans pl on pl.id = ic.plan_id and pl.clinic_id = ic.clinic_id
         left join (
           select claim_id,
                  sum(amount) filter (where status <> 'cancelada') as total,
                  sum(amount) filter (where status in ('aberta', 'contestada')) as open
             from claim_glosas
            group by 1
         ) g on g.claim_id = ic.id
        where ${conds.join(' and ')}
        order by ic.created_at desc
        limit 200`,
      params,
    );
  });
}

/** Guia única (para exibir no formulário de nova glosa). */
export async function listGuidesForGlosa(ctx: Ctx): Promise<
  Array<{ id: string; label: string; presented_amount: string }>
> {
  return withTenant(ctx, (tx) =>
    tx.query<{ id: string; label: string; presented_amount: string }>(
      `select ic.id,
              (ic.guide_number || ' · ' || p.full_name || ' · ' || coalesce(ip.name, '—') ||
               ' · R$ ' || to_char(ic.presented_amount, 'FM999G999G999D00')) as label,
              ic.presented_amount::text as presented_amount
         from insurance_claims ic
         join patients p on p.id = ic.patient_id and p.clinic_id = ic.clinic_id
         left join insurance_providers ip on ip.id = ic.provider_id
        where ic.clinic_id = $1
          and ic.status not in ('cancelada')
        order by ic.created_at desc
        limit 100`,
      [ctx.clinicId],
    ),
  );
}

/** Glosas da clínica com dados da guia, paciente e operadora. */
export async function listGlosas(
  ctx: Ctx,
  filters?: { status?: string },
): Promise<GlosaItem[]> {
  return withTenant(ctx, async (tx) => {
    const params: unknown[] = [ctx.clinicId];
    const conds = ['g.clinic_id = $1'];
    const status = (filters?.status ?? '').trim();
    if (status) {
      params.push(status);
      conds.push(`g.status = $${params.length}`);
    }
    return tx.query<GlosaItem>(
      `select g.id,
              g.claim_id::text as claim_id,
              ic.guide_number,
              ic.status::text as claim_status,
              ic.presented_amount::text as claim_presented,
              p.full_name as patient_name,
              ip.name as provider_name,
              g.glosa_type,
              g.amount::text as amount,
              g.reason_category,
              g.reason,
              g.status,
              g.contest_deadline::text as contest_deadline,
              g.contested_at::text as contested_at,
              g.resolved_at::text as resolved_at,
              g.recovered_amount::text as recovered_amount,
              g.resolution_notes,
              g.created_at::text as created_at
         from claim_glosas g
         join insurance_claims ic on ic.id = g.claim_id and ic.clinic_id = g.clinic_id
         join patients p on p.id = ic.patient_id and p.clinic_id = ic.clinic_id
         left join insurance_providers ip on ip.id = ic.provider_id
        where ${conds.join(' and ')}
        order by case when g.status in ('aberta', 'contestada') then 0 else 1 end,
                 g.created_at desc
        limit 200`,
      params,
    );
  });
}

export async function getGlosaSummary(ctx: Ctx): Promise<GlosaSummary> {
  return withTenant(ctx, async (tx) => {
    const rows = await tx.query<{
      total: number;
      amount_total: string;
      amount_open: string;
      recovered: string;
      open_count: number;
      contested_count: number;
      recovered_count: number;
      lost_count: number;
      overdue_count: number;
    }>(
      `select count(*)::int as total,
              coalesce(sum(amount), 0)::text as amount_total,
              coalesce(sum(amount) filter (where status in ('aberta', 'contestada')), 0)::text as amount_open,
              coalesce(sum(recovered_amount), 0)::text as recovered,
              count(*) filter (where status = 'aberta')::int as open_count,
              count(*) filter (where status = 'contestada')::int as contested_count,
              count(*) filter (where status = 'recuperada')::int as recovered_count,
              count(*) filter (where status = 'perdida')::int as lost_count,
              count(*) filter (
                where status in ('aberta', 'contestada')
                  and contest_deadline is not null
                  and contest_deadline < current_date
              )::int as overdue_count
         from claim_glosas
        where clinic_id = $1`,
      [ctx.clinicId],
    );
    const r = rows[0];
    return {
      total: r?.total ?? 0,
      amountTotal: Number(r?.amount_total ?? 0),
      amountOpen: Number(r?.amount_open ?? 0),
      recovered: Number(r?.recovered ?? 0),
      openCount: r?.open_count ?? 0,
      contestedCount: r?.contested_count ?? 0,
      recoveredCount: r?.recovered_count ?? 0,
      lostCount: r?.lost_count ?? 0,
      overdueCount: r?.overdue_count ?? 0,
    };
  });
}

export async function getGlosaByReason(ctx: Ctx): Promise<
  Array<{ reason_category: string; count: number; amount: string; recovered: string }>
> {
  return withTenant(ctx, (tx) =>
    tx.query<{ reason_category: string; count: number; amount: string; recovered: string }>(
      `select reason_category,
              count(*)::int as count,
              coalesce(sum(amount), 0)::text as amount,
              coalesce(sum(recovered_amount), 0)::text as recovered
         from claim_glosas
        where clinic_id = $1
        group by 1
        order by sum(amount) desc`,
      [ctx.clinicId],
    ),
  );
}

/** Contratos ativos da clínica para vincular a guias. */
export async function listContractOptions(ctx: Ctx): Promise<Array<{ id: string; label: string }>> {
  return withTenant(ctx, (tx) =>
    tx.query<{ id: string; label: string }>(
      `select c.id, (c.number || ' · ' || i.name) as label
         from insurance_contracts c
         join insurers i on i.id = c.insurer_id and i.clinic_id = c.clinic_id
        where c.clinic_id = $1 and c.deleted_at is null and c.status not in ('encerrado', 'cancelado')
        order by c.start_date desc
        limit 50`,
      [ctx.clinicId],
    ),
  );
}
