'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { guardAction } from '@/lib/clinic/module-guard';
import { withTenant } from '@/lib/db';
import {
  ActionError,
  digitsOnly,
  errorMessage,
  isRedirectError,
  isUuid,
  normalizeCpf,
} from '@/lib/clinic/validation';
import { isValidCnpj } from '@/lib/clinic/cnpj';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACK = '/app/convenios';

function clean(value: unknown): string | null {
  const text = String(value ?? '').trim();
  return text || null;
}

function parseMoney(value: unknown): number {
  const text = String(value ?? '').trim().replace(/\./g, '').replace(',', '.');
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0) throw new ActionError('Valor monetário inválido.');
  return num;
}

function parsePercent(value: unknown): number {
  const text = String(value ?? '0').trim().replace(',', '.');
  const num = Number(text);
  if (!Number.isFinite(num) || num < 0 || num > 100) throw new ActionError('Percentual inválido.');
  return num;
}

function isoDate(value: unknown, required = false): string | null {
  const text = String(value ?? '').trim();
  if (!text) {
    if (required) throw new ActionError('Data obrigatória.');
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new ActionError('Data inválida.');
  const d = new Date(`${text}T12:00:00-03:00`);
  if (Number.isNaN(d.getTime())) throw new ActionError('Data inválida.');
  return text;
}

function fail(error: unknown, back = BACK): never {
  if (isRedirectError(error)) throw error;
  redirect(`${back}?erro=${encodeURIComponent(errorMessage(error))}`);
}

function ok(message: string, back = BACK): never {
  revalidatePath('/app/convenios');
  redirect(`${back}?msg=${encodeURIComponent(message)}`);
}

// ---------------------------------------------------------------- Operadoras
const insurerSchema = z.object({
  name: z.string().trim().min(2, 'Nome da operadora obrigatório.'),
  legalName: z.string().trim().optional(),
  tradeName: z.string().trim().optional(),
  cnpj: z.string().trim().optional(),
  ansRegistration: z.string().trim().optional(),
  entityType: z.string().trim().min(1),
  category: z.string().trim().optional(),
  segment: z.string().trim().optional(),
  website: z.string().trim().optional(),
  notes: z.string().trim().optional(),
});

export async function createInsurerAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:operadoras', BACK);
  const parsed = insurerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const cnpj = d.cnpj ? digitsOnly(d.cnpj) : null;
  if (cnpj && !isValidCnpj(cnpj)) fail(new ActionError('CNPJ inválido.'));
  if (d.website && !/^https?:\/\//i.test(d.website))
    fail(new ActionError('Informe a URL completa (http:// ou https://).'));

  try {
    await withTenant({ userId: access.user.id, clinicId: access.user.activeClinicId }, async (tx) => {
      const seq = await tx.query<{ next: number }>(
        `select coalesce(max((regexp_match(code, '^OP-(\\d+)$'))[1]::integer), 0) + 1 as next
           from insurers where clinic_id = $1`,
        [access.user.activeClinicId],
      );
      const code = `OP-${String(seq[0]?.next ?? 1).padStart(4, '0')}`;
      await tx.query(
        `insert into insurers
          (clinic_id, code, name, legal_name, trade_name, cnpj, ans_registration,
           entity_type, category, segment, website, notes, status, created_by)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ativo',$13::uuid)`,
        [
          access.user.activeClinicId, code, d.name, clean(d.legalName), clean(d.tradeName),
          cnpj, clean(d.ansRegistration), d.entityType, clean(d.category), clean(d.segment),
          clean(d.website), clean(d.notes), access.user.id,
        ],
      );
    });
    ok('Operadora cadastrada.');
  } catch (error) { fail(error); }
}

export async function updateInsurerAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:operadoras', BACK);
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail(new ActionError('Operadora inválida.'));
  const parsed = insurerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const cnpj = d.cnpj ? digitsOnly(d.cnpj) : null;
  if (cnpj && !isValidCnpj(cnpj)) fail(new ActionError('CNPJ inválido.'));

  try {
    const rows = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `update insurers set
             name=$2, legal_name=$3, trade_name=$4, cnpj=$5, ans_registration=$6,
             entity_type=$7, category=$8, segment=$9, website=$10, notes=$11,
             updated_at=now(), updated_by=$12::uuid
           where id=$1::uuid and deleted_at is null returning id`,
          [
            id, d.name, clean(d.legalName), clean(d.tradeName), cnpj, clean(d.ansRegistration),
            d.entityType, clean(d.category), clean(d.segment), clean(d.website),
            clean(d.notes), access.user.id,
          ],
        ),
    );
    if (!rows.length) fail(new ActionError('Operadora não encontrada.'));
    ok('Operadora atualizada.');
  } catch (error) { fail(error); }
}

