// Testes de runtime da migration 057 (appointment_notifications) em PGlite:
//   - app_agenda_enqueue_notification: consentimento, opt-out, template
//     aprovado, consulta cancelada, idempotencia e janela de execucao;
//   - app_appointment_notifications_claim: FOR UPDATE SKIP LOCKED, revalidacao
//     de consentimento no envio e enriquecimento (paciente/profissional/unidade);
//   - RLS multi-tenant da tabela (uma clinica nao enxerga a outra);
//   - cadeia de auditoria valida apos as escritas.
//
// Nenhum teste faz chamada HTTP: o envio real acontece so com credenciais Meta.
//
// Uso: node tools/test-appointment-notifications.mjs
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '..', 'db', 'migrations');
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

const db = new PGlite();
await db.exec('create role clinicos_app nologin;');
for (const file of files) {
  await db.exec(await readFile(path.join(migrationsDir, file), 'utf8'));
}

const ids = {
  adminA: '11111111-1111-4111-8111-111111111111',
  doctorA: '22222222-2222-4222-8222-222222222222',
  adminB: '33333333-3333-4333-8333-333333333333',
  clinicA: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  clinicB: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  unitA: 'aaaaaaaa-0000-4000-8000-000000000001',
  unitB: 'bbbbbbbb-0000-4000-8000-000000000001',
  patientA: 'aaaaaaaa-0000-4000-8000-000000000002',
  patientB: 'bbbbbbbb-0000-4000-8000-000000000002',
  professionalA: 'aaaaaaaa-0000-4000-8000-000000000003',
};

await db.exec(`
  insert into users (id, email, full_name) values
    ('${ids.adminA}', 'admin.a@clinicos.test', 'Admin A'),
    ('${ids.doctorA}', 'doctor.a@clinicos.test', 'Dra. A'),
    ('${ids.adminB}', 'admin.b@clinicos.test', 'Admin B');

  insert into clinics (id, legal_name, display_name, cnpj, status) values
    ('${ids.clinicA}', 'Clinica A Ltda', 'Clinica A', '11111111111111', 'ativa'),
    ('${ids.clinicB}', 'Clinica B Ltda', 'Clinica B', '22222222222222', 'ativa');

  insert into clinic_units (id, clinic_id, name, type, is_headquarters) values
    ('${ids.unitA}', '${ids.clinicA}', 'Unidade A', 'matriz', true),
    ('${ids.unitB}', '${ids.clinicB}', 'Unidade B', 'matriz', true);

  insert into clinic_memberships (clinic_id, user_id, role, status) values
    ('${ids.clinicA}', '${ids.adminA}', 'clinic_admin', 'ativo'),
    ('${ids.clinicA}', '${ids.doctorA}', 'doctor', 'ativo'),
    ('${ids.clinicB}', '${ids.adminB}', 'clinic_admin', 'ativo');

  insert into professionals (id, clinic_id, user_id, full_name, council, council_number, council_state) values
    ('${ids.professionalA}', '${ids.clinicA}', '${ids.doctorA}', 'Dra. A', 'CRM', '12345', 'ES'),
    ('cccccccc-0000-4000-8000-000000000003', '${ids.clinicB}', null, 'Dr. B', 'CRM', '54321', 'SP');

  insert into patients (id, clinic_id, full_name, cpf) values
    ('${ids.patientA}', '${ids.clinicA}', 'Paciente da Clinica A', '12345678901'),
    ('${ids.patientB}', '${ids.clinicB}', 'Paciente da Clinica B', '98765432100');
`);

