import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const PREFIX = "v1";

function keyBytes(): Buffer {
  const raw = process.env.WHATSAPP_TOKEN_ENCRYPTION_KEY?.trim();
  if (!raw) {
    throw new Error("WHATSAPP_TOKEN_ENCRYPTION_KEY nao configurada.");
  }
  // Recomendado: chave aleatoria de 32 bytes (base64 ou hex).
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, "hex");
  } else {
    const b64 = Buffer.from(raw, "base64");
    if (b64.length === 32) key = b64;
  }
  if (!key || key.length !== 32) {
    throw new Error("WHATSAPP_TOKEN_ENCRYPTION_KEY invalida: informe 32 bytes em base64 ou hex (64 chars).");
  }
  return key;
}

export function encryptSecret(plain: string): string {
  if (!plain) throw new Error("Valor vazio nao pode ser criptografado.");
  const key = keyBytes();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [PREFIX, iv.toString("base64"), tag.toString("base64"), encrypted.toString("base64")].join(":");
}

export function decryptSecret(payload: string): string {
  const [version, ivB64, tagB64, dataB64] = String(payload ?? "").split(":");
  if (version !== PREFIX || !ivB64 || !tagB64 || !dataB64) {
    throw new Error("Formato de segredo criptografado invalido.");
  }
  const key = keyBytes();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}

export function maskSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = String(value);
  if (v.length <= 6) return "***";
  return `${v.slice(0, 3)}***${v.slice(-2)}`;
}
