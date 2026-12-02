import 'server-only';

import { withTenant } from '@/lib/db';
import type { ChamadorCtx } from '@/lib/clinic/chamador';

/** Idioma do catálogo. Código BCP-47. */
export interface ChamadorLanguage {
  code: string;
  name: string;
  english_name: string | null;
  active: boolean;
  built_in: boolean;
}

export interface ChamadorTranslation {
  id: string;
  clinic_id: string | null;
  language_code: string;
  key: string;
  value: string;
}

export async function listLanguages(
  ctx: ChamadorCtx,
  activeOnly = false,
): Promise<ChamadorLanguage[]> {
  return withTenant(ctx, (tx) =>
    tx.query<ChamadorLanguage>(
      `select code, name, english_name, active, built_in
         from queue_languages
        where ($1 = false or active)
        order by built_in desc, name`,
      [activeOnly],
    ),
  );
}

export async function listTranslations(
  ctx: ChamadorCtx,
  filters: { languageCode?: string; q?: string } = {},
): Promise<ChamadorTranslation[]> {
  const where = ['(clinic_id = $1 or clinic_id is null)'];
  const params: unknown[] = [ctx.clinicId];
  if (filters.languageCode) {
    params.push(filters.languageCode);
    where.push(`language_code = $${params.length}`);
  }
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(`(key ilike $${params.length} or value ilike $${params.length})`);
  }
  params.push(200);
  return withTenant(ctx, (tx) =>
    tx.query<ChamadorTranslation>(
      `select id, clinic_id::text as clinic_id, language_code, key, value
         from queue_translations
        where ${where.join(' and ')}
        order by language_code, key
        limit $${params.length}`,
      params,
    ),
  );
}

/** Idioma efetivo: preferência do paciente → unidade → clínica → pt-BR. */
export async function resolveLanguage(
  ctx: ChamadorCtx,
  patientId: string,
  unitId?: string | null,
): Promise<string> {
  const rows = await withTenant(ctx, (tx) =>
    tx.query<{ code: string }>(
      `select app_chamador_resolve_language($2::uuid,$3::uuid,$1::uuid) as code`,
      [ctx.clinicId, patientId, unitId ?? null],
    ),
  );
  return rows[0]?.code ?? 'pt-BR';
}

/** Tradução centralizada; substitui marcadores {chave} quando informados. */
export async function translateText(
  ctx: ChamadorCtx,
  languageCode: string,
  key: string,
  vars: Record<string, string> = {},
): Promise<string> {
  const rows = await withTenant(ctx, (tx) =>
    tx.query<{ value: string }>(
      `select app_chamador_translate($1::uuid,$2,$3) as value`,
      [ctx.clinicId, languageCode, key],
    ),
  );
  let value = rows[0]?.value ?? '';
  for (const [name, replacement] of Object.entries(vars)) {
    value = value.replaceAll(`{${name}}`, replacement);
  }
  return value;
}

/** Senha formatada para leitura por voz no idioma informado. */
export async function speakableTicket(
  ctx: ChamadorCtx,
  ticket: string,
  languageCode: string,
  pronunciationOverride?: string | null,
): Promise<string> {
  const rows = await withTenant(ctx, (tx) =>
    tx.query<{ value: string }>(
      `select app_chamador_speak_ticket($1,$2,$3) as value`,
      [ticket, languageCode, pronunciationOverride ?? null],
    ),
  );
  return rows[0]?.value ?? ticket;
}
