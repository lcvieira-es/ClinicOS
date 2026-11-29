// Testes do módulo Convênios: migrations, RBAC, RLS e persistência multi-tenant.
// Executa em PGlite em memória; não depende do servidor local.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { hash } from '@node-rs/argon2';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const migrationsDir = path.join(root, 'db', 'migrations');

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) { passed++; console.log(`  OK  ${name}`); }
  else { failed++; console.error(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}

const db = new PGlite();
await db.exec(`create role clinicos_app nologin nobypassrls;`);
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
for (const f of files) {
  try {
    await db.exec(await readFile(path.join(migrationsDir, f), 'utf8'));
  } catch (e) {
    console.error(`Falha na migration ${f}: ${e.message}`);
    process.exit(1);
  }
}
console.log(`Migrations aplicadas: ${files.length}`);

const passwordHash = await hash('Clinicos@2026');
const U = {
  adminA: '11111111-1111-4111-8111-111111111111',
  financeA: '44444444-4444-4444-8444-444444444444',
  adminB: '33333333-3333-4333-8333-333333333333',
};
const C = {
  a: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  b: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
};
const UNIT = 'aaaaaaaa-0000-4000-8000-000000000001';
const PATIENT = 'aaaaaaaa-0000-4000-8000-000000000002';

await db.exec(`
  insert into users (id, email, full_name, password_hash) values
    ('${U.adminA}', 'admin.a@teste.dev', 'Admin A', '${passwordHash}'),
    ('${U.financeA}', 'financeiro.a@teste.dev', 'Financeiro A', '${passwordHash}'),
    ('${U.adminB}', 'admin.b@teste.dev', 'Admin B', '${passwordHash}');
  insert into clinics (id, legal_name, display_name, cnpj, status) values
    ('${C.a}', 'Clinica A', 'Clinica A', '11111111111111', 'ativa'),
    ('${C.b}', 'Clinica B', 'Clinica B', '22222222222222', 'ativa');
  insert into clinic_units (id, clinic_id, name, type, is_headquarters) values
    ('${UNIT}', '${C.a}', 'Unidade A', 'matriz', true);
  insert into clinic_memberships (clinic_id, user_id, role, status) values
    ('${C.a}', '${U.adminA}', 'clinic_admin', 'ativo'),
    ('${C.a}', '${U.financeA}', 'finance', 'ativo'),
    ('${C.b}', '${U.adminB}', 'clinic_admin', 'ativo');
  insert into patients (id, clinic_id, full_name, cpf) values
    ('${PATIENT}', '${C.a}', 'Paciente A', '12345678901');
`);

// Sessão como admin da clínica A
await db.exec('set role clinicos_app;');
await db.exec(`select set_config('app.user_id', '${U.adminA}', false);`);
await db.exec(`select set_config('app.clinic_id', '${C.a}', false);`);

// 1) Cadastro de operadora (persistência real + código automático simulado)
await db.query(
  `insert into insurers (clinic_id, code, name, cnpj, entity_type, created_by)
   values ($1, 'OP-0001', 'Operadora Teste', '18154328000141', 'operadora_saude', $2)`,
  [C.a, U.adminA],
);
let r = await db.query(`select id, name from insurers where clinic_id=$1`, [C.a]);
check('cadastro de operadora persiste', r.rows.length === 1 && r.rows[0].name === 'Operadora Teste');
const insurerId = r.rows[0].id;

// 2) CNPJ inválido é rejeitado pela constraint
let cnpjRejected = false;
try {
  await db.query(
    `insert into insurers (clinic_id, code, name, cnpj, entity_type)
     values ($1, 'OP-0002', 'CNPJ Invalido', '123', 'operadora_saude')`,
    [C.a],
  );
} catch { cnpjRejected = true; }
check('CNPJ inválido rejeitado', cnpjRejected);

// 3) Edição de operadora
await db.query(`update insurers set trade_name='Nome Fantasia' where id=$1`, [insurerId]);
r = await db.query(`select trade_name from insurers where id=$1`, [insurerId]);
check('edição de operadora', r.rows[0]?.trade_name === 'Nome Fantasia');

// 4) Endereço e contato
await db.query(
  `insert into insurer_addresses (clinic_id, insurer_id, kind, cep, street, city, state)
   values ($1, $2, 'principal', '29000000', 'Rua Teste', 'Vitoria', 'ES')`,
  [C.a, insurerId],
);
await db.query(
  `insert into insurer_contacts (clinic_id, insurer_id, name, department, email, is_primary)
   values ($1, $2, 'Contato Teste', 'comercial', 'teste@exemplo.com', true)`,
  [C.a, insurerId],
);
r = await db.query(`select count(*)::int as n from insurer_addresses where insurer_id=$1`, [insurerId]);
check('endereço da operadora persiste', r.rows[0].n === 1);
r = await db.query(`select count(*)::int as n from insurer_contacts where insurer_id=$1`, [insurerId]);
check('contato da operadora persiste', r.rows[0].n === 1);

// 5) Contrato com vigência consistente
await db.query(
  `insert into insurance_contracts (clinic_id, insurer_id, unit_id, number, status, start_date, end_date)
   values ($1, $2, $3, 'CTR-001', 'ativo', '2026-01-01', '2026-12-31')`,
  [C.a, insurerId, UNIT],
);
const contract = (await db.query(`select id from insurance_contracts where number='CTR-001'`)).rows[0];
check('cadastro de contrato persiste', !!contract?.id);
let invalidRange = false;
try {
  await db.query(
    `insert into insurance_contracts (clinic_id, insurer_id, number, start_date, end_date)
     values ($1, $2, 'CTR-BAD', '2026-12-31', '2026-01-01')`,
    [C.a, insurerId],
  );
} catch { invalidRange = true; }
check('vigência inconsistente rejeitada', invalidRange);

// 6) Plano vinculado à operadora
await db.query(
  `insert into insurance_plans (clinic_id, insurer_id, name, code, contracting_type, segmentation)
   values ($1, $2, 'Plano Teste', 'PLANO-001', 'coletivo_empresarial', 'ambulatorial')`,
  [C.a, insurerId],
);
const plan = (await db.query(`select id from insurance_plans where code='PLANO-001'`)).rows[0];
check('cadastro de plano persiste', !!plan?.id);

// 7) Cobertura com TUSS
await db.query(
  `insert into plan_coverages (clinic_id, insurer_id, plan_id, tuss_code, description, coverage, requires_authorization)
   values ($1, $2, $3, '10101012', 'Consulta em consultório', 'coberto', true)`,
  [C.a, insurerId, plan.id],
);
r = await db.query(`select count(*)::int as n from plan_coverages where plan_id=$1`, [plan.id]);
check('cobertura persiste', r.rows[0].n === 1);

// 8) Tabela de preços e item (valores históricos preservados)
await db.query(
  `insert into price_tables (clinic_id, insurer_id, plan_id, name, version, valid_from)
   values ($1, $2, $3, 'Tabela 2026', '1', '2026-01-01')`,
  [C.a, insurerId, plan.id],
);
const table = (await db.query(`select id from price_tables where name='Tabela 2026'`)).rows[0];
await db.query(
  `insert into price_items (clinic_id, table_id, tuss_code, procedure, reference_amount, contracted_amount)
   values ($1, $2, '10101012', 'Consulta em consultório', 150, 120)`,
  [C.a, table.id],
);
r = await db.query(`select contracted_amount::text as v from price_items where table_id=$1`, [table.id]);
check('tabela de preços persiste com valor contratado', Number(r.rows[0]?.v) === 120);

// 9) Regra de autorização e autorização
await db.query(
  `insert into authorization_rules (clinic_id, insurer_id, plan_id, requires_authorization, guide_type, validity_days)
   values ($1, $2, $3, true, 'consulta', 30)`,
  [C.a, insurerId, plan.id],
);
r = await db.query(`select count(*)::int as n from authorization_rules where insurer_id=$1`, [insurerId]);
check('regra de autorização persiste', r.rows[0].n === 1);
await db.query(
  `insert into insurance_authorizations (clinic_id, insurer_id, plan_id, guide_number, procedure)
   values ($1, $2, $3, 'GUIA-001', 'Consulta')`,
  [C.a, insurerId, plan.id],
);
r = await db.query(`select status from insurance_authorizations where guide_number='GUIA-001'`);
check('autorização criada como solicitada', r.rows[0]?.status === 'solicitada');
await db.query(`update insurance_authorizations set status='autorizada', authorization_number='AUT-1' where guide_number='GUIA-001'`);
r = await db.query(`select authorization_number from insurance_authorizations where guide_number='GUIA-001'`);
check('autorização atualizada', r.rows[0]?.authorization_number === 'AUT-1');

// 10) Vínculo de convênio ao paciente
await db.query(
  `insert into patient_insurance (clinic_id, patient_id, insurer_id, plan_id, card_number, holder_type, is_primary)
   values ($1, $2, $3, $4, 'CARD-001', 'titular', true)`,
  [C.a, PATIENT, insurerId, plan.id],
);
r = await db.query(`select card_number from patient_insurance where patient_id=$1`, [PATIENT]);
check('vínculo de convênio ao paciente persiste', r.rows[0]?.card_number === 'CARD-001');
let duplicatePrimary = false;
try {
  await db.query(
    `insert into patient_insurance (clinic_id, patient_id, insurer_id, is_primary)
     values ($1, $2, $3, true)`,
    [C.a, PATIENT, insurerId],
  );
} catch { duplicatePrimary = true; }
check('convênio principal duplicado rejeitado', duplicatePrimary);

// 11) Inativação lógica
await db.query(`update insurers set status='inativo', deleted_at=now() where id=$1`, [insurerId]);
r = await db.query(`select status, deleted_at from insurers where id=$1`, [insurerId]);
check('inativação lógica da operadora', r.rows[0]?.status === 'inativo' && !!r.rows[0]?.deleted_at);

// 12) Isolamento entre tenants — clínica B não vê dados da clínica A
await db.exec(`select set_config('app.clinic_id', '${C.b}', false);`);
await db.exec(`select set_config('app.user_id', '${U.adminB}', false);`);
r = await db.query(`select count(*)::int as n from insurers`);
check('isolamento entre tenants (leitura)', r.rows[0]?.n === 0, `viu ${r.rows[0]?.n}`);

let crossTenantInsert = false;
try {
  await db.query(
    `insert into insurers (clinic_id, code, name, entity_type) values ($1, 'OP-B1', 'Operadora B', 'operadora_saude')`,
    [C.a],
  );
} catch { crossTenantInsert = true; }
check('isolamento entre tenants (escrita)', crossTenantInsert);

// 13) Financeiro da clínica A tem acesso de escrita; médico teria só leitura (RLS)
await db.exec(`select set_config('app.clinic_id', '${C.a}', false);`);
await db.exec(`select set_config('app.user_id', '${U.financeA}', false);`);
r = await db.query(`select count(*)::int as n from insurance_contracts`);
check('perfil finance vê contratos da própria clínica', r.rows[0]?.n >= 1);

// 14) Auditoria registrou operações
await db.exec('reset role;');
r = await db.query(`select count(*)::int as n from audit_logs where entity in ('insurers','insurance_contracts','insurance_plans')`);
check('auditoria registrou alterações', Number(r.rows[0]?.n) > 0, `registros=${r.rows[0]?.n}`);

// 15) Permissões específicas do módulo criadas
r = await db.query(`select count(*)::int as n from permissions where key like 'convenios:%'`);
check('permissões do módulo criadas', Number(r.rows[0]?.n) >= 13, `permissões=${r.rows[0]?.n}`);

console.log('');
console.log(`RESULTADO: ${passed} passaram, ${failed} falharam`);
await db.close();
process.exit(failed === 0 ? 0 : 1);
