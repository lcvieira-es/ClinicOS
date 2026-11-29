import 'server-only';

import { withTenant } from '@/lib/db';

interface Ctx {
  userId: string;
  clinicId: string;
}

export interface InsurerItem {
  id: string;
  code: string;
  name: string;
  legal_name: string | null;
  trade_name: string | null;
  cnpj: string | null;
  ans_registration: string | null;
  entity_type: string;
  category: string | null;
  segment: string | null;
  website: string | null;
  status: string;
  provider_id: string | null;
  created_at: string;
}

export interface Option {
  id: string;
  name: string;
}

export async function listInsurers(
  ctx: Ctx,
  filters: { q?: string; status?: string } = {},
): Promise<InsurerItem[]> {
  const where: string[] = ['deleted_at is null'];
  const params: unknown[] = [];
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(`(name ilike $${params.length} or code ilike $${params.length} or cnpj ilike $${params.length})`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  return withTenant(ctx, (tx) =>
    tx.query<InsurerItem>(
      `select id, code, name, legal_name, trade_name, cnpj, ans_registration,
              entity_type, category, segment, website, status, provider_id,
              created_at::text as created_at
         from insurers where ${where.join(' and ')}
        order by name limit 300`,
      params,
    ),
  );
}

export async function getInsurer(ctx: Ctx, id: string): Promise<InsurerItem | null> {
  const rows = await withTenant(ctx, (tx) =>
    tx.query<InsurerItem>(
      `select id, code, name, legal_name, trade_name, cnpj, ans_registration,
              entity_type, category, segment, website, logo_url, status,
              provider_id, notes, created_at::text as created_at
         from insurers where id = $1::uuid and deleted_at is null`,
      [id],
    ),
  );
  return rows[0] ?? null;
}

export async function listInsurerAddresses(ctx: Ctx, insurerId: string) {
  return withTenant(ctx, (tx) =>
    tx.query(
      `select id, kind, cep, street, number, complement, neighborhood, city, state, country
         from insurer_addresses where insurer_id = $1::uuid order by kind, created_at`,
      [insurerId],
    ),
  );
}

export async function listInsurerContacts(ctx: Ctx, insurerId: string) {
  return withTenant(ctx, (tx) =>
    tx.query(
      `select id, name, department, role, phone, whatsapp, email, extension, is_primary, notes
         from insurer_contacts where insurer_id = $1::uuid order by is_primary desc, name`,
      [insurerId],
    ),
  );
}

export async function listInsurerDocuments(ctx: Ctx, insurerId: string) {
  return withTenant(ctx, (tx) =>
    tx.query(
      `select id, name, category, file_name, mime_type, issued_at::text as issued_at,
              expires_at::text as expires_at, version, notes,
              created_at::text as created_at,
              (content is not null) as has_content
         from insurer_documents where insurer_id = $1::uuid order by created_at desc`,
      [insurerId],
    ),
  );
}

export interface ContractItem {
  id: string;
  number: string;
  insurer_id: string;
  insurer_name: string;
  unit_id: string | null;
  status: string;
  signed_at: string | null;
  start_date: string;
  end_date: string | null;
  payment_term_days: number;
  billing_periodicity: string;
  adjustment_percent: string;
  notes: string | null;
}

export async function listContracts(
  ctx: Ctx,
  filters: { q?: string; status?: string } = {},
): Promise<ContractItem[]> {
  const where: string[] = ['c.deleted_at is null'];
  const params: unknown[] = [];
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(`(c.number ilike $${params.length} or i.name ilike $${params.length})`);
  }
  if (filters.status) {
    params.push(filters.status);
    where.push(`c.status = $${params.length}`);
  }
  return withTenant(ctx, (tx) =>
    tx.query<ContractItem>(
      `select c.id, c.number, c.insurer_id, i.name as insurer_name,
              c.unit_id, c.status, c.signed_at::text as signed_at,
              c.start_date::text as start_date, c.end_date::text as end_date,
              c.payment_term_days, c.billing_periodicity,
              c.adjustment_percent::text as adjustment_percent, c.notes
         from insurance_contracts c join insurers i on i.id = c.insurer_id
        where ${where.join(' and ')}
        order by c.start_date desc limit 300`,
      params,
    ),
  );
}

