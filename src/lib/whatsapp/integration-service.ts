import "server-only";

import { trustedQuery, withTenant } from "@/lib/db";
import { decryptSecret, encryptSecret } from "./crypto";
import type { WhatsAppIntegration } from "./types";

export interface IntegrationSafe {
  id: string;
  clinic_id: string;
  waba_id: string | null;
  phone_number_id: string;
  business_id: string | null;
  display_phone_number: string | null;
  verified_name: string | null;
  token_expires_at: string | null;
  connection_status: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  has_token: boolean;
}

const SAFE_COLS = `
  id, clinic_id::text as clinic_id, waba_id, phone_number_id, business_id,
  display_phone_number, verified_name, token_expires_at::text as token_expires_at,
  connection_status, is_active, created_at::text as created_at, updated_at::text as updated_at,
  (access_token_encrypted is not null and access_token_encrypted <> '') as has_token
`;

export async function listIntegrationsForClinic(userId: string, clinicId: string): Promise<IntegrationSafe[]> {
  return withTenant({ userId, clinicId }, async (tx) => {
    return tx.query<IntegrationSafe>(
      `select ${SAFE_COLS}
         from whatsapp_integrations
        where clinic_id = $1
        order by is_active desc, created_at desc`,
      [clinicId],
    );
  });
}

export async function getActiveIntegrationForClinic(userId: string, clinicId: string): Promise<IntegrationSafe | null> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<IntegrationSafe>(
      `select ${SAFE_COLS}
         from whatsapp_integrations
        where clinic_id = $1 and is_active = true
        order by updated_at desc
        limit 1`,
      [clinicId],
    );
    return rows[0] ?? null;
  });
}

/** Uso interno (webhook/worker): resolve integração por phone_number_id. */
export async function getActiveIntegrationByPhoneNumberId(phoneNumberId: string): Promise<WhatsAppIntegration | null> {
  const rows = await trustedQuery<WhatsAppIntegration>(
    `select id, clinic_id::text as clinic_id, waba_id, phone_number_id, business_id,
            display_phone_number, verified_name, access_token_encrypted,
            token_expires_at::text as token_expires_at, connection_status, is_active
       from whatsapp_integrations
      where phone_number_id = $1 and is_active = true
      limit 1`,
    [phoneNumberId],
  );
  return rows[0] ?? null;
}

/** Uso interno (envio): carrega integração ativa da clínica com token. */
export async function getActiveIntegrationForClinicInternal(clinicId: string): Promise<WhatsAppIntegration | null> {
  const rows = await trustedQuery<WhatsAppIntegration>(
    `select id, clinic_id::text as clinic_id, waba_id, phone_number_id, business_id,
            display_phone_number, verified_name, access_token_encrypted,
            token_expires_at::text as token_expires_at, connection_status, is_active
       from whatsapp_integrations
      where clinic_id = $1::uuid and is_active = true
      order by updated_at desc
      limit 1`,
    [clinicId],
  );
  return rows[0] ?? null;
}

export function decryptIntegrationToken(integration: WhatsAppIntegration): string {
  return decryptSecret(integration.access_token_encrypted);
}

export interface UpsertIntegrationInput {
  clinicId: string;
  wabaId?: string | null;
  phoneNumberId: string;
  businessId?: string | null;
  displayPhoneNumber?: string | null;
  verifiedName?: string | null;
  accessToken?: string | null; // texto puro; será criptografado
  tokenExpiresAt?: string | null;
  connectionStatus?: string;
  isActive?: boolean;
}

export async function upsertIntegrationForClinic(
  userId: string,
  input: UpsertIntegrationInput,
): Promise<IntegrationSafe> {
  const phoneNumberId = input.phoneNumberId.trim();
  if (!phoneNumberId) throw new Error("phone_number_id obrigatorio.");

  // Bloqueia tomada de posse cross-tenant: phone_number_id é globalmente único.
  const owner = await trustedQuery<{ clinic_id: string }>(
    `select clinic_id::text as clinic_id from whatsapp_integrations where phone_number_id = $1 limit 1`,
    [phoneNumberId],
  );
  if (owner[0] && owner[0].clinic_id !== input.clinicId) {
    throw new Error("Este numero WhatsApp ja esta vinculado a outra clinica.");
  }

  return withTenant({ userId, clinicId: input.clinicId }, async (tx) => {
    const existing = await tx.query<{ id: string; access_token_encrypted: string }>(
      `select id, access_token_encrypted
         from whatsapp_integrations
        where phone_number_id = $1 and clinic_id = $2::uuid
        limit 1`,
      [phoneNumberId, input.clinicId],
    );

    const encrypted =
      input.accessToken && input.accessToken.trim()
        ? encryptSecret(input.accessToken.trim())
        : existing[0]?.access_token_encrypted;

    if (!encrypted) throw new Error("Token de acesso obrigatorio para nova integracao.");

    const rows = await tx.query<IntegrationSafe>(
      `insert into whatsapp_integrations
         (clinic_id, waba_id, phone_number_id, business_id, display_phone_number, verified_name,
          access_token_encrypted, token_expires_at, connection_status, is_active, created_by, updated_by)
       values ($1::uuid,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,$11::uuid,$11::uuid)
       on conflict (phone_number_id) do update
         set waba_id = excluded.waba_id,
             business_id = excluded.business_id,
             display_phone_number = excluded.display_phone_number,
             verified_name = excluded.verified_name,
             access_token_encrypted = excluded.access_token_encrypted,
             token_expires_at = excluded.token_expires_at,
             connection_status = excluded.connection_status,
             is_active = excluded.is_active,
             updated_by = excluded.updated_by,
             updated_at = now()
       where whatsapp_integrations.clinic_id = excluded.clinic_id
       returning ${SAFE_COLS}`,
      [
        input.clinicId,
        input.wabaId ?? null,
        phoneNumberId,
        input.businessId ?? null,
        input.displayPhoneNumber ?? null,
        input.verifiedName ?? null,
        encrypted,
        input.tokenExpiresAt ?? null,
        input.connectionStatus ?? "connected",
        input.isActive ?? true,
        userId,
      ],
    );
    if (!rows[0]) {
      // Conflito de phone_number_id pertencente a outra clinica (race/concorrencia).
      throw new Error("Este numero WhatsApp ja esta vinculado a outra clinica.");
    }
    return rows[0];
  });
}

export async function deactivateIntegration(
  userId: string,
  clinicId: string,
  integrationId: string,
): Promise<void> {
  await withTenant({ userId, clinicId }, async (tx) => {
    await tx.query(
      `update whatsapp_integrations
          set is_active = false, connection_status = 'disconnected', updated_by = $3::uuid, updated_at = now()
        where id = $1::uuid and clinic_id = $2::uuid`,
      [integrationId, clinicId, userId],
    );
  });
}


export async function getIntegrationByIdForClinic(userId: string, clinicId: string, integrationId: string): Promise<IntegrationSafe | null> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<IntegrationSafe>(
      `select ${SAFE_COLS}
         from whatsapp_integrations
        where id = $1::uuid and clinic_id = $2::uuid
        limit 1`,
      [integrationId, clinicId],
    );
    return rows[0] ?? null;
  });
}
