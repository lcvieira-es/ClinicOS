'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import { ActionError, errorMessage, isRedirectError, isUuid } from '@/lib/clinic/validation';
import { normalizeMoneyInput, parseIsoDateStrict } from '@/lib/clinic/financeiro';

function back(page: '/app/convenios/glosas' | '/app/convenios/guias', msg?: string, erro?: string) {
  const q = new URLSearchParams();
  if (msg) q.set('msg', msg);
  if (erro) q.set('erro', erro);
  const s = q.toString();
  redirect(`${page}${s ? `?${s}` : ''}`);
}

const GLOSA_TYPES = ['total', 'parcial'];
const GLOSA_REASONS = [
  'cadastro',
  'auditoria_tecnica',
  'prazo',
  'valor',
  'duplicidade',
  'documentacao',
  'falta_autorizacao',
  'outra',
];

/**
 * Registra uma glosa sobre uma guia. Se a guia ainda não foi paga/cancelada,
 * ela passa a `glosada` e o valor aprovado é derivado do apresentado menos as
 * glosas ativas (quando ainda não havia valor aprovado).
 */
export async function registerGlosaAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:glosas', '/app/convenios/glosas');
  const clinicId = access.user.activeClinicId;

  const claimId = String(formData.get('claimId') ?? '');
  const glosaType = String(formData.get('glosaType') ?? 'parcial');
  const reasonCategory = String(formData.get('reasonCategory') ?? '');
  const reason = String(formData.get('reason') ?? '').trim() || null;
  const deadlineRaw = String(formData.get('contestDeadline') ?? '').trim();

  if (!isUuid(claimId)) back('/app/convenios/glosas', undefined, 'Guia inválida.');
  if (!GLOSA_TYPES.includes(glosaType)) back('/app/convenios/glosas', undefined, 'Tipo de glosa inválido.');
  if (!GLOSA_REASONS.includes(reasonCategory)) back('/app/convenios/glosas', undefined, 'Motivo da glosa inválido.');

  try {
    const amount = normalizeMoneyInput(String(formData.get('amount') ?? ''));
    const deadline = deadlineRaw ? parseIsoDateStrict(deadlineRaw, 'Prazo de contestação') : null;

    const result = await withTenant({ userId: access.user.id, clinicId }, async (tx) => {
      const claims = await tx.query<{ id: string; presented_amount: string; status: string }>(
        `select id, presented_amount::text as presented_amount, status::text as status
           from insurance_claims
          where id = $1 and clinic_id = $2
          limit 1`,
        [claimId, clinicId],
      );
      const claim = claims[0];
      if (!claim) throw new ActionError('Guia não encontrada.');

      const used = await tx.query<{ total: string }>(
        `select coalesce(sum(amount), 0)::text as total
           from claim_glosas
          where claim_id = $1 and clinic_id = $2 and status <> 'cancelada'`,
        [claimId, clinicId],
      );
      const alreadyGlosado = Number(used[0]?.total ?? 0);
      const presented = Number(claim.presented_amount);
      if (alreadyGlosado + amount > presented + 0.009) {
        throw new ActionError(
          `Soma das glosas (R$ ${(alreadyGlosado + amount).toFixed(2).replace('.', ',')}) excede o valor apresentado da guia (R$ ${presented.toFixed(2).replace('.', ',')}).`,
        );
      }

      await tx.query(
        `insert into claim_glosas
           (clinic_id, claim_id, glosa_type, amount, reason_category, reason, contest_deadline, created_by)
         values ($1, $2::uuid, $3, $4, $5, $6, $7::date, $8::uuid)`,
        [clinicId, claimId, glosaType, amount, reasonCategory, reason, deadline, access.user.id],
      );

      if (['enviada', 'em_analise', 'aprovada'].includes(claim.status)) {
        await tx.query(
          `update insurance_claims
              set status = 'glosada',
                  approved_at = coalesce(approved_at, current_date),
                  approved_amount = coalesce(approved_amount, greatest(presented_amount - $3, 0)),
                  updated_at = now()
            where id = $1 and clinic_id = $2 and status = $4::claim_status`,
          [claimId, clinicId, alreadyGlosado + amount, claim.status],
        );
      }
      return alreadyGlosado + amount;
    });

    revalidatePath('/app/convenios/glosas');
    revalidatePath('/app/convenios/guias');
    back(
      '/app/convenios/glosas',
      `Glosa de R$ ${result.toFixed(2).replace('.', ',')} registrada (total glosado na guia: R$ ${result.toFixed(2).replace('.', ',')}).`,
    );
  } catch (error) {
    if (isRedirectError(error)) throw error;
    back('/app/convenios/glosas', undefined, errorMessage(error));
  }
}

