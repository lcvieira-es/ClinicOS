// Testes do módulo Chamador: migrations, numeração, concorrência, estados,
// isolamento multi-tenant, token de painel e controle comercial.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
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
  try { await db.exec(await readFile(path.join(migrationsDir, f), 'utf8')); }
  catch (e) { console.error(`Falha na migration ${f}: ${e.message}`); process.exit(1); }
}
console.log(`Migrations aplicadas: ${files.length}`);

const pw = await hash('Clinicos@2026');
const U = {
  admin: '11111111-1111-4111-8111-111111111111',
  recep: '44444444-4444-4444-8444-444444444444',
  doctor: '22222222-2222-4222-8222-222222222222',
  adminB: '33333333-3333-4333-8333-333333333333',
};
const C = { a: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', b: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' };
const UNIT = { a1: 'aaaaaaaa-0000-4000-8000-000000000001', a2: 'aaaaaaaa-0000-4000-8000-000000000002', b1: 'bbbbbbbb-0000-4000-8000-000000000001' };
const PROF = 'aaaaaaaa-0000-4000-8000-000000000003';
const PAT = 'aaaaaaaa-0000-4000-8000-000000000004';

await db.exec(`
  insert into users (id, email, full_name, password_hash) values
    ('${U.admin}','adm@teste.dev','Admin A','${pw}'),
    ('${U.recep}','recep@teste.dev','Recepção A','${pw}'),
    ('${U.doctor}','med@teste.dev','Dra. A','${pw}'),
    ('${U.adminB}','adm2@teste.dev','Admin B','${pw}');
  insert into clinics (id, legal_name, display_name, cnpj, status) values
    ('${C.a}','Clínica A','Clínica A','11111111111111','ativa'),
    ('${C.b}','Clínica B','Clínica B','22222222222222','ativa');
  insert into clinic_units (id, clinic_id, name, type) values
    ('${UNIT.a1}','${C.a}','Consultório 1','consultorio'),
    ('${UNIT.a2}','${C.a}','Consultório 2','consultorio'),
    ('${UNIT.b1}','${C.b}','Consultório B1','consultorio');
  insert into clinic_memberships (clinic_id, user_id, role, status) values
    ('${C.a}','${U.admin}','clinic_admin','ativo'),
    ('${C.a}','${U.recep}','receptionist','ativo'),
    ('${C.a}','${U.doctor}','doctor','ativo'),
    ('${C.b}','${U.adminB}','clinic_admin','ativo');
  insert into professionals (id, clinic_id, user_id, full_name, specialties, council, council_number, council_state)
    values ('${PROF}','${C.a}','${U.doctor}','Dra. A', array['Cardiologia'], 'CRM','12345','ES');
  insert into patients (id, clinic_id, full_name, cpf) values ('${PAT}','${C.a}','Maria Oliveira','12345678901');
`);

// Catálogo comercial e backfill
let r = await db.query(`select key from modules where key='clinic_chamador'`);
check('módulo clinic_chamador no catálogo', r.rows.length === 1);
r = await db.query(`select p.slug from plans p join plan_modules pm on pm.plan_id=p.id join modules m on m.id=pm.module_id where m.key='clinic_chamador' order by p.slug`);
check('módulo nos planos Professional/Enterprise', r.rows.length === 2 && r.rows[0].slug === 'enterprise' && r.rows[1].slug === 'professional', JSON.stringify(r.rows));
r = await db.query(`select count(*)::int as n from permissions where key like 'clinic_chamador:%'`);
check('permissões do chamador criadas', Number(r.rows[0]?.n) === 4, `n=${r.rows[0]?.n}`);
r = await db.query(`select count(*)::int as n from role_permissions rp join permissions p on p.id=rp.permission_id where p.key like 'clinic_chamador:%' and rp.role='receptionist'`);
check('recepção pode chamar', Number(r.rows[0]?.n) >= 2);

// Sessão: recepção da clínica A
await db.exec('set role clinicos_app;');
await db.exec(`select set_config('app.user_id','${U.recep}',false);`);
await db.exec(`select set_config('app.clinic_id','${C.a}',false);`);

// Geração de senha atômica
const day = '2026-11-29';
const n = async (unit, specialty, d = day) => {
  const q = await db.query(
    `select app_chamador_next_ticket($1::uuid,$2::uuid,$3,$4,$5::date) as n`,
    [C.a, unit, specialty, 'C', d],
  );
  return Number(q.rows[0]?.n);
};
check('primeira senha Cardiologia/consultório 1 = 1', (await n(UNIT.a1, 'Cardiologia')) === 1);
check('segunda senha Cardiologia/consultório 1 = 2', (await n(UNIT.a1, 'Cardiologia')) === 2);
check('outra especialidade no mesmo consultório = 1', (await n(UNIT.a1, 'Pediatria')) === 1);
check('mesma especialidade em outro consultório = 1 (unidades independentes)', (await n(UNIT.a2, 'Cardiologia')) === 1);
check('reinício diário = 1', (await n(UNIT.a1, 'Cardiologia', '2026-11-30')) === 1);