export async function setInsurerStatusAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:inativar', BACK);
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!isUuid(id) || !['ativo', 'inativo'].includes(status))
    fail(new ActionError('Dados inválidos.'));
  try {
    const rows = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `update insurers set status=$2, deleted_at = case when $2='inativo' then now() else null end,
             updated_at=now(), updated_by=$3::uuid where id=$1::uuid returning id`,
          [id, status, access.user.id],
        ),
    );
    if (!rows.length) fail(new ActionError('Operadora não encontrada.'));
    ok(status === 'ativo' ? 'Operadora reativada.' : 'Operadora inativada.');
  } catch (error) { fail(error); }
}

const addressSchema = z.object({
  insurerId: z.string().regex(UUID_RE),
  kind: z.string().trim().min(1),
  cep: z.string().trim().optional(),
  street: z.string().trim().optional(),
  number: z.string().trim().optional(),
  complement: z.string().trim().optional(),
  neighborhood: z.string().trim().optional(),
  city: z.string().trim().optional(),
  state: z.string().trim().optional(),
});

export async function createInsurerAddressAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:operadoras', BACK);
  const parsed = addressSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError('Dados de endereço inválidos.'));
  const d = parsed.data;
  const cep = d.cep ? digitsOnly(d.cep) : null;
  if (cep && cep.length !== 8) fail(new ActionError('CEP inválido.'));
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into insurer_addresses
            (clinic_id, insurer_id, kind, cep, street, number, complement, neighborhood, city, state, created_by)
           values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11::uuid)`,
          [
            access.user.activeClinicId, d.insurerId, d.kind, cep, clean(d.street), clean(d.number),
            clean(d.complement), clean(d.neighborhood), clean(d.city), clean(d.state), access.user.id,
          ],
        ),
    );
    ok('Endereço adicionado.', `${BACK}/operadoras/${d.insurerId}`);
  } catch (error) { fail(error, `${BACK}/operadoras/${d.insurerId}`); }
}

const contactSchema = z.object({
  insurerId: z.string().regex(UUID_RE),
  name: z.string().trim().min(2, 'Nome do contato obrigatório.'),
  department: z.string().trim().optional(),
  role: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  whatsapp: z.string().trim().optional(),
  email: z.string().trim().email('E-mail inválido.').optional().or(z.literal('')),
  extension: z.string().trim().optional(),
  isPrimary: z.string().optional(),
  notes: z.string().trim().optional(),
});

export async function createInsurerContactAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:operadoras', BACK);
  const parsed = contactSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into insurer_contacts
            (clinic_id, insurer_id, name, department, role, phone, whatsapp, email, extension, is_primary, notes, created_by)
           values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::uuid)`,
          [
            access.user.activeClinicId, d.insurerId, d.name, clean(d.department), clean(d.role),
            clean(d.phone), clean(d.whatsapp), clean(d.email), clean(d.extension),
            d.isPrimary === 'on' || d.isPrimary === 'true', clean(d.notes), access.user.id,
          ],
        ),
    );
    ok('Contato adicionado.', `${BACK}/operadoras/${d.insurerId}`);
  } catch (error) { fail(error, `${BACK}/operadoras/${d.insurerId}`); }
}