export async function getContract(ctx: Ctx, id: string) {
  const rows = await withTenant(ctx, (tx) =>
    tx.query(
      `select id, insurer_id, unit_id, number, status,
              signed_at::text as signed_at, start_date::text as start_date,
              end_date::text as end_date, contract_type, payment_term_days,
              billing_periodicity, adjustment_index,
              adjustment_base_date::text as adjustment_base_date,
              adjustment_percent::text as adjustment_percent,
              owner_user_id, document_id, notes
         from insurance_contracts where id = $1::uuid and deleted_at is null`,
      [id],
    ),
  );
  return rows[0] ?? null;
}

export interface PlanItem {
  id: string;
  name: string;
  code: string;
  insurer_id: string;
  insurer_name: string;
  contracting_type: string;
  segmentation: string;
  status: string;
  has_coparticipation: boolean;
}

export async function listPlans(
  ctx: Ctx,
  filters: { q?: string; insurerId?: string } = {},
): Promise<PlanItem[]> {
  const where: string[] = ['p.deleted_at is null'];
  const params: unknown[] = [];
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(`(p.name ilike $${params.length} or p.code ilike $${params.length})`);
  }
  if (filters.insurerId) {
    params.push(filters.insurerId);
    where.push(`p.insurer_id = $${params.length}::uuid`);
  }
  return withTenant(ctx, (tx) =>
    tx.query<PlanItem>(
      `select p.id, p.name, p.code, p.insurer_id, i.name as insurer_name,
              p.contracting_type, p.segmentation, p.status, p.has_coparticipation
         from insurance_plans p join insurers i on i.id = p.insurer_id
        where ${where.join(' and ')} order by p.name limit 300`,
      params,
    ),
  );
}

export async function listInsurerOptions(ctx: Ctx, activeOnly = true): Promise<Option[]> {
  return withTenant(ctx, (tx) =>
    tx.query<Option>(
      `select id, name from insurers
        where deleted_at is null ${activeOnly ? "and status = 'ativo'" : ''}
        order by name`,
    ),
  );
}

export async function listPlanOptions(ctx: Ctx, insurerId?: string): Promise<Option[]> {
  return withTenant(ctx, (tx) =>
    tx.query<Option>(
      `select id, name from insurance_plans
        where deleted_at is null and status = 'ativo'
          and ($1::uuid is null or insurer_id = $1::uuid)
        order by name`,
      [insurerId ?? null],
    ),
  );
}

export async function listUnitOptions(ctx: Ctx): Promise<Option[]> {
  return withTenant(ctx, (tx) =>
    tx.query<Option>(
      `select id, name from clinic_units where clinic_id = $1 order by name`,
      [ctx.clinicId],
    ),
  );
}

export interface CoverageItem {
  id: string;
  tuss_code: string | null;
  description: string;
  specialty: string | null;
  coverage: string;
  requires_authorization: boolean;
  requires_audit: boolean;
  plan_name: string;
  insurer_name: string;
  status: string;
}

export async function listCoverages(
  ctx: Ctx,
  filters: { q?: string; planId?: string } = {},
): Promise<CoverageItem[]> {
  const where: string[] = ['co.deleted_at is null'];
  const params: unknown[] = [];
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(`(co.description ilike $${params.length} or co.tuss_code ilike $${params.length})`);
  }
  if (filters.planId) {
    params.push(filters.planId);
    where.push(`co.plan_id = $${params.length}::uuid`);
  }
  return withTenant(ctx, (tx) =>
    tx.query<CoverageItem>(
      `select co.id, co.tuss_code, co.description, co.specialty, co.coverage,
              co.requires_authorization, co.requires_audit, co.status,
              p.name as plan_name, i.name as insurer_name
         from plan_coverages co
         join insurance_plans p on p.id = co.plan_id
         join insurers i on i.id = co.insurer_id
        where ${where.join(' and ')} order by co.description limit 300`,
      params,
    ),
  );
}