// Consultas: A1 = amanha (confirmacao), A2 = amanha (lembrete/opt-out),
// A3 = cancelada, A4 = amanha (consentimento revogado), B1 = clinica B.
const appt = {};
for (const [key, clinicId, unitId, patientId, professionalId, cancelled] of [
  ['a1', ids.clinicA, ids.unitA, ids.patientA, ids.professionalA, false],
  ['a2', ids.clinicA, ids.unitA, ids.patientA, ids.professionalA, false],
  ['a3', ids.clinicA, ids.unitA, ids.patientA, ids.professionalA, true],
  ['a4', ids.clinicA, ids.unitA, ids.patientA, ids.professionalA, false],
  ['b1', ids.clinicB, ids.unitB, ids.patientB, 'cccccccc-0000-4000-8000-000000000003', false],
]) {
  const res = await db.query(
    `insert into appointments (clinic_id, unit_id, patient_id, professional_id, scheduled_start, scheduled_end${cancelled ? ', status' : ''})
     values ($1, $2, $3, $4, now() + interval '1 day', now() + interval '1 day 30 minutes'${cancelled ? ", 'cancelada'" : ''})
     returning id`,
    [clinicId, unitId, patientId, professionalId],
  );
  appt[key] = res.rows[0].id;
}

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  OK  ${name}`);
  } else {
    failed += 1;
    console.error(`  FAIL ${name}${detail ? ` - ${detail}` : ''}`);
  }
}

async function enqueue(clinicId, appointmentId, kind) {
  const res = await db.query(
    'select app_agenda_enqueue_notification($1::uuid, $2::uuid, $3) as id',
    [clinicId, appointmentId, kind],
  );
  return res.rows[0]?.id ?? null;
}

async function countRows(appointmentId) {
  const res = await db.query(
    'select count(*)::int as total from appointment_notifications where appointment_id = $1::uuid',
    [appointmentId],
  );
  return res.rows[0].total;
}

// Contexto de usuario: admin da clinica A (como em withTenant).
await db.exec('set role clinicos_app;');
await db.exec(`select set_config('app.user_id', '${ids.adminA}', false);`);
await db.exec(`select set_config('app.clinic_id', '${ids.clinicA}', false);`);

console.log('\n[1] Enqueue sem template cadastrado');
check('retorna null', (await enqueue(ids.clinicA, appt.a1, 'confirmacao')) === null);
check('nenhuma linha criada', (await countRows(appt.a1)) === 0);

console.log('\n[2] Template aprovado, mas SEM consentimento');
await db.query(
  `insert into queue_whatsapp_templates (clinic_id, language_code, key, template_name, body, approved)
   values ($1, 'pt-BR', 'appointment_confirmation', 'appointment_confirmation_v1', 'Consulta confirmada.', true)`,
  [ids.clinicA],
);
check('retorna null sem consentimento', (await enqueue(ids.clinicA, appt.a1, 'confirmacao')) === null);
check('nenhuma linha criada', (await countRows(appt.a1)) === 0);

console.log('\n[3] Com consentimento ativo => enfileira');
await db.query(
  `insert into queue_notification_consents (clinic_id, patient_id, channel, granted, phone_e164, source, granted_at)
   values ($1, $2, 'whatsapp', true, '+5511999990000', 'teste', now())`,
  [ids.clinicA, ids.patientA],
);
const id1 = await enqueue(ids.clinicA, appt.a1, 'confirmacao');
check('cria notificacao', Boolean(id1));
const row1 = (await db.query('select * from appointment_notifications where id = $1::uuid', [id1])).rows[0];
check('kind correto', row1?.kind === 'confirmacao', `kind=${row1?.kind}`);
check('status pendente', row1?.status === 'pendente', `status=${row1?.status}`);
check('template correto', row1?.template_name === 'appointment_confirmation_v1');
check('idioma pt-BR', row1?.language_code === 'pt-BR');
check('telefone E.164', row1?.phone_e164 === '+5511999990000');
check(
  'idempotencia <appt>:confirmacao',
  row1?.idempotency_key === `${appt.a1}:confirmacao`,
  `key=${row1?.idempotency_key}`,
);

console.log('\n[4] Idempotencia');
check('segunda chamada retorna null', (await enqueue(ids.clinicA, appt.a1, 'confirmacao')) === null);
check('continua com 1 linha', (await countRows(appt.a1)) === 1);

console.log('\n[5] Opt-out do paciente (whatsapp_notify=false)');
await db.query(
  `insert into queue_patient_preferences (clinic_id, patient_id, whatsapp_notify)
   values ($1, $2, false)`,
  [ids.clinicA, ids.patientA],
);
check('opt-out bloqueia enfileiramento', (await enqueue(ids.clinicA, appt.a2, 'confirmacao')) === null);
check('nenhuma linha criada', (await countRows(appt.a2)) === 0);
await db.query(
  'delete from queue_patient_preferences where clinic_id = $1::uuid and patient_id = $2::uuid',
  [ids.clinicA, ids.patientA],
);

console.log('\n[6] Consulta cancelada');
check('cancelada nao enfileira', (await enqueue(ids.clinicA, appt.a3, 'confirmacao')) === null);

console.log('\n[7] Claim (FOR UPDATE SKIP LOCKED)');
const claim1 = (await db.query('select * from app_appointment_notifications_claim(10)')).rows;
const claimIds = claim1.map((r) => r.id);
check('claim encontra a confirmacao', claimIds.includes(id1));
const claimed = claim1.find((r) => r.id === id1);
check('claim enriquece paciente', claimed?.patient_name === 'Paciente da Clinica A');
check('claim enriquece profissional', claimed?.professional_name === 'Dra. A');
check('claim enriquece unidade', claimed?.unit_name === 'Unidade A');
check('claim devolve telefone', claimed?.phone_e164 === '+5511999990000');
const after1 = (await db.query('select status, attempts from appointment_notifications where id = $1::uuid', [id1])).rows[0];
check('status vira enviando', after1?.status === 'enviando', `status=${after1?.status}`);
check('attempts = 1', Number(after1?.attempts) === 1, `attempts=${after1?.attempts}`);
const claim2 = (await db.query('select * from app_appointment_notifications_claim(10)')).rows;
check('segundo claim nao reivindica a mesma linha', !claim2.map((r) => r.id).includes(id1));

console.log('\n[8] Consentimento revogado nao sai na claim (revalidacao)');
const id4 = await enqueue(ids.clinicA, appt.a4, 'confirmacao');
check('enfileira com consentimento vigente', Boolean(id4));
await db.query(
  `insert into queue_notification_consents (clinic_id, patient_id, channel, granted, phone_e164, source, granted_at, revoked_at)
   values ($1, $2, 'whatsapp', true, '+5511999990000', 'teste', now(), now())`,
  [ids.clinicA, ids.patientA],
);
const claim3 = (await db.query('select * from app_appointment_notifications_claim(10)')).rows;
check('claim bloqueia linha com consentimento revogado', !claim3.map((r) => r.id).includes(id4));

console.log('\n[9] Lembrete via cron (idempotencia por data)');
await db.query(
  `insert into queue_whatsapp_templates (clinic_id, language_code, key, template_name, body, approved)
   values ($1, 'pt-BR', 'appointment_reminder', 'appointment_reminder_v1', 'Lembrete de consulta.', true)`,
  [ids.clinicA],
);
await db.query(
  `insert into queue_notification_consents (clinic_id, patient_id, channel, granted, phone_e164, source, granted_at)
   values ($1, $2, 'whatsapp', true, '+5511999990000', 'teste', now())`,
  [ids.clinicA, ids.patientA],
);
const rem1 = await enqueue(ids.clinicA, appt.a2, 'lembrete');
check('lembrete enfileirado', Boolean(rem1));
const remRow = (await db.query('select * from appointment_notifications where id = $1::uuid', [rem1])).rows[0];
check(
  'idempotencia <appt>:lembrete:<data>',
  /^.+:lembrete:\d{4}-\d{2}-\d{2}$/.test(remRow?.idempotency_key ?? ''),
  `key=${remRow?.idempotency_key}`,
);
check('lembrete repetido e null', (await enqueue(ids.clinicA, appt.a2, 'lembrete')) === null);

console.log('\n[10] Isolamento multi-tenant (RLS)');
await db.exec(`select set_config('app.user_id', '${ids.adminB}', false);`);
await db.exec(`select set_config('app.clinic_id', '${ids.clinicB}', false);`);
const visibleB = (await db.query('select count(*)::int as total from appointment_notifications')).rows[0].total;
check('clinica B nao ve notificacoes da clinica A', Number(visibleB) === 0, `total=${visibleB}`);
check(
  'clinica B nao enfileira para consulta da clinica A',
  (await enqueue(ids.clinicB, appt.a1, 'confirmacao')) === null,
);

console.log('\n[11] Cadeia de auditoria');
await db.exec('reset role;');
const audit = (await db.query(`select chain_valid from fn_verify_audit_chain('${ids.clinicA}')`)).rows[0];
check('auditoria valida apos escritas', audit?.chain_valid === true);

console.log('');
console.log(`RESULTADO: ${passed} passaram, ${failed} falharam`);
if (failed > 0) process.exitCode = 1;

await db.close();