type GlosaAction = 'contestar' | 'recuperar' | 'aceitar' | 'perder' | 'cancelar';

/**
 * Transições de status de uma glosa:
 * aberta → contestada → recuperada | perdida | aceita (ou cancelada).
 */
export async function updateGlosaStatusAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:glosas', '/app/convenios/glosas');
  const clinicId = access.user.activeClinicId;
  const glosaId = String(formData.get('glosaId') ?? '');
  const action = String(formData.get('action') ?? '') as GlosaAction;
  const notes = String(formData.get('notes') ?? '').trim() || null;

  if (!isUuid(glosaId)) back('/app/convenios/glosas', undefined, 'Glosa inválida.');
  if (!['contestar', 'recuperar', 'aceitar', 'perder', 'cancelar'].includes(action)) {
    back('/app/convenios/glosas', undefined, 'Ação inválida.');
  }

  try {
    let recovered: number | null = null;
    if (action === 'recuperar') {
      const raw = String(formData.get('recoveredAmount') ?? '').trim();
      recovered = raw ? normalizeMoneyInput(raw) : null; // null = valor total da glosa
    }

    await withTenant({ userId: access.user.id, clinicId }, async (tx) => {
      const rows = await tx.query<{ id: string; amount: string; status: string }>(
        `select id, amount::text as amount, status from claim_glosas where id = $1 and clinic_id = $2 limit 1`,
        [glosaId, clinicId],
      );
      const glosa = rows[0];
      if (!glosa) throw new ActionError('Glosa não encontrada.');
      const amount = Number(glosa.amount);

      let sql = '';
      let params: unknown[] = [glosaId, clinicId, access.user.id];

      switch (action) {
        case 'contestar':
          if (glosa.status !== 'aberta') throw new ActionError('Apenas glosas em aberto podem ser contestadas.');
          sql = `update claim_glosas
                    set status = 'contestada', contested_at = coalesce(contested_at, current_date),
                        updated_by = $3::uuid, updated_at = now()
                  where id = $1 and clinic_id = $2 and status = 'aberta'`;
          break;
        case 'recuperar': {
          if (!['aberta', 'contestada'].includes(glosa.status)) {
            throw new ActionError('Apenas glosas em aberto ou contestadas podem ser recuperadas.');
          }
          const value = recovered ?? amount;
          if (value <= 0 || value > amount + 0.009) {
            throw new ActionError('Valor recuperado deve estar entre R$ 0,01 e o valor da glosa.');
          }
          params = [glosaId, clinicId, access.user.id, value, notes];
          sql = `update claim_glosas
                    set status = 'recuperada', recovered_amount = $4, resolution_notes = coalesce($5, resolution_notes),
                        resolved_at = current_date, updated_by = $3::uuid, updated_at = now()
                  where id = $1 and clinic_id = $2 and status in ('aberta', 'contestada')`;
          break;
        }
        case 'aceitar':
        case 'perder':
          if (!['aberta', 'contestada'].includes(glosa.status)) {
            throw new ActionError('Apenas glosas em aberto ou contestadas podem ser encerradas.');
          }
          params = [glosaId, clinicId, access.user.id, notes];
          sql = `update claim_glosas
                    set status = $5, recovered_amount = 0, resolution_notes = coalesce($4, resolution_notes),
                        resolved_at = current_date, updated_by = $3::uuid, updated_at = now()
                  where id = $1 and clinic_id = $2 and status in ('aberta', 'contestada')`
            .replace('$5', `'${action === 'aceitar' ? 'aceita' : 'perdida'}'`);
          break;
        case 'cancelar':
          if (!['aberta', 'contestada'].includes(glosa.status)) {
            throw new ActionError('Apenas glosas em aberto ou contestadas podem ser canceladas.');
          }
          sql = `update claim_glosas
                    set status = 'cancelada', updated_by = $3::uuid, updated_at = now()
                  where id = $1 and clinic_id = $2 and status in ('aberta', 'contestada')`;
          break;
      }

      const updated = await tx.query<{ id: string }>(`${sql} returning id`, params);
      if (!updated[0]) throw new ActionError('Transição não permitida para esta glosa.');
    });

    revalidatePath('/app/convenios/glosas');
    revalidatePath('/app/convenios/guias');
    const labels: Record<GlosaAction, string> = {
      contestar: 'Glosa contestada.',
      recuperar: 'Glosa recuperada.',
      aceitar: 'Glosa aceita pela clínica.',
      perder: 'Glosa marcada como perdida.',
      cancelar: 'Glosa cancelada.',
    };
    back('/app/convenios/glosas', labels[action]);
  } catch (error) {
    if (isRedirectError(error)) throw error;
    back('/app/convenios/glosas', undefined, errorMessage(error));
  }
}