// ------------------------------------------------------------------ Contratos
const contractSchema = z.object({
  insurerId: z.string().regex(UUID_RE, 'Operadora inválida.'),
  unitId: z.string().optional(),
  number: z.string().trim().min(1, 'Número do contrato obrigatório.'),
  signedAt: z.string().optional(),
  startDate: z.string().min(1, 'Início da vigência obrigatório.'),
  endDate: z.string().optional(),
  contractType: z.string().optional(),
  paymentTermDays: z.string().optional(),
  billingPeriodicity: z.string().optional(),
  adjustmentIndex: z.string().optional(),
  adjustmentBaseDate: z.string().optional(),
  adjustmentPercent: z.string().optional(),
  notes: z.string().optional(),
});

export async function createContractAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:contratos', BACK);
  const parsed = contractSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const start = isoDate(d.startDate, true)!;
  const end = isoDate(d.endDate);
  if (end && end < start) fail(new ActionError('Término da vigência anterior ao início.'));
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into insurance_contracts
            (clinic_id, insurer_id, unit_id, number, status, signed_at, start_date, end_date,
             contract_type, payment_term_days, billing_periodicity, adjustment_index,
             adjustment_base_date, adjustment_percent, notes, created_by)
           values ($1,$2::uuid,$3::uuid,$4,'elaboracao',$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::uuid)`,
          [
            access.user.activeClinicId, d.insurerId, clean(d.unitId), d.number,
            isoDate(d.signedAt), start, end, clean(d.contractType),
            Number(d.paymentTermDays) || 30, clean(d.billingPeriodicity) || 'mensal',
            clean(d.adjustmentIndex), isoDate(d.adjustmentBaseDate),
            parsePercent(d.adjustmentPercent), clean(d.notes), access.user.id,
          ],
        ),
    );
    ok('Contrato cadastrado.', `${BACK}/contratos`);
  } catch (error) { fail(error, `${BACK}/contratos`); }
}

export async function setContractStatusAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:contratos', BACK);
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  const allowed = ['elaboracao', 'aguardando_assinatura', 'ativo', 'suspenso', 'renovacao', 'encerrado', 'cancelado'];
  if (!isUuid(id) || !allowed.includes(status)) fail(new ActionError('Dados inválidos.'));
  try {
    const rows = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `update insurance_contracts set status=$2, updated_at=now(), updated_by=$3::uuid
            where id=$1::uuid and deleted_at is null returning id`,
          [id, status, access.user.id],
        ),
    );
    if (!rows.length) fail(new ActionError('Contrato não encontrado.'));
    ok('Status do contrato atualizado.', `${BACK}/contratos`);
  } catch (error) { fail(error, `${BACK}/contratos`); }
}

// --------------------------------------------------------------------- Planos
const planSchema = z.object({
  insurerId: z.string().regex(UUID_RE, 'Operadora inválida.'),
  name: z.string().trim().min(2, 'Nome do plano obrigatório.'),
  code: z.string().trim().min(1, 'Código na operadora obrigatório.'),
  ansProductRegistration: z.string().optional(),
  contractingType: z.string().optional(),
  segmentation: z.string().optional(),
  geographicCoverage: z.string().optional(),
  accommodation: z.string().optional(),
  hasCoparticipation: z.string().optional(),
  coparticipationValue: z.string().optional(),
  coparticipationPercent: z.string().optional(),
  graceRules: z.string().optional(),
  specialties: z.string().optional(),
  commercializationStart: z.string().optional(),
  notes: z.string().optional(),
});

export async function createPlanAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:planos', BACK);
  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const hasCop = d.hasCoparticipation === 'on' || d.hasCoparticipation === 'true';
  if (hasCop && !d.coparticipationValue && !d.coparticipationPercent)
    fail(new ActionError('Informe o valor ou percentual de coparticipação.'));
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into insurance_plans
            (clinic_id, insurer_id, name, code, ans_product_registration, contracting_type,
             segmentation, geographic_coverage, accommodation, has_coparticipation,
             coparticipation_value, coparticipation_percent, grace_rules, specialties,
             commercialization_start, notes, created_by)
           values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::text[],$15,$16,$17::uuid)`,
          [
            access.user.activeClinicId, d.insurerId, d.name, d.code,
            clean(d.ansProductRegistration), clean(d.contractingType) || 'coletivo_empresarial',
            clean(d.segmentation) || 'ambulatorial', clean(d.geographicCoverage),
            clean(d.accommodation), hasCop,
            hasCop && d.coparticipationValue ? parseMoney(d.coparticipationValue) : null,
            hasCop && d.coparticipationPercent ? parsePercent(d.coparticipationPercent) : null,
            clean(d.graceRules),
            (d.specialties ?? '').split(',').map((s) => s.trim()).filter(Boolean),
            isoDate(d.commercializationStart), clean(d.notes), access.user.id,
          ],
        ),
    );
    ok('Plano cadastrado.', `${BACK}/planos`);
  } catch (error) { fail(error, `${BACK}/planos`); }
}

