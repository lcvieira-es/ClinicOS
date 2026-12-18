import 'server-only';

import { timingSafeEqual } from 'node:crypto';

/**
 * Autenticacao dos endpoints Cron (`/api/cron/*`, acionados pelo Vercel Cron).
 *
 * Regras obrigatorias:
 * - `CRON_SECRET` e obrigatoria em qualquer ambiente: ausente, vazia ou
 *   somente com espacos => requisicao bloqueada. Sem valor padrao, sem
 *   fallback e sem bypass por `NODE_ENV`.
 * - O cabecalho deve ser exatamente `Bearer <CRON_SECRET>`: sem espacos
 *   extras, sem prefixos alternativos (ex.: `Basic`, `bearer` minusculo).
 * - Comparacao segura contra timing attacks (`timingSafeEqual`), sempre
 *   verificando antes que os buffers tenham o mesmo tamanho.
 *
 * Retorna apenas se a requisicao esta autenticada. Nunca expoe — em texto,
 * log ou resposta — o segredo esperado, recebido ou parcial.
 */
export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const header = request.headers.get('authorization');
  if (!header || !header.startsWith('Bearer ')) return false;

  const token = header.slice('Bearer '.length);
  // Rejeita token vazio ou com espacos adicionais (prefixo duplo, sufixo,
  // tokens compostos) — o padrao aceito e um unico token sem espacos.
  if (!token || /\s/.test(token)) return false;

  const received = Buffer.from(token, 'utf8');
  const expected = Buffer.from(secret, 'utf8');
  if (received.length !== expected.length) return false;
  return timingSafeEqual(received, expected);
}