// Chaves únicas e senha por consulta
await db.query(
  `insert into appointments (clinic_id, unit_id, patient_id, professional_id, type, status, scheduled_start, scheduled_end)
   values ($1,$2,$3,$4,'consulta','aguardando','2026-11-29 10:00:00-03','2026-11-29 10:30:00-03')`,
  [C.a, UNIT.a1, PAT, PROF],
);
const appt = (await db.query(`select id from appointments limit 1`)).rows[0].id;
const ticketSql = `insert into queue_tickets
  (clinic_id, unit_id, appointment_id, patient_id, professional_id, specialty, prefix, number, ticket, ticket_day, room, status, created_by)
  values ($1,$2,$3,$4,$5,'Cardiologia','C',3,'C003','2026-11-29'::date,'Consultório 1','waiting',$6::uuid)`;
await db.query(ticketSql, [C.a, UNIT.a1, appt, PAT, PROF, U.recep]);
let duplicate = false;
try { await db.query(ticketSql, [C.a, UNIT.a1, appt, PAT, PROF, U.recep]); } catch { duplicate = true; }
check('duplicidade de senha para mesma consulta bloqueada', duplicate);
const ticket = (await db.query(`select id, ticket from queue_tickets where appointment_id=$1`, [appt])).rows[0];
check('senha vinculada à consulta correta', ticket.ticket === 'C003');

// Chamada e rechamada preservam histórico
await db.query(`update queue_tickets set status='called', called_at=now() where id=$1`, [ticket.id]);
await db.query(
  `insert into queue_calls (clinic_id, ticket_id, call_type, ticket_text, patient_name, room, specialty, unit_id, called_by)
   values ($1,$2,'chamada','C003','Maria Oliveira','Consultório 1','Cardiologia',$3,$4::uuid)`,
  [C.a, ticket.id, UNIT.a1, U.recep],
);
await db.query(
  `insert into queue_calls (clinic_id, ticket_id, call_type, ticket_text, patient_name, room, specialty, unit_id, called_by)
   values ($1,$2,'rechamada','C003','Maria Oliveira','Consultório 1','Cardiologia',$3,$4::uuid)`,
  [C.a, ticket.id, UNIT.a1, U.recep],
);
r = await db.query(`select call_type from queue_calls where ticket_id=$1 order by called_at`, [ticket.id]);
check('rechamada gera registro adicional', r.rows.length === 2 && r.rows[1].call_type === 'rechamada');
await db.query(`update queue_tickets set status='present', present_at=now() where id=$1`, [ticket.id]);
await db.query(`update queue_tickets set status='in_service', started_at=now() where id=$1`, [ticket.id]);
await db.query(`update appointments set status='em_atendimento', started_at=now() where id=$1`, [appt]);
await db.query(`update queue_tickets set status='completed', finished_at=now() where id=$1`, [ticket.id]);
r = await db.query(`select status from queue_tickets where id=$1`, [ticket.id]);
check('transições até finalizado', r.rows[0]?.status === 'completed');
check('chamada anterior preservada após conclusão', (await db.query(`select count(*)::int as n from queue_calls where ticket_id=$1`, [ticket.id])).rows[0].n === 2);

// Painel e token (hash)
await db.query(
  `insert into queue_panels (clinic_id, unit_id, name, specialty, active, display_format, show_history)
   values ($1,$2,'Painel Consultório 1','Cardiologia',true,'full',5)`,
  [C.a, UNIT.a1],
);
const panel = (await db.query(`select id from queue_panels limit 1`)).rows[0];
const token = 'token-secreto-de-testecomprimento';
const hashToken = createHash('sha256').update(token).digest('hex');
await db.query(
  `insert into queue_panel_tokens (clinic_id, panel_id, token_hash, expires_at)
   values ($1,$2,$3, now() + interval '1 day')`,
  [C.a, panel.id, hashToken],
);
const snap = await db.query(`select app_chamador_public_snapshot($1) as s`, [hashToken]);
check('token válido retorna snapshot', !!snap.rows[0]?.s);
check('snapshot não expõe CPF/prontuário', !JSON.stringify(snap.rows[0]?.s).includes('cpf'));
check('token inválido retorna null', !(await db.query(`select app_chamador_public_snapshot('invalido') as s`)).rows[0]?.s);
await db.query(`update queue_panel_tokens set revoked_at=now() where token_hash=$1`, [hashToken]);
check('token revogado retorna null', !(await db.query(`select app_chamador_public_snapshot($1) as s`, [hashToken])).rows[0]?.s);

// Isolamento entre tenants
await db.exec(`select set_config('app.clinic_id','${C.b}',false);`);
await db.exec(`select set_config('app.user_id','${U.adminB}',false);`);
r = await db.query(`select count(*)::int as n from queue_tickets`);
check('clínica B não vê senhas da clínica A', Number(r.rows[0]?.n) === 0);
let cross = false;
try {
  await db.query(
    `insert into queue_tickets (clinic_id, unit_id, appointment_id, patient_id, specialty, prefix, number, ticket, ticket_day)
     values ($1,$2,$3,$4,'Cardiologia','C',9,'C009','2026-11-29'::date)`,
    [C.a, UNIT.a1, appt, PAT],
  );
} catch { cross = true; }
check('escrita cross-tenant bloqueada', cross);

// Auditoria
await db.exec('reset role;');
r = await db.query(`select count(*)::int as n from audit_logs where entity in ('queue_tickets','queue_settings','queue_panels')`);
check('auditoria registrou operações do chamador', Number(r.rows[0]?.n) > 0, `n=${r.rows[0]?.n}`);

console.log('');
console.log(`RESULTADO: ${passed} passaram, ${failed} falharam`);
await db.close();
process.exit(failed === 0 ? 0 : 1);
