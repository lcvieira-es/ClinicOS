// Loader de módulos para os testes dos endpoints Cron (tools/test-cron-auth.mjs).
//
// Permite importar os route handlers TS diretamente no Node (type stripping
// nativo) sem subir o servidor Next:
// - `@/...`        -> resolve para `<raio>/src/...` (com extensao .ts/.tsx);
// - `@/lib/db`     -> substitui pelo stub instrumentado (cron-test-stubs/db.mjs),
//                     permitindo afirmar que NENHUMA consulta acontece antes da
//                     autenticacao;
// - `server-only`  -> modulo vazio (so existe para impedir import no client);
// - `next/server`  -> `next/server.js` (subpath aceito pelo package exports);
// - `./x`/`../x`   -> imports relativos sem extensao em arquivos .ts (Next):
//                     `./message-service` -> `./message-service.ts`.
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

const DB_STUB_URL = pathToFileURL(path.join(here, 'cron-test-stubs', 'db.mjs')).href;
const SERVER_ONLY_STUB_URL = 'data:text/javascript,export%20%7B%7D;';

function resolveSourceFile(base) {
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.tsx'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate) && statSync(candidate).isFile()) {
      return pathToFileURL(candidate).href;
    }
  }
  return null;
}

// Sincronia obrigatoria: os hooks registrados com `registerHooks` do
// `node:module` devem ser sintonicos (nenhuma operacao aqui e assincrona).
export function resolve(specifier, context, nextResolve) {
  if (specifier === 'server-only') {
    return { url: SERVER_ONLY_STUB_URL, shortCircuit: true };
  }

  if (specifier === 'next/server') {
    return nextResolve('next/server.js', context);
  }

  if (specifier.startsWith('@/')) {
    const relative = specifier.slice(2);
    if (relative === 'lib/db') {
      return { url: DB_STUB_URL, shortCircuit: true };
    }
    const url = resolveSourceFile(path.join(root, 'src', relative));
    if (url) {
      return { url, shortCircuit: true };
    }
  }

  // Imports relativos sem extensao dentro de arquivos TS (convencoes do Next):
  // `./message-service` -> `./message-service.ts` (e `./x.js` -> `./x.ts`).
  if (
    (specifier.startsWith('./') || specifier.startsWith('../')) &&
    context.parentURL &&
    /\.(ts|tsx)$/.test(fileURLToPath(context.parentURL))
  ) {
    const base = path.resolve(
      path.dirname(fileURLToPath(context.parentURL)),
      specifier.replace(/\.js$/, ''),
    );
    const url = resolveSourceFile(base);
    if (url) {
      return { url, shortCircuit: true };
    }
  }

  return nextResolve(specifier, context);
}
