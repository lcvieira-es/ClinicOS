import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

/** Verifica X-Hub-Signature-256 (HMAC SHA-256) em tempo constante. */
export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string | null | undefined,
): boolean {
  if (!signatureHeader || !secret) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyWebhookSignatureAny(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secrets: Array<string | null | undefined>,
): boolean {
  return secrets.some((s) => verifyWebhookSignature(rawBody, signatureHeader, s));
}