export async function setPlanStatusAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:planos', BACK);
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!isUuid(id) || !['ativo', 'inativo'].includes(status)) fail(new ActionError('Dados inválidos.'));
  try {
    const rows = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `update insurance_plans set status=$2, deleted_at=case when $2='inativo' then now() else null end,
             updated_at=now(), updated_by=$3::uuid where id=$1::uuid returning id`,
          [id, status, access.user.id],
        ),
    );
    if (!rows.length) fail(new ActionError('Plano não encontrado.'));
    ok(status === 'ativo' ? 'Plano reativado.' : 'Plano inativado.', `${BACK}/planos`);
  } catch (error) { fail(error, `${BACK}/planos`); }
}

// ----------------------------------------------------------------- Coberturas
const coverageSchema = z.object({
  insurerId: z.string().regex(UUID_RE, 'Operadora inválida.'),
  planId: z.string().regex(UUID_RE, 'Plano inválido.'),
  contractId: z.string().optional(),
  tussCode: z.string().trim().optional(),
  description: z.string().trim().min(2, 'Descrição obrigatória.'),
  specialty: z.string().trim().optional(),
  attendanceType: z.string().trim().optional(),
  coverage: z.string().optional(),
  requiresAuthorization: z.string().optional(),
  requiresAudit: z.string().optional(),
  usageLimit: z.string().optional(),
  gracePeriodDays: z.string().optional(),
  validFrom: z.string().optional(),
  validUntil: z.string().optional(),
  notes: z.string().optional(),
});

export async function createCoverageAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:coberturas', BACK);
  const parsed = coverageSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const from = isoDate(d.validFrom);
  const until = isoDate(d.validUntil);
  if (from && until && until < from) fail(new ActionError('Vigência inconsistente.'));
  const tuss = clean(d.tussCode);
  if (tuss && !/^\d+$/.test(tuss)) fail(new ActionError('Código TUSS deve conter apenas números.'));
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into plan_coverages
            (clinic_id, insurer_id, contract_id, plan_id, tuss_code, description,
             specialty, attendance_type, coverage, requires_authorization, requires_audit,
             usage_limit, grace_period_days, valid_from, valid_until, notes, created_by)
           values ($1,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::uuid)`,
          [
            access.user.activeClinicId, d.insurerId, clean(d.contractId), d.planId, tuss,
            d.description, clean(d.specialty), clean(d.attendanceType),
            clean(d.coverage) || 'coberto', d.requiresAuthorization === 'on',
            d.requiresAudit === 'on', d.usageLimit ? Number(d.usageLimit) : null,
            d.gracePeriodDays ? Number(d.gracePeriodDays) : null, from, until,
            clean(d.notes), access.user.id,
          ],
        ),
    );
    ok('Cobertura cadastrada.', `${BACK}/coberturas`);
  } catch (error) { fail(error, `${BACK}/coberturas`); }
}

// -------------------------------------------------------------- Tabelas/preços
const priceTableSchema = z.object({
  insurerId: z.string().regex(UUID_RE, 'Operadora inválida.'),
  contractId: z.string().optional(),
  planId: z.string().optional(),
  name: z.string().trim().min(2, 'Nome da tabela obrigatório.'),
  version: z.string().trim().optional(),
  validFrom: z.string().min(1, 'Início da vigência obrigatório.'),
  validUntil: z.string().optional(),
  notes: z.string().optional(),
});

export async function createPriceTableAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:tabelas_precos', BACK);
  const parsed = priceTableSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const from = isoDate(d.validFrom, true)!;
  const until = isoDate(d.validUntil);
  if (until && until < from) fail(new ActionError('Vigência inconsistente.'));
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into price_tables
            (clinic_id, insurer_id, contract_id, plan_id, name, version, valid_from, valid_until, notes, created_by)
           values ($1,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7,$8,$9,$10::uuid)`,
          [
            access.user.activeClinicId, d.insurerId, clean(d.contractId), clean(d.planId),
            d.name, clean(d.version) || '1', from, until, clean(d.notes), access.user.id,
          ],
        ),
    );
    ok('Tabela de preços criada.', `${BACK}/tabelas`);
  } catch (error) { fail(error, `${BACK}/tabelas`); }
}

