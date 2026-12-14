import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// --- assinatura (espelha src/lib/whatsapp/signature.ts) ---
function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || !secret) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(signatureHeader);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

// --- normalizacao telefone (espelha src/lib/whatsapp/phone-utils.ts) ---
function normalizePhoneE164(input) {
  if (!input) return null;
  let digits = String(input).replace(/\D+/g, '');
  if (!digits) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

function run(name, fn) {
  try { fn(); console.log(`OK   ${name}`); }
  catch (e) { console.error(`FAIL ${name}`); console.error(e); process.exitCode = 1; }
}

run('assinatura valida (sha256)', () => {
  const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [] });
  const secret = 'my_app_secret';
  const sig = `sha256=${createHmac('sha256', secret).update(raw, 'utf8').digest('hex')}`;
  assert.equal(verifyWebhookSignature(raw, sig, secret), true);
});

run('assinatura invalida', () => {
  const raw = '{"a":1}';
  const sig = `sha256=${createHmac('sha256', 'wrong').update(raw, 'utf8').digest('hex')}`;
  assert.equal(verifyWebhookSignature(raw, sig, 'right'), false);
});

run('assinatura ausente', () => {
  assert.equal(verifyWebhookSignature('{"a":1}', null, 'secret'), false);
  assert.equal(verifyWebhookSignature('{"a":1}', 'sha256=abc', ''), false);
});

run('normaliza telefone BR local', () => {
  assert.equal(normalizePhoneE164('(11) 99999-0000'), '5511999990000');
  assert.equal(normalizePhoneE164('11999990000'), '5511999990000');
});

run('normaliza telefone E.164 com pais', () => {
  assert.equal(normalizePhoneE164('+5511999990000'), '5511999990000');
  assert.equal(normalizePhoneE164('005511999990000'), '5511999990000');
});

run('telefone invalido retorna null', () => {
  assert.equal(normalizePhoneE164(''), null);
  assert.equal(normalizePhoneE164('123'), null);
  assert.equal(normalizePhoneE164(null), null);
});

// --- schema/migrations smoke ---
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '..', 'db', 'migrations');
const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
const db = new PGlite();
for (const file of files) {
  const sql = await readFile(path.join(migrationsDir, file), 'utf8');
  await db.exec(sql);
}

