import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const migrationsDir = path.join(root, 'db', 'migrations');
const dataDir = process.env.PGLITE_DATA_DIR
  ? (path.isAbsolute(process.env.PGLITE_DATA_DIR) ? process.env.PGLITE_DATA_DIR : path.join(root, process.env.PGLITE_DATA_DIR))
  : path.join(root, '.data', 'clinicos');

const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
const db = new PGlite(dataDir);

await db.exec(`create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())`);

const appliedRows = await db.query('select version from schema_migrations');
const applied = new Set(appliedRows.rows.map((r) => r.version));

let count = 0;
for (const file of files) {
  const version = file.replace(/\.sql$/, '');
  if (applied.has(version)) continue;
  const sql = await readFile(path.join(migrationsDir, file), 'utf8');
  try {
    await db.exec(sql);
    // algumas migrations já fazem insert em schema_migrations; garantir registro
    await db.query('insert into schema_migrations(version) values ($1) on conflict (version) do nothing', [version]);
    console.log(`APPLIED ${file}`);
    count++;
  } catch (error) {
    console.error(`FAIL ${file}`);
    console.error(error.message);
    process.exitCode = 1;
    break;
  }
}

if (process.exitCode !== 1) {
  console.log(count === 0 ? 'Nenhuma migration pendente.' : `Migrations aplicadas: ${count}`);
}

await db.close();