const priceItemSchema = z.object({
  tableId: z.string().regex(UUID_RE, 'Tabela inválida.'),
  tussCode: z.string().trim().optional(),
  procedure: z.string().trim().min(2, 'Procedimento obrigatório.'),
  referenceAmount: z.string().trim().optional(),
  contractedAmount: z.string().trim().optional(),
  adjustmentPercent: z.string().optional(),
  validFrom: z.string().optional(),
  validUntil: z.string().optional(),
});

export async function createPriceItemAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:tabelas_precos', BACK);
  const parsed = priceItemSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const tuss = clean(d.tussCode);
  if (tuss && !/^\d+$/.test(tuss)) fail(new ActionError('Código TUSS inválido.'));
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into price_items
            (clinic_id, table_id, tuss_code, procedure, reference_amount, contracted_amount,
             adjustment_percent, valid_from, valid_until, created_by)
           values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10::uuid)`,
          [
            access.user.activeClinicId, d.tableId, tuss, d.procedure,
            parseMoney(d.referenceAmount ?? '0'), parseMoney(d.contractedAmount ?? '0'),
            parsePercent(d.adjustmentPercent ?? '0'), isoDate(d.validFrom), isoDate(d.validUntil),
            access.user.id,
          ],
        ),
    );
    ok('Item adicionado à tabela.', `${BACK}/tabelas/${d.tableId}`);
  } catch (error) { fail(error, `${BACK}/tabelas/${d.tableId}`); }
}

// ------------------------------------------------------------- Autorizações
const authRuleSchema = z.object({
  insurerId: z.string().regex(UUID_RE, 'Operadora inválida.'),
  contractId: z.string().optional(),
  planId: z.string().optional(),
  coverageId: z.string().optional(),
  requiresAuthorization: z.string().optional(),
  guideType: z.string().trim().optional(),
  validityDays: z.string().optional(),
  usageLimit: z.string().optional(),
  requiredDocuments: z.string().optional(),
  notes: z.string().optional(),
});

export async function createAuthorizationRuleAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:autorizacoes', BACK);
  const parsed = authRuleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into authorization_rules
            (clinic_id, insurer_id, contract_id, plan_id, coverage_id,
             requires_authorization, guide_type, validity_days, usage_limit,
             required_documents, notes, created_by)
           values ($1,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6,$7,$8,$9,$10::text[],$11,$12::uuid)`,
          [
            access.user.activeClinicId, d.insurerId, clean(d.contractId), clean(d.planId),
            clean(d.coverageId), d.requiresAuthorization !== 'false', clean(d.guideType),
            d.validityDays ? Number(d.validityDays) : null,
            d.usageLimit ? Number(d.usageLimit) : null,
            (d.requiredDocuments ?? '').split(',').map((s) => s.trim()).filter(Boolean),
            clean(d.notes), access.user.id,
          ],
        ),
    );
    ok('Regra de autorização cadastrada.', `${BACK}/autorizacoes`);
  } catch (error) { fail(error, `${BACK}/autorizacoes`); }
}

