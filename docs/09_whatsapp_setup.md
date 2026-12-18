# 09 - Integração WhatsApp Cloud API (Meta)

Guia completo da integração oficial do WhatsApp com o ClinicOS.

## 1. O que já está implementado

| Camada | Arquivo | Função |
|---|---|---|
| Banco | `db/migrations/048_whatsapp_integration.sql` | `whatsapp_integrations`, `whatsapp_webhook_events` + RLS |
| Banco | `db/migrations/049_whatsapp_messages_evolution.sql` | colunas de status/idempotência em `whatsapp_messages` |
| Cliente Meta | `src/lib/whatsapp/meta-client.ts` | envio de texto/template com retry + teste de conexão |
| Integrações | `src/lib/whatsapp/integration-service.ts` | CRUD por clínica, token criptografado (AES-256-GCM) |
| Mensagens | `src/lib/whatsapp/message-service.ts` | envio com janela de 24h, idempotência, log completo |
| Webhook | `src/lib/whatsapp/webhook-service.ts` | normalização, dedupe, status (enviada/entregue/lida/erro) |
| Webhook route | `src/app/api/chamador/whatsapp/webhook/route.ts` | `GET` verificação Meta + `POST` eventos assinados (HMAC) |
| Manutenção | `src/app/api/cron/whatsapp-maintenance/route.ts` | reconciliação + retenção LGPD (diário) |
| Actions | `src/lib/clinic/actions/whatsapp*.ts` | salvar/testar/ativar integração e enviar mensagens |
| UI | `src/app/(clinic)/app/whatsapp/**` | envio + histórico; `/app/whatsapp/integracao` (admin) |
| Testes | `tools/test-whatsapp.mjs` | `node tools/test-whatsapp.mjs` |

## 2. Variáveis de ambiente

| Variável | Obrigatória | Onde | Descrição |
|---|---|---|---|
| `WHATSAPP_TOKEN_ENCRYPTION_KEY` | sim | Vercel (Secret) + `.env.local` | 32 bytes (hex 64 chars) para criptografar tokens por clínica |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | sim | Vercel (Secret) + `.env.local` | token digitado na configuração do webhook na Meta |
| `META_APP_SECRET` | sim (produção) | Vercel (Secret) | valida `X-Hub-Signature-256` dos eventos |
| `META_APP_ID` | opcional | Vercel (Secret) | id do app Meta |
| `META_GRAPH_API_VERSION` | não | qualquer | padrão `v25.0` |
| `WHATSAPP_WEBHOOK_PAYLOAD_RETENTION_DAYS` | não | qualquer | retenção do payload bruto (mín. 7, padrão 30) |
| `WHATSAPP_PURGE_WEBHOOK_EVENTS` | não | qualquer | `true` habilita expurgo de eventos antigos no cron |
| `CRON_SECRET` | sim | Vercel (Secret) + `.env.local` | autentica `/api/cron/*` (obrigatório em todos os ambientes) |

> Os valores de produção são **Secrets** na Vercel (ocultos no CLI). Para lê-los:
> Vercel → projeto `clinicos` → Settings → Environment Variables.

## 3. Passos na Meta (requer ação humana)

1. Criar app em <https://developers.facebook.com> (tipo *Business*, produto **WhatsApp**).
2. Criar/associar o **WhatsApp Business Account (WABA)** e um número de telefone.
3. Em *WhatsApp → API Setup*, copiar:
   - **Phone Number ID** (obrigatório)
   - **Temporary access token** → trocar por token de longa duração (System User) depois.
4. Em *Settings → Basic*, copiar o **App Secret** → gravar como `META_APP_SECRET` na Vercel.
5. Em *WhatsApp → Configuration → Webhook*:
   - **Callback URL:** `https://clinicos-six-beta.vercel.app/api/chamador/whatsapp/webhook`
   - **Verify token:** o valor de `WHATSAPP_WEBHOOK_VERIFY_TOKEN`
   - Assinar os eventos: `messages`, `message_template_status_update`.
6. Aprovar templates de mensagem em *WhatsApp → Message Templates* (necessário para
   iniciar conversa fora da janela de 24h).

## 4. Passos no ClinicOS (portal da clínica)

1. Módulo **WhatsApp** habilitado por clínica (feito para as clínicas atuais — ver §6).
2. Entrar como `clinic_admin` em `/app/whatsapp/integracao`.
3. Colar **Phone Number ID** + **Access Token** → *Salvar configuração*.
4. *Testar conexao* (chamada segura à Graph API, sem enviar mensagem).
5. *Ativar integracao* (somente após teste OK).
6. Enviar mensagens em `/app/whatsapp`:
   - texto livre só dentro da janela de 24h (paciente respondeu);
   - fora da janela, usar **template aprovado** (campo `template`).

## 5. Manutenção automática (Vercel Cron)

`/api/cron/whatsapp-maintenance` (diário, 04:15 UTC), autenticado por `CRON_SECRET`:

1. confirma envios com `external_id` pendentes localmente (reconciliação);
2. marca envios sem confirmação após 30 min como `erro` (**nunca reenvia**);
3. minimiza payloads de webhook > 30 dias (LGPD);
4. expurga eventos antigos somente com `WHATSAPP_PURGE_WEBHOOK_EVENTS=true`.

## 6. Habilitação do módulo por clínica

O módulo `whatsapp` é um **adicional** (não vem em nenhum plano). Habilitação atual
(feita via SQL, `source='adicional'`, preço 0):

- Produção: Clínica Demonstração, Clinica Teste, Clinica Teste2.
- Local: Clínica Demonstração, Medclean.

Reverter/gerenciar: portal da plataforma → clínica → módulos
(`addClinicModuleAction` / `removeClinicModuleAction`), ou SQL:

```sql
-- remover
delete from clinic_modules
 where source = 'adicional'
   and module_id = (select id from modules where key = 'whatsapp');
```

## 7. Testes

```bash
node tools/test-whatsapp.mjs   # schema, dedupe, multi-tenant, retenção, cron auth
npm run typecheck              # tipos
```

Smoke local do webhook (servidor dev rodando):

```bash
# verificação (deve ecoar o challenge)
curl "http://localhost:3000/api/chamador/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=<VERIFY_TOKEN>&hub.challenge=123"
# manutenção do cron (deve devolver 401 sem Bearer)
curl -H "Authorization: Bearer <CRON_SECRET>" http://localhost:3000/api/cron/whatsapp-maintenance
```

## 8. Solução de problemas

| Sintoma | Causa provável |
|---|---|
| `403` na verificação do webhook | `WHATSAPP_WEBHOOK_VERIFY_TOKEN` diferente do digitado na Meta |
| `401 invalid signature` nos eventos | `META_APP_SECRET` ausente/errado na Vercel |
| `Clinica sem integracao WhatsApp ativa` | integração salva mas não ativada (ou teste falhou) |
| `Fora da janela de 24h` | usar template aprovado; a Meta rejeita texto livre |
| `WHATSAPP_TOKEN_ENCRYPTION_KEY nao configurada` | variável ausente no ambiente |
| Tela "Acesso restrito" no módulo | módulo não habilitado para a clínica (§6) |
| Webhook sem eventos | verificar assinatura do evento `messages` na Meta e URL pública |