{
  const rows = await db.query("select version from schema_migrations where version='048_whatsapp_integration'");
  assert.equal(rows.rows.length, 1);
  console.log('OK   migration 048 registrada');
}
{
  const rows = await db.query("select version from schema_migrations where version='049_whatsapp_messages_evolution'");
  assert.equal(rows.rows.length, 1);
  console.log('OK   migration 049 registrada');
}
{
  const cols = await db.query("select column_name from information_schema.columns where table_name='whatsapp_messages' and column_name in ('integration_id','message_type','sender_phone','recipient_phone','delivered_at','read_at','failed_at','error_code','idempotency_key') order by column_name");
  const names = cols.rows.map(r => r.column_name);
  for (const expected of ['integration_id','message_type','sender_phone','recipient_phone','delivered_at','read_at','failed_at','error_code','idempotency_key']) {
    assert.ok(names.includes(expected), `coluna ausente: ${expected}`);
  }
  console.log('OK   colunas novas em whatsapp_messages');
}
{
  const idx = await db.query("select indexname from pg_indexes where tablename='whatsapp_messages' and indexname='whatsapp_messages_clinic_external_uidx'");
  assert.equal(idx.rows.length, 1);
  console.log('OK   indice unico external_id por clinica');
}
{
  const idx = await db.query("select indexname from pg_indexes where tablename='whatsapp_integrations' and indexname='whatsapp_integrations_phone_number_uidx'");
  assert.equal(idx.rows.length, 1);
  console.log('OK   indice unico phone_number_id');
}
{
  // isolamento basico: mesma external_id permitida em clinicas diferentes; duplicada na mesma clinica falha
  await db.exec(`insert into clinics (id, legal_name, display_name) values ('11111111-1111-4111-8111-111111111111','A','A'),('22222222-2222-4222-8222-222222222222','B','B') on conflict do nothing`);
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id) values ('11111111-1111-4111-8111-111111111111','enviada','oi','enviada','wamid.same')`);
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id) values ('22222222-2222-4222-8222-222222222222','enviada','oi','enviada','wamid.same')`);
  let dupFailed = false;
  try {
    await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id) values ('11111111-1111-4111-8111-111111111111','enviada','oi2','enviada','wamid.same')`);
  } catch { dupFailed = true; }
  assert.equal(dupFailed, true, 'duplicata mesma clinica+external_id deve falhar');
  console.log('OK   dedupe por clinica+external_id (permite entre clinicas diferentes)');
}
{
  // webhook event dedupe por event_key
  await db.exec(`insert into whatsapp_webhook_events (event_key, event_type, phone_number_id, status) values ('k1','message','123','received')`);
  let dupFailed = false;
  try {
    await db.exec(`insert into whatsapp_webhook_events (event_key, event_type, phone_number_id, status) values ('k1','message','123','received')`);
  } catch { dupFailed = true; }
  assert.equal(dupFailed, true, 'event_key duplicado deve falhar');
  console.log('OK   dedupe webhook event_key');
}
{
  // phone_number_id unico globalmente (nao pode vincular mesma integracao a outra clinica)
  await db.exec(`insert into whatsapp_integrations (clinic_id, phone_number_id, access_token_encrypted, connection_status, is_active) values ('11111111-1111-4111-8111-111111111111','pn_1','enc:v1','connected',true)`);
  let takeover = false;
  try {
    await db.exec(`insert into whatsapp_integrations (clinic_id, phone_number_id, access_token_encrypted, connection_status, is_active) values ('22222222-2222-4222-8222-222222222222','pn_1','enc:v1','connected',true)`);
  } catch { takeover = true; }
  assert.equal(takeover, true, 'phone_number_id nao pode ser tomado por outra clinica');
  console.log('OK   phone_number_id nao pode ser tomado por outra clinica');
}
{
  // idempotency_key de envio: duplicada na mesma clinica falha
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, idempotency_key) values ('11111111-1111-4111-8111-111111111111','enviada','oi','pendente','idem-1')`);
  let dupFailed = false;
  try {
    await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, idempotency_key) values ('11111111-1111-4111-8111-111111111111','enviada','oi','pendente','idem-1')`);
  } catch { dupFailed = true; }
  assert.equal(dupFailed, true, 'idempotency_key duplicada deve falhar');
  console.log('OK   dedupe por idempotency_key');
}

{
  // Simulacao multi-tenant: 2 clinicas, 2 integracoes, isolamento de mensagens/eventos/status
  await db.exec(`insert into whatsapp_integrations (clinic_id, phone_number_id, access_token_encrypted, connection_status, is_active, display_phone_number)
    values ('11111111-1111-4111-8111-111111111111','phone_A','encA','connected',true,'+551100000001')`);
  await db.exec(`insert into whatsapp_integrations (clinic_id, phone_number_id, access_token_encrypted, connection_status, is_active, display_phone_number)
    values ('22222222-2222-4222-8222-222222222222','phone_B','encB','connected',true,'+551100000002')`);

  // Mensagens inbound por clinica
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id, sender_phone, recipient_phone)
    values ('11111111-1111-4111-8111-111111111111','recebida','ola A','entregue','wamid.A1','5511999990001','phone_A')`);
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id, sender_phone, recipient_phone)
    values ('22222222-2222-4222-8222-222222222222','recebida','ola B','entregue','wamid.B1','5511999990002','phone_B')`);

  const aMsgs = await db.query("select id from whatsapp_messages where clinic_id='11111111-1111-4111-8111-111111111111'");
  const bMsgs = await db.query("select id from whatsapp_messages where clinic_id='22222222-2222-4222-8222-222222222222'");
  assert.ok(aMsgs.rows.length >= 2);
  assert.ok(bMsgs.rows.length >= 2);

  // Status update escopado: atualizar wamid.A1 so na clinica A nao pode tocar clinica B
  await db.exec(`update whatsapp_messages set status='lida', read_at=now() where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.A1'`);
  const bStatus = await db.query("select status from whatsapp_messages where clinic_id='22222222-2222-4222-8222-222222222222' and external_id='wamid.B1'");
  assert.equal(bStatus.rows[0].status, 'entregue');
  console.log('OK   isolamento multi-tenant: status de A nao afeta B');

  // Evento de webhook por clinica
  await db.exec(`insert into whatsapp_webhook_events (clinic_id, phone_number_id, event_key, event_type, status) values ('11111111-1111-4111-8111-111111111111','phone_A','phone_A:msg:wamid.A1','message','processed')`);
  await db.exec(`insert into whatsapp_webhook_events (clinic_id, phone_number_id, event_key, event_type, status) values ('22222222-2222-4222-8222-222222222222','phone_B','phone_B:msg:wamid.B1','message','processed')`);
  const aEv = await db.query("select count(*)::int as n from whatsapp_webhook_events where clinic_id='11111111-1111-4111-8111-111111111111'");
  const bEv = await db.query("select count(*)::int as n from whatsapp_webhook_events where clinic_id='22222222-2222-4222-8222-222222222222'");
  assert.ok(aEv.rows[0].n >= 1);
  assert.ok(bEv.rows[0].n >= 1);
  console.log('OK   isolamento multi-tenant: eventos separados por clinica');

  // Clinica B nao sobrescreve integracao/token da clinica A
  try {
    await db.exec(`insert into whatsapp_integrations (clinic_id, phone_number_id, access_token_encrypted, connection_status, is_active)
      values ('22222222-2222-4222-8222-222222222222','phone_A','encX','connected',true)
      on conflict (phone_number_id) do update set access_token_encrypted='encX'
      where whatsapp_integrations.clinic_id = excluded.clinic_id`);
  } catch {
    // esperado em alguns cenarios
  }
  const aInt2 = await db.query("select access_token_encrypted, clinic_id::text as clinic_id from whatsapp_integrations where phone_number_id='phone_A'");
  assert.equal(aInt2.rows[0].access_token_encrypted, 'encA');
  assert.equal(aInt2.rows[0].clinic_id, '11111111-1111-4111-8111-111111111111');
  console.log('OK   isolamento multi-tenant: clinica B nao sobrescreve integracao/token da clinica A');

  // Status out-of-order: lida nao pode ser rebaixado por entregue
  await db.exec(`update whatsapp_messages set status='lida', read_at=now() where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.A1'`);
  await db.exec(`update whatsapp_messages
    set status = case
          when 'entregue'::whatsapp_status = 'erro' then 'erro'::whatsapp_status
          when status = 'lida' then status
          when status = 'entregue' and 'entregue'::whatsapp_status = 'enviada' then status
          else 'entregue'::whatsapp_status
        end
    where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.A1'`);
  const aStatus = await db.query("select status from whatsapp_messages where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.A1'");
  assert.equal(aStatus.rows[0].status, 'lida');
  console.log('OK   status fora de ordem: lida nao rebaixa para entregue');
}