export interface PriceTableItem {
  id: string;
  name: string;
  version: string;
  insurer_name: string;
  plan_name: string | null;
  status: string;
  valid_from: string;
  valid_until: string | null;
  item_count: string;
}

export async function listPriceTables(ctx: Ctx): Promise<PriceTableItem[]> {
  return withTenant(ctx, (tx) =>
    tx.query<PriceTableItem>(
      `select t.id, t.name, t.version, t.status,
              t.valid_from::text as valid_from, t.valid_until::text as valid_until,
              i.name as insurer_name, p.name as plan_name,
              (select count(*) from price_items it where it.table_id = t.id)::text as item_count
         from price_tables t
         join insurers i on i.id = t.insurer_id
         left join insurance_plans p on p.id = t.plan_id
        where t.deleted_at is null order by t.valid_from desc limit 300`,
    ),
  );
}

export async function listPriceItems(ctx: Ctx, tableId: string) {
  return withTenant(ctx, (tx) =>
    tx.query(
      `select id, tuss_code, procedure,
              reference_amount::text as reference_amount,
              contracted_amount::text as contracted_amount,
              adjustment_percent::text as adjustment_percent,
              valid_from::text as valid_from, valid_until::text as valid_until, status
         from price_items where table_id = $1::uuid
        order by procedure limit 500`,
      [tableId],
    ),
  );
}

export interface AuthRuleItem {
  id: string;
  insurer_name: string;
  plan_name: string | null;
  guide_type: string | null;
  requires_authorization: boolean;
  validity_days: number | null;
  usage_limit: number | null;
}

export async function listAuthorizationRules(ctx: Ctx): Promise<AuthRuleItem[]> {
  return withTenant(ctx, (tx) =>
    tx.query<AuthRuleItem>(
      `select r.id, r.guide_type, r.requires_authorization, r.validity_days, r.usage_limit,
              i.name as insurer_name, p.name as plan_name
         from authorization_rules r
         join insurers i on i.id = r.insurer_id
         left join insurance_plans p on p.id = r.plan_id
        where r.deleted_at is null order by i.name, p.name limit 300`,
    ),
  );
}

export interface AuthorizationItem {
  id: string;
  guide_number: string;
  status: string;
  insurer_name: string;
  procedure: string | null;
  tuss_code: string | null;
  authorization_number: string | null;
  valid_until: string | null;
  created_at: string;
}

export async function listAuthorizations(ctx: Ctx): Promise<AuthorizationItem[]> {
  return withTenant(ctx, (tx) =>
    tx.query<AuthorizationItem>(
      `select a.id, a.guide_number, a.status, a.procedure, a.tuss_code,
              a.authorization_number, a.valid_until::text as valid_until,
              a.created_at::text as created_at, i.name as insurer_name
         from insurance_authorizations a join insurers i on i.id = a.insurer_id
        order by a.created_at desc limit 300`,
    ),
  );
}

export async function listPatientInsurances(ctx: Ctx, patientId?: string) {
  return withTenant(ctx, (tx) =>
    tx.query(
      `select pi.id, pi.patient_id, p.full_name as patient_name, pi.insurer_id,
              i.name as insurer_name, pi.plan_id, pl.name as plan_name,
              pi.card_number, pi.holder_type, pi.status, pi.is_primary,
              pi.expiry_date::text as expiry_date
         from patient_insurance pi
         join patients p on p.id = pi.patient_id
         join insurers i on i.id = pi.insurer_id
         left join insurance_plans pl on pl.id = pi.plan_id
        where pi.deleted_at is null
          and ($1::uuid is null or pi.patient_id = $1::uuid)
        order by p.full_name limit 300`,
      [patientId ?? null],
    ),
  );
}

