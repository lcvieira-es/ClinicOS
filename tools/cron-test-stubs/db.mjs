// Stub instrumentado de `@/lib/db` usado pelo loader dos testes de cron.
//
// Todas as chamadas sao registradas em `globalThis.__cronDbCalls` para que o
// teste possa afirmar:
// - em falhas de autenticacao: NENHUMA funcao de banco foi chamada;
// - com token valido: a rotina prosseguiu para o banco.
// As consultas devolvem vazio (nenhuma clinica/regra), o que permite exercitar
// o caminho de sucesso sem depender de um banco real.

const calls = (globalThis.__cronDbCalls = globalThis.__cronDbCalls ?? []);

function record(fn, sql) {
  calls.push({ fn, sql: typeof sql === 'string' ? sql.slice(0, 80) : null });
}

export async function trustedQuery(sql, params) {
  record('trustedQuery', sql);
  return [];
}

export async function trustedQueryOne(sql, params) {
  record('trustedQueryOne', sql);
  return undefined;
}

export async function withTrustedTransaction(callback) {
  record('withTrustedTransaction');
  return callback({ query: async () => [] });
}

export async function rawTrustedQuery(sql, params) {
  record('rawTrustedQuery', sql);
  return [];
}

export async function rawTrustedTransaction(callback) {
  record('rawTrustedTransaction');
  return callback({ query: async () => [] });
}

export async function withTenant(context, callback) {
  record('withTenant');
  return callback({ query: async () => [] });
}

export function isPostgres() {
  return false;
}

export async function getPglite() {
  throw new Error('PGlite indisponivel nos testes de cron.');
}

export async function closeDatabase() {}
