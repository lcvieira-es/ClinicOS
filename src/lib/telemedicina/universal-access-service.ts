import "server-only";
import { withTenant } from "@/lib/db";

export interface UniversalAccessSettings {
  clinic_id: string;
  enabled: boolean;
  translation_enabled: boolean;
  captions_enabled: boolean;
  tts_enabled: boolean;
  libras_avatar_enabled: boolean;
  libras_recognition_enabled: boolean;
  default_source_language: string;
  default_target_language: string;
}

export async function getUniversalAccessSettings(userId: string, clinicId: string): Promise<UniversalAccessSettings | null> {
  return withTenant({ userId, clinicId }, async (tx) => {
    const rows = await tx.query<UniversalAccessSettings>(
      `select clinic_id::text, enabled, translation_enabled, captions_enabled, tts_enabled, libras_avatar_enabled, libras_recognition_enabled,
              default_source_language, default_target_language
         from universal_access_settings where clinic_id=$1::uuid limit 1`,
      [clinicId],
    );
    return rows[0] ?? null;
  });
}

export async function upsertUniversalAccessSettings(userId: string, clinicId: string, input: Omit<UniversalAccessSettings,'clinic_id'>): Promise<void> {
  await withTenant({ userId, clinicId }, async (tx) => {
    await tx.query(
      `insert into universal_access_settings
         (clinic_id, enabled, translation_enabled, captions_enabled, tts_enabled, libras_avatar_enabled, libras_recognition_enabled, default_source_language, default_target_language, created_by, updated_by)
       values ($1::uuid,$2,$3,$4,$5,$6,$7,$8,$9,$10::uuid,$10::uuid)
       on conflict (clinic_id) do update set
         enabled=excluded.enabled, translation_enabled=excluded.translation_enabled, captions_enabled=excluded.captions_enabled,
         tts_enabled=excluded.tts_enabled, libras_avatar_enabled=excluded.libras_avatar_enabled, libras_recognition_enabled=excluded.libras_recognition_enabled,
         default_source_language=excluded.default_source_language, default_target_language=excluded.default_target_language,
         updated_by=excluded.updated_by, updated_at=now()`,
      [clinicId, input.enabled, input.translation_enabled, input.captions_enabled, input.tts_enabled, input.libras_avatar_enabled, input.libras_recognition_enabled, input.default_source_language, input.default_target_language, userId],
    );
  });
}

export async function listSessionCaptions(userId: string, clinicId: string, sessionId: string) {
  return withTenant({ userId, clinicId }, async (tx) => {
    return tx.query<{ id: string; speaker_label: string | null; original_text: string; translated_text: string | null; source_language: string | null; target_language: string | null; created_at: string }>(
      `select id, speaker_label, original_text, translated_text, source_language, target_language, created_at::text
         from telemedicine_captions where clinic_id=$1::uuid and session_id=$2::uuid order by created_at asc limit 200`,
      [clinicId, sessionId],
    );
  });
}

export async function addSessionCaption(userId: string, clinicId: string, sessionId: string, input: { originalText: string; translatedText?: string | null; sourceLanguage?: string | null; targetLanguage?: string | null; speakerLabel?: string | null; provider?: string | null }) {
  await withTenant({ userId, clinicId }, async (tx) => {
    await tx.query(
      `insert into telemedicine_captions (clinic_id, session_id, speaker_label, source_language, original_text, translated_text, target_language, provider, is_final)
       values ($1::uuid,$2::uuid,$3,$4,$5,$6,$7,$8,true)`,
      [clinicId, sessionId, input.speakerLabel ?? null, input.sourceLanguage ?? null, input.originalText, input.translatedText ?? null, input.targetLanguage ?? null, input.provider ?? 'manual'],
    );
  });
}