export interface DashboardData {
  insurers: string;
  insurersActive: string;
  insurersInactive: string;
  plans: string;
  plansActive: string;
  contractsActive: string;
  contractsExpiring: string;
  contractsEnded: string;
  coverages: string;
  coveragesAuth: string;
  priceItems: string;
  authorizations: string;
  claims: string;
  claimsPresented: string;
  claimsApproved: string;
}

export async function getDashboard(ctx: Ctx): Promise<DashboardData> {
  return withTenant(ctx, async (tx) => {
    const q = async <T>(sql: string): Promise<T> => (await tx.query<T>(sql))[0];
    const [insurers, plans, contracts, coverages, prices, auths, claims] = await Promise.all([
      q<DashboardData>(
        `select (select count(*) from insurers where deleted_at is null)::text as "insurers",
                (select count(*) from insurers where deleted_at is null and status='ativo')::text as "insurersActive",
                (select count(*) from insurers where deleted_at is null and status='inativo')::text as "insurersInactive"`,
      ),
      q<DashboardData>(
        `select (select count(*) from insurance_plans where deleted_at is null)::text as "plans",
                (select count(*) from insurance_plans where deleted_at is null and status='ativo')::text as "plansActive"`,
      ),
      q<DashboardData>(
        `select (select count(*) from insurance_contracts where deleted_at is null and status='ativo')::text as "contractsActive",
                (select count(*) from insurance_contracts where deleted_at is null and status='ativo' and end_date is not null and end_date <= current_date + interval '30 days')::text as "contractsExpiring",
                (select count(*) from insurance_contracts where deleted_at is null and status in ('encerrado','cancelado'))::text as "contractsEnded"`,
      ),
      q<DashboardData>(
        `select (select count(*) from plan_coverages where deleted_at is null and status='ativo')::text as "coverages",
                (select count(*) from plan_coverages where deleted_at is null and status='ativo' and requires_authorization)::text as "coveragesAuth"`,
      ),
      q<DashboardData>(
        `select (select count(*) from price_items where status='ativo')::text as "priceItems"`,
      ),
      q<DashboardData>(
        `select (select count(*) from insurance_authorizations)::text as "authorizations"`,
      ),
      q<DashboardData>(
        `select (select count(*) from insurance_claims)::text as "claims",
                (select coalesce(sum(presented_amount),0)::text from insurance_claims where status <> 'cancelada') as "claimsPresented",
                (select coalesce(sum(approved_amount),0)::text from insurance_claims where status in ('aprovada','paga')) as "claimsApproved"`,
      ),
    ]);
    return {
      ...insurers, ...plans, ...contracts, ...coverages, ...prices, ...auths, ...claims,
    } as DashboardData;
  });
}

export async function listExpiringContracts(ctx: Ctx) {
  return withTenant(ctx, (tx) =>
    tx.query(
      `select c.id, c.number, c.end_date::text as end_date, i.name as insurer_name
         from insurance_contracts c join insurers i on i.id = c.insurer_id
        where c.deleted_at is null and c.status = 'ativo'
          and c.end_date is not null and c.end_date <= current_date + interval '30 days'
        order by c.end_date limit 20`,
    ),
  );
}

export async function listPendingCoverages(ctx: Ctx) {
  return withTenant(ctx, (tx) =>
    tx.query(
      `select p.id, p.name as plan_name, count(co.id)::text as total,
              count(co.id) filter (where co.tuss_code is null)::text as without_tuss
         from insurance_plans p
         left join plan_coverages co on co.plan_id = p.id and co.deleted_at is null
        where p.deleted_at is null and p.status = 'ativo'
        group by p.id, p.name order by p.name limit 20`,
    ),
  );
}