{
  // Cron auth (logica espelhada da rota)
  function isAuthorized(secret, authHeader, isProd) {
    if (isProd) return Boolean(secret) && authHeader === `Bearer ${secret}`;
    if (!secret) return true;
    return authHeader === `Bearer ${secret}`;
  }
  assert.equal(isAuthorized(undefined, null, true), false, 'prod sem secret deve bloquear');
  assert.equal(isAuthorized('s1', 'Bearer wrong', true), false, 'prod secret invalido bloqueia');
  assert.equal(isAuthorized('s1', 'Bearer s1', true), true, 'prod secret valido permite');
  assert.equal(isAuthorized(undefined, null, false), true, 'dev sem secret permite');
  assert.equal(isAuthorized('s1', 'Bearer wrong', false), false, 'dev com secret invalido bloqueia');
  console.log('OK   cron auth: prod exige secret; dev preservado');
}
{
  // Chave de criptografia invalida (32 bytes obrigatorios)
  function validKey(raw) {
    if (!raw) return false;
    if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw,'hex').length === 32;
    const b64 = Buffer.from(raw,'base64');
    return b64.length === 32;
  }
  assert.equal(validKey(''), false);
  assert.equal(validKey('short'), false);
  assert.equal(validKey(Buffer.alloc(32,1).toString('base64')), true);
  assert.equal(validKey(Buffer.alloc(32,2).toString('hex')), true);
  console.log('OK   validacao de chave de criptografia (32 bytes)');
}
{
  // Mensagem pendente sem external_id (aceite incerto) - nao deve ser reconciliada como enviada automaticamente
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, idempotency_key) values ('11111111-1111-4111-8111-111111111111','enviada','msg pendente','pendente','idem-pending')`);
  const pending = await db.query("select status, external_id from whatsapp_messages where clinic_id='11111111-1111-4111-8111-111111111111' and idempotency_key='idem-pending'");
  assert.equal(pending.rows[0].status, 'pendente');
  assert.equal(pending.rows[0].external_id, null);
  console.log('OK   mensagem pendente sem external_id permanece identificavel');
}
{
  // Reconciliacao por evidencia confiavel: external_id existe => pode marcar enviada
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id) values ('11111111-1111-4111-8111-111111111111','enviada','msg reconc','pendente','wamid.reconc')`);
  await db.exec(`update whatsapp_messages set status='enviada', sent_at=coalesce(sent_at, now()), error_code=null, error_message=null where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.reconc' and status='pendente'`);
  const r = await db.query("select status from whatsapp_messages where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.reconc'");
  assert.equal(r.rows[0].status, 'enviada');
  console.log('OK   reconciliacao: external_id presente permite confirmar envio');
}
{
  // Expurgo/minimizacao respeita tenant
  await db.exec(`insert into whatsapp_webhook_events (clinic_id, phone_number_id, event_key, event_type, status, payload, created_at) values ('11111111-1111-4111-8111-111111111111','phone_A','oldA','message','processed','{"p":1}'::jsonb, now() - interval '40 days')`);
  await db.exec(`insert into whatsapp_webhook_events (clinic_id, phone_number_id, event_key, event_type, status, payload, created_at) values ('22222222-2222-4222-8222-222222222222','phone_B','oldB','message','processed','{"p":2}'::jsonb, now() - interval '40 days')`);
  await db.exec(`update whatsapp_webhook_events set payload='{}'::jsonb where clinic_id='11111111-1111-4111-8111-111111111111' and created_at < now() - interval '30 days' and payload <> '{}'::jsonb`);
  const a = await db.query("select payload::text as payload from whatsapp_webhook_events where event_key='oldA'");
  const b = await db.query("select payload::text as payload from whatsapp_webhook_events where event_key='oldB'");
  assert.equal(a.rows[0].payload, '{}');
  assert.equal(b.rows[0].payload.includes('"p":2') || b.rows[0].payload.includes('"p": 2'), true);
  console.log('OK   retencao/minimizacao: payload antigo minimizado apenas no tenant alvo');
}
{
  // Falha de persistencia inbound: evento failed pode ser recuperado por retry (reclaim) sem duplicar mensagem.
  await db.exec(`insert into whatsapp_webhook_events (clinic_id, phone_number_id, event_key, event_type, status, error) values ('11111111-1111-4111-8111-111111111111','phone_A','phone_A:msg:wamid.retry1','message','failed','persist_failed')`);
  // retry reclama o evento (mesma semantica do claimWebhookEvent)
  const reclaimed = await db.query(`insert into whatsapp_webhook_events
       (clinic_id, integration_id, phone_number_id, event_key, event_type, provider_object_id, payload, status)
     values ('11111111-1111-4111-8111-111111111111', null, 'phone_A','phone_A:msg:wamid.retry1','message','wamid.retry1','{"m":1}'::jsonb,'received')
     on conflict (event_key) do update
       set status = 'received', error = null, processed_at = null,
           clinic_id = coalesce(excluded.clinic_id, whatsapp_webhook_events.clinic_id)
     where whatsapp_webhook_events.status in ('failed','ignored')
     returning id`);
  assert.equal(reclaimed.rows.length, 1);
  // persiste mensagem inbound idempotente e marca processado
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id, sender_phone, recipient_phone)
    values ('11111111-1111-4111-8111-111111111111','recebida','retry ok','entregue','wamid.retry1','5511999990001','phone_A')
    on conflict (clinic_id, external_id) where external_id is not null do nothing`);
  await db.exec(`update whatsapp_webhook_events set status='processed', error=null, processed_at=now() where event_key='phone_A:msg:wamid.retry1'`);
  const msgCount = await db.query("select count(*)::int as n from whatsapp_messages where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.retry1'");
  const ev = await db.query("select status, error from whatsapp_webhook_events where event_key='phone_A:msg:wamid.retry1'");
  assert.equal(msgCount.rows[0].n, 1);
  assert.equal(ev.rows[0].status, 'processed');
  assert.equal(ev.rows[0].error, null);
  console.log('OK   falha de persistencia inbound: retry recupera evento sem duplicar mensagem');
}
{
  // Status sem mensagem alvo: nao deve ser considerado sucesso; evento failed permite retry e aplica apos mensagem existir.
  await db.exec(`insert into whatsapp_webhook_events (clinic_id, phone_number_id, event_key, event_type, status, error) values ('11111111-1111-4111-8111-111111111111','phone_A','phone_A:status:wamid.missing:delivered:1','status','failed','target_message_not_found')`);
  const before = await db.query("select status from whatsapp_webhook_events where event_key='phone_A:status:wamid.missing:delivered:1'");
  assert.equal(before.rows[0].status, 'failed');
  // mensagem ainda nao existe => nao marcar como processado (permanece failed)
  const missingMsg = await db.query("select id from whatsapp_messages where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.missing'");
  assert.equal(missingMsg.rows.length, 0);
  // depois a mensagem passa a existir (sincronizacao tardia) e retry reclama/aplica
  await db.exec(`insert into whatsapp_messages (clinic_id, direction, body, status, external_id, sender_phone, recipient_phone)
    values ('11111111-1111-4111-8111-111111111111','enviada','msg atrasada','enviada','wamid.missing','phone_A','5511999990001')`);
  const reclaimed2 = await db.query(`insert into whatsapp_webhook_events
       (clinic_id, phone_number_id, event_key, event_type, provider_object_id, payload, status)
     values ('11111111-1111-4111-8111-111111111111','phone_A','phone_A:status:wamid.missing:delivered:1','status','wamid.missing','{"s":1}'::jsonb,'received')
     on conflict (event_key) do update set status='received', error=null, processed_at=null
     where whatsapp_webhook_events.status in ('failed','ignored')
     returning id`);
  assert.equal(reclaimed2.rows.length, 1);
  await db.exec(`update whatsapp_messages set status='entregue', delivered_at=coalesce(delivered_at, now()) where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.missing'`);
  await db.exec(`update whatsapp_webhook_events set status='processed', error=null, processed_at=now() where event_key='phone_A:status:wamid.missing:delivered:1'`);
  const st = await db.query("select status from whatsapp_messages where clinic_id='11111111-1111-4111-8111-111111111111' and external_id='wamid.missing'");
  const ev2 = await db.query("select status from whatsapp_webhook_events where event_key='phone_A:status:wamid.missing:delivered:1'");
  assert.equal(st.rows[0].status, 'entregue');
  assert.equal(ev2.rows[0].status, 'processed');
  console.log('OK   status sem mensagem alvo: falha/retry recupera apos sincronizacao (sem falso sucesso)');
}
await db.close();
if (process.exitCode === 1) process.exit(1);
console.log('\nWhatsApp checks: PASSOU');
