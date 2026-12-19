// Testes de autenticacao dos endpoints Cron:
//   - src/app/api/cron/finance-recurring/route.ts
//   - src/app/api/cron/audit-check/route.ts
//   - src/app/api/cron/appointment-reminders/route.ts
//
// Cobre a funcao central (src/lib/security/cron-auth.ts) e os handlers HTTP,
// garantindo que:
//   - sem CRON_SECRET valida (ausente/vazia/somente espacos) => HTTP 401;
//   - sem cabecalho, formato errado ou token errado => HTTP 401;
//   - somente `Bearer <CRON_SECRET>` exato => executa;
//   - NENHUMA consulta/transacao acontece antes da validacao;
//   - a resposta de falha nao expoe o segredo (esperado, recebido ou parcial).
//
// Uso: npm run test:cron
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const { resolve } = await import('./cron-test-loader.mjs');
registerHooks({ resolve });

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) {
    passed++;
    console.log(`  OK  ${name}`);
  } else {
    failed++;
    console.error(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

// Segredo falso exclusivo para os testes (nunca e um valor real).
const TEST_SECRET = 'cron-test-secret-abc123XYZ';

function tsUrl(relative) {
  return pathToFileURL(path.join(root, relative)).href;
}

const { isCronAuthorized } = await import(tsUrl('src/lib/security/cron-auth.ts'));
const financeRoute = await import(
  tsUrl('src/app/api/cron/finance-recurring/route.ts')
);
const auditRoute = await import(tsUrl('src/app/api/cron/audit-check/route.ts'));
const remindersRoute = await import(
  tsUrl('src/app/api/cron/appointment-reminders/route.ts')
);

const originalSecret = process.env.CRON_SECRET;
const originalNodeEnv = process.env.NODE_ENV;

function setSecret(value) {
  if (value === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = value;
}

function reqWith(authorization) {
  const headers = {};
  if (authorization !== undefined) headers.authorization = authorization;
  return new Request('http://localhost/api/cron/teste', { headers });
}

function dbCalls() {
  return globalThis.__cronDbCalls ?? [];
}

function resetDbCalls() {
  dbCalls().length = 0;
}

// ---------------------------------------------------------------------------
console.log('\n[1] Unidade: isCronAuthorized (src/lib/security/cron-auth.ts)');

setSecret(undefined);
check(
  'CRON_SECRET ausente => false mesmo com header Bearer correto',
  isCronAuthorized(reqWith(`Bearer ${TEST_SECRET}`)) === false,
);
check(
  'CRON_SECRET ausente => false sem header',
  isCronAuthorized(reqWith(undefined)) === false,
);

setSecret('   ');
check(
  'CRON_SECRET somente espacos => false',
  isCronAuthorized(reqWith('Bearer    ')) === false,
);

setSecret(TEST_SECRET);
check('sem cabecalho Authorization => false', isCronAuthorized(reqWith(undefined)) === false);
check(
  'formato Basic => false',
  isCronAuthorized(reqWith(`Basic ${TEST_SECRET}`)) === false,
);
check(
  'prefixo bearer minusculo => false',
  isCronAuthorized(reqWith(`bearer ${TEST_SECRET}`)) === false,
);
check(
  'prefixo sem espaco (Bearer<token>) => false',
  isCronAuthorized(reqWith(`Bearer${TEST_SECRET}`)) === false,
);
check(
  'espaco adicional no prefixo (Bearer  token) => false',
  isCronAuthorized(reqWith(`Bearer  ${TEST_SECRET}`)) === false,
);
check(
  'token com sufixo extra => false',
  isCronAuthorized(reqWith(`Bearer ${TEST_SECRET}x`)) === false,
);
check(
  'token incorreto => false',
  isCronAuthorized(reqWith('Bearer outro-token-qualquer')) === false,
);
check(
  'token de mesmo tamanho mas diferente => false',
  isCronAuthorized(reqWith(`Bearer ${'x'.repeat(TEST_SECRET.length)}`)) === false,
);
check('token valido exato => true', isCronAuthorized(reqWith(`Bearer ${TEST_SECRET}`)) === true);

setSecret(undefined);
process.env.NODE_ENV = 'development';
check(
  'sem CRON_SECRET em development => false (sem bypass por NODE_ENV)',
  isCronAuthorized(reqWith(`Bearer ${TEST_SECRET}`)) === false,
);
process.env.NODE_ENV = 'production';
check(
  'sem CRON_SECRET em production => false',
  isCronAuthorized(reqWith(`Bearer ${TEST_SECRET}`)) === false,
);
process.env.NODE_ENV = originalNodeEnv;

// ---------------------------------------------------------------------------
const endpoints = [
  ['finance-recurring', financeRoute],
  ['audit-check', auditRoute],
  ['appointment-reminders', remindersRoute],
];

for (const [nome, route] of endpoints) {
  console.log(`\n[2] Endpoint HTTP: /api/cron/${nome}`);

  // Cenario: CRON_SECRET ausente (mesmo com header "válido" enviado).
  setSecret(undefined);
  resetDbCalls();
  let res = await route.GET(reqWith(`Bearer ${TEST_SECRET}`));
  let body = await res.json();
  check('CRON_SECRET ausente => HTTP 401', res.status === 401, `recebido ${res.status}`);
  check('corpo de erro generico (unauthorized)', body.error === 'unauthorized');
  check(
    'nenhuma consulta ao banco antes da validacao',
    dbCalls().length === 0,
    `${dbCalls().length} chamada(s)`,
  );

  // Cenario: CRON_SECRET somente espacos.
  setSecret('   ');
  resetDbCalls();
  res = await route.GET(reqWith(`Bearer ${TEST_SECRET}`));
  check('CRON_SECRET somente espacos => HTTP 401', res.status === 401, `recebido ${res.status}`);
  check('sem consultas ao banco (secret em branco)', dbCalls().length === 0);

  // Cenario: secret valido, cabecalho ausente.
  setSecret(TEST_SECRET);
  resetDbCalls();
  res = await route.GET(reqWith(undefined));
  body = await res.json();
  check('Authorization ausente => HTTP 401', res.status === 401, `recebido ${res.status}`);
  check('sem consultas ao banco (sem Authorization)', dbCalls().length === 0);

  // Cenario: token incorreto.
  resetDbCalls();
  res = await route.GET(reqWith('Bearer token-errado-123'));
  check('token incorreto => HTTP 401', res.status === 401, `recebido ${res.status}`);
  check('sem consultas ao banco (token errado)', dbCalls().length === 0);

  // Cenario: formato alternativo.
  resetDbCalls();
  res = await route.GET(reqWith(`Basic ${TEST_SECRET}`));
  check('formato Basic => HTTP 401', res.status === 401, `recebido ${res.status}`);
  check('sem consultas ao banco (formato errado)', dbCalls().length === 0);

  // Cenario: falha nao vaza o segredo na resposta.
  resetDbCalls();
  res = await route.GET(reqWith('Bearer token-errado-123'));
  const raw = await res.text();
  check(
    'resposta de falha nao contem o segredo',
    !raw.includes(TEST_SECRET) && !raw.includes('Bearer'),
    raw.slice(0, 120),
  );

  // Cenario: autenticacao valida => executa a rotina.
  resetDbCalls();
  res = await route.GET(reqWith(`Bearer ${TEST_SECRET}`));
  check('Bearer <CRON_SECRET> valido => executa (nao 401)', res.status !== 401, `recebido ${res.status}`);
  check(
    'rotina autenticada consultou o banco',
    dbCalls().some((c) => c.fn === 'trustedQuery'),
    JSON.stringify(dbCalls().map((c) => c.fn)),
  );
}

// ---------------------------------------------------------------------------
setSecret(originalSecret);
process.env.NODE_ENV = originalNodeEnv;

console.log(`\nRESULTADO: ${passed} passaram, ${failed} falharam`);
if (failed > 0) process.exitCode = 1;