const authorizationSchema = z.object({
  insurerId: z.string().regex(UUID_RE, 'Operadora inválida.'),
  patientInsuranceId: z.string().optional(),
  contractId: z.string().optional(),
  planId: z.string().optional(),
  coverageId: z.string().optional(),
  appointmentId: z.string().optional(),
  guideNumber: z.string().trim().min(1, 'Número da guia obrigatório.'),
  tussCode: z.string().trim().optional(),
  procedure: z.string().trim().optional(),
  validUntil: z.string().optional(),
  notes: z.string().optional(),
});

export async function requestAuthorizationAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:autorizacoes', BACK);
  const parsed = authorizationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into insurance_authorizations
            (clinic_id, patient_insurance_id, insurer_id, contract_id, plan_id, coverage_id,
             appointment_id, guide_number, tuss_code, procedure, status, valid_until, notes, created_by)
           values ($1,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::uuid,$7::uuid,$8,$9,$10,
                   'solicitada',$11,$12,$13::uuid)`,
          [
            access.user.activeClinicId, clean(d.patientInsuranceId), d.insurerId,
            clean(d.contractId), clean(d.planId), clean(d.coverageId), clean(d.appointmentId),
            d.guideNumber, clean(d.tussCode), clean(d.procedure), isoDate(d.validUntil),
            clean(d.notes), access.user.id,
          ],
        ),
    );
    ok('Autorização solicitada.', `${BACK}/autorizacoes`);
  } catch (error) { fail(error, `${BACK}/autorizacoes`); }
}

export async function setAuthorizationStatusAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:autorizacoes', BACK);
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  const number = String(formData.get('authorizationNumber') ?? '').trim();
  const password = String(formData.get('password') ?? '').trim();
  const allowed = ['solicitada', 'aguardando_analise', 'autorizada', 'parcialmente_autorizada', 'negada', 'expirada', 'cancelada'];
  if (!isUuid(id) || !allowed.includes(status)) fail(new ActionError('Dados inválidos.'));
  try {
    const rows = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `update insurance_authorizations set
             status=$2,
             authorization_number=coalesce(nullif($3,''), authorization_number),
             password=coalesce(nullif($4,''), password),
             updated_at=now(), updated_by=$5::uuid
           where id=$1::uuid returning id`,
          [id, status, number, password, access.user.id],
        ),
    );
    if (!rows.length) fail(new ActionError('Autorização não encontrada.'));
    ok('Autorização atualizada.', `${BACK}/autorizacoes`);
  } catch (error) { fail(error, `${BACK}/autorizacoes`); }
}

// ---------------------------------------------------------- Vínculo paciente
const patientInsuranceSchema = z.object({
  patientId: z.string().regex(UUID_RE, 'Paciente inválido.'),
  insurerId: z.string().regex(UUID_RE, 'Operadora inválida.'),
  planId: z.string().optional(),
  cardNumber: z.string().trim().optional(),
  beneficiaryCode: z.string().trim().optional(),
  holderType: z.string().optional(),
  holderName: z.string().trim().optional(),
  holderCpf: z.string().trim().optional(),
  relationship: z.string().trim().optional(),
  adhesionDate: z.string().optional(),
  expiryDate: z.string().optional(),
  isPrimary: z.string().optional(),
});

export async function createPatientInsuranceAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:operadoras', BACK);
  const parsed = patientInsuranceSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) fail(new ActionError(parsed.error.issues[0]?.message ?? 'Dados inválidos.'));
  const d = parsed.data;
  const holderCpf = d.holderCpf ? normalizeCpf(d.holderCpf) : { cpf: null, invalid: false };
  if (holderCpf.invalid) fail(new ActionError('CPF do titular inválido.'));
  const adhesion = isoDate(d.adhesionDate);
  const expiry = isoDate(d.expiryDate);
  if (adhesion && expiry && expiry < adhesion) fail(new ActionError('Validade anterior à adesão.'));
  const primary = d.isPrimary === 'on' || d.isPrimary === 'true';

  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      async (tx) => {
        if (primary) {
          await tx.query(
            `update patient_insurance set is_primary=false, updated_at=now()
              where patient_id=$1::uuid and is_primary and deleted_at is null`,
            [d.patientId],
          );
        }
        await tx.query(
          `insert into patient_insurance
            (clinic_id, patient_id, insurer_id, plan_id, card_number, beneficiary_code,
             holder_type, holder_name, holder_cpf, relationship, adhesion_date, expiry_date,
             is_primary, status, created_by)
           values ($1,$2::uuid,$3::uuid,$4::uuid,$5,$6,$7,$8,$9,$10,$11,$12,$13,'ativo',$14::uuid)`,
          [
            access.user.activeClinicId, d.patientId, d.insurerId, clean(d.planId),
            clean(d.cardNumber), clean(d.beneficiaryCode),
            clean(d.holderType) || 'titular', clean(d.holderName), holderCpf.cpf,
            clean(d.relationship), adhesion, expiry, primary, access.user.id,
          ],
        );
      },
    );
    ok('Convênio vinculado ao paciente.', `${BACK}/pacientes`);
  } catch (error) { fail(error, `${BACK}/pacientes`); }
}

export async function setPatientInsuranceStatusAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:operadoras', BACK);
  const id = String(formData.get('id') ?? '');
  const status = String(formData.get('status') ?? '');
  if (!isUuid(id) || !['ativo', 'inativo', 'suspenso', 'expirado'].includes(status))
    fail(new ActionError('Dados inválidos.'));
  try {
    const rows = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `update patient_insurance set status=$2,
             deleted_at=case when $2='inativo' then now() else null end,
             updated_at=now(), updated_by=$3::uuid where id=$1::uuid returning id`,
          [id, status, access.user.id],
        ),
    );
    if (!rows.length) fail(new ActionError('Vínculo não encontrado.'));
    ok('Vínculo atualizado.', `${BACK}/pacientes`);
  } catch (error) { fail(error, `${BACK}/pacientes`); }
}

// ------------------------------------------------------------------ Documentos
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;

export async function uploadInsurerDocumentAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:documentos', BACK);
  const insurerId = String(formData.get('insurerId') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  const category = String(formData.get('category') ?? 'outro').trim();
  const issuedAt = isoDate(formData.get('issuedAt'));
  const expiresAt = isoDate(formData.get('expiresAt'));
  const file = formData.get('file');
  if (!isUuid(insurerId)) fail(new ActionError('Operadora inválida.'));
  if (!name) fail(new ActionError('Nome do documento obrigatório.'));
  if (!(file instanceof File) || file.size === 0) fail(new ActionError('Arquivo obrigatório.'));
  if (file.size > MAX_DOCUMENT_BYTES) fail(new ActionError('Arquivo excede 8 MB.'));

  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) =>
        tx.query(
          `insert into insurer_documents
            (clinic_id, insurer_id, name, category, file_name, mime_type, content,
             issued_at, expires_at, created_by)
           values ($1,$2::uuid,$3,$4,$5,$6,$7,$8,$9,$10::uuid)`,
          [
            access.user.activeClinicId, insurerId, name, category,
            file.name.slice(0, 255), file.type || 'application/octet-stream',
            bytes, issuedAt, expiresAt, access.user.id,
          ],
        ),
    );
    ok('Documento armazenado.', `${BACK}/documentos`);
  } catch (error) { fail(error, `${BACK}/documentos`); }
}

export async function deleteInsurerDocumentAction(formData: FormData) {
  const access = await guardAction('convenios', 'convenios:documentos', BACK);
  const id = String(formData.get('id') ?? '');
  if (!isUuid(id)) fail(new ActionError('Documento inválido.'));
  try {
    const rows = await withTenant(
      { userId: access.user.id, clinicId: access.user.activeClinicId },
      (tx) => tx.query(`delete from insurer_documents where id=$1::uuid returning id`, [id]),
    );
    if (!rows.length) fail(new ActionError('Documento não encontrado.'));
    ok('Documento excluído.', `${BACK}/documentos`);
  } catch (error) { fail(error, `${BACK}/documentos`); }
}
