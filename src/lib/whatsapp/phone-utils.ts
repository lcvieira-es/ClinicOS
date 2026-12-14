import "server-only";

const DIGITS = /\D+/g;

/** Normaliza telefone para E.164 simples (somente digitos, sem +). Assume BR quando 10/11 digitos. */
export function normalizePhoneE164(input: string | null | undefined): string | null {
  if (!input) return null;
  let digits = String(input).replace(DIGITS, "");
  if (!digits) return null;
  // Remove prefixo 00 internacional
  if (digits.startsWith("00")) digits = digits.slice(2);
  // BR local (DDD + numero)
  if (digits.length === 10 || digits.length === 11) {
    digits = `55${digits}`;
  }
  // E.164: 8-15 digitos
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

export function isValidE164(input: string | null | undefined): boolean {
  return normalizePhoneE164(input) !== null;
}

export function samePhone(a: string | null | undefined, b: string | null | undefined): boolean {
  const na = normalizePhoneE164(a);
  const nb = normalizePhoneE164(b);
  return Boolean(na && nb && na === nb);
}
