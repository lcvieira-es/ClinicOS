# ClinicOS + WhatsApp Business Messaging API
## Integração do Chamador de Senhas, Agendamento e Remarcação de Consultas

**Documento:** descrição técnica de uso da API oficial WhatsApp Business Cloud API (Meta Graph API) — 19/12/2026

---

## 1. Visão geral

O ClinicOS utiliza a **API oficial do WhatsApp Business (Cloud API)** — e não soluções não oficiais — como canal de comunicação operacional com pacientes. A integração é **por clínica** (multi-tenant): cada clínica possui seu próprio número de telefone registrado na Meta, com credenciais armazenadas em `whatsapp_integrations` (token criptografado em repouso, descriptografado somente no momento do envio).

**Princípios inegociáveis:**
- **Nenhuma chamada HTTP dentro de transações clínicas** — o envio é sempre assíncrono; falhas do WhatsApp nunca interrompem a chamada presencial nem um agendamento.
- **Somente templates aprovados pela Meta** para iniciar conversas fora da janela de 24h.
- **Consentimento explícito do paciente** (LGPD) antes de qualquer mensagem.
- **Idempotência em todos os envios** — nunca duplicar mensagem ao paciente.

---

## 2. Chamador de senhas × pacientes (implementado ✅)

### 2.1 Fluxo

```
Recepção clica "Chamar" no painel
        │
        ▼
Transação única (Server Action → app_chamador_enqueue_notification)
  • valida config da unidade, consentimento e preferências do paciente
  • monta a mensagem no idioma do paciente ({patient}, {ticket}, {room})
  • grava registro PENDENTE em queue_notification_logs
    idempotência: <call_id>:whatsapp
  │  (nenhuma chamada HTTP aqui)
        │
        ▼
Cron diário /api/cron/chamador-notifications (autenticado por CRON_SECRET)
  • claim atômico (FOR UPDATE SKIP LOCKED — sem processamento duplicado)
  • envio via integração oficial da clínica (Graph API /{phone_number_id}/messages)
  • template aprovado (ex.: "called") ou texto (se dentro da janela 24h)
  • máx. 5 tentativas; falhas registradas, nunca lançadas
        │
        ▼
Webhook oficial /api/chamador/whatsapp/webhook (assinatura X-Hub-Signature-256)
  • status sent → delivered → read / failed atualizam o log
  • mensagem recebida dentro da janela 24h reabre canal de resposta
```

### 2.2 Mensagem de exemplo (template `called`)

> *Olá {patient}, sua senha **{ticket}** foi chamada. Dirija-se ao {room}.*

### 2.3 Controles por clínica/unidade

| Controle | Onde |
|---|---|
| Habilitar/desabilitar, enviar na 1ª chamada e/ou na rechamada | `queue_notification_settings` (por unidade ou clínica) |
| Consentimento do paciente (canal WhatsApp, telefone E.164, revogável) | `queue_notification_consents` |
| Opt-in/opt-out por paciente + ocultar nome na mensagem (`{patient}` → "paciente") | `queue_patient_preferences` |
| Templates por idioma (`called`, `recall`, …) | `queue_whatsapp_templates` |
| Configuração da integração (número, versão da API, token) | `whatsapp_integrations` / tela *Chamador → Notificações* |

### 2.4 Garantias
- **Idempotência:** `ON CONFLICT (clinic_id, idempotency_key) DO NOTHING` — rechamada nunca duplica.
- **Privacidade:** o nome só aparece se o paciente permitiu (`display_visual`).
- **Reversibilidade:** consentimento revogado → nenhuma mensagem é enfileirada (validado no banco, na própria função SQL).

---

## 3. Agendamento de consultas (implementado ✅)

O módulo de agenda (`createAppointmentAction`) ganha gatilhos de mensagem reutilizando o
padrão já validado no chamador (`sendOfficialTemplateMessage` em
`src/lib/whatsapp/message-service.ts`). **Migration `057_appointment_notifications`**:
tabela `appointment_notifications` (RLS multi-tenant + auditoria) com as funções
`app_agenda_enqueue_notification` (enqueue) e `app_appointment_notifications_claim`
(claim atômico). Serviço: `src/lib/whatsapp/appointment-notifications.ts`.
Testes: `tools/test-appointment-notifications.mjs` (32 asserções em PGlite).

### 3.1 Confirmação de agendamento
- **Gatilho:** criação de consulta com telefone validado e consentimento ativo.
- **Template:** `appointment_confirmation` (categoria *Utility*, aprovado pela Meta), com parâmetros: nome do paciente, especialidade/profissional, data (`DD/MM/AAAA`), horário, unidade.
- **Envio:** a transação do agendamento apenas **enfileira** (tabela `appointment_notifications`,
  idempotência `<appointment_id>:confirmacao`); o envio HTTP acontece **depois do commit**
  (via `after()` do Next) e, se falhar, é retomado pelo cron diário.
- **Cancelamento:** `cancelAppointmentAction` marca as notificações ainda pendentes como
  `ignorada` na mesma transação — consulta cancelada nunca recebe mensagem.
- **Registro:** `whatsapp_messages` com `appointment_id`, status `pendente → enviada → entregue → lida` via webhook.
- **Portal do paciente:** `requestAppointmentAction` *não* dispara confirmação — ali o
  agendamento é uma **solicitação** pendente de aprovação da recepção; o lembrete (3.2)
  continua valendo se a recepção confirmar a consulta.

### 3.2 Lembrete de consulta (dia anterior)
- **Gatilho:** cron diário `/api/cron/appointment-reminders` (07:00, autenticado por
  `CRON_SECRET`) enfileira os lembretes das **consultas do dia seguinte** (fuso
  `America/Sao_Paulo`) e envia tudo que está vencido (inclusive confirmações com falha).
  Antecedência prática de ~11h a ~35h — o plano Hobby roda 1x/dia, então o lembrete é
  "na véspera" em vez de 24h exatas.
- **Template:** `appointment_reminder` com data/horário/local.
- **Janela 24h:** como é template, funciona mesmo sem interação anterior — dentro da política da Meta.
- **Regras:** só envia com consentimento ativo, telefone E.164 e opt-in do paciente;
  consulta não cancelada/finalizada; respeita opt-out. Tudo revalidado **na própria
  claim** (`app_appointment_notifications_claim`): consentimento revogado entre o
  enfileiramento e o envio é bloqueado.
- **Idempotência:** `<appointment_id>:lembrete:<AAAA-MM-DD da consulta>` — remarcação
  para outro dia gera chave nova; repetição do cron nunca duplica.
- **Retentativas:** máx. 5 tentativas (1h entre elas); após isso status `erro` com
  `last_error` auditável. Falha segura: o fluxo clínico segue sempre.

### 3.3 Resposta do paciente (webhook) — previsto ⬜
- Mensagem recebida (ex.: "SIM", "1", "POSSO") → interpretada pelo webhook → **confirma presença**
  da consulta (`appointment_status_history` registra a mudança).
- Resposta negativa → sinaliza à recepção no painel; não altera status sozinha (decisão humana).
- Toda mensagem recebida reabre a **janela de serviço de 24h**, permitindo texto livre de resposta da clínica.

### 3.4 Pré-requisitos de ativação
Nada é enviado até que a clínica cadastre os templates na tela *Chamador → Notificações*
(chave, nome do template Meta, idioma) e os marque **aprovado** apenas **depois** da
aprovação Meta. Sem cadastro, `app_agenda_enqueue_notification` retorna `NULL`
(falha segura, sem erro no agendamento). Os parâmetros do corpo seguem a ordem da
seção 3.1/3.2 — se o template aprovado na Meta usar outra quantidade/ordem de
variáveis, ajuste `buildComponents` em `src/lib/whatsapp/appointment-notifications.ts`.

---

## 4. Remarcação de consultas (previsto 🔄)

### 4.1 Paciente solicita remarcação
1. Paciente responde "QUERO REMARCAR" (ou abre conversa) → webhook registra e notifica a
   **recepção no painel** (fila de solicitações).
2. Recepção oferece horários (lista de espera / agenda livre) — **o ClinicOS não remarca sozinho**:
   a troca é validada por humano, evitando conflito de agenda.
3. Ao confirmar a troca, dispara **duas mensagens em sequência** (ambas com idempotência própria):

| # | Template | Conteúdo |
|---|---|---|
| 1 | `appointment_cancelled` | *Sua consulta de {data_antiga} às {hora} foi remarcada. Aguarde a nova confirmação.* |
| 2 | `appointment_confirmation` | *Sua nova consulta: {data_nova} às {hora_nova}, com {profissional}, {unidade}.* |

### 4.2 Remarcação pela clínica (painel)
- Idem: cancelamento/edição da consulta original → notificação automática da alteração +
  confirmação da nova data, vinculadas ao `appointment_id` e histórico em `appointment_status_history`.

### 4.3 Oferta de vaga (lista de espera)
- Vaga aberta (cancelamento/não-comparecimento) → pacientes da lista de espera com consentimento
  recebem `appointment_offer` em ordem de prioridade; **primeiro a responder "SIM" garante a vaga**
  (corrida resolvida por transação, sem duplo agendamento).

---

## 5. Governança da API (Meta + LGPD)

| Tema | Regra |
|---|---|
| **Templates** | Cada template (`appointment_confirmation`, `appointment_reminder`, `appointment_cancelled`, `appointment_offer`, `called`, `recall`) deve ser **aprovado pela Meta** antes do uso; categoria *Utility* (operações), nunca *Marketing* para dados de saúde |
| **Janela 24h** | Texto livre só responde a paciente que escreveu nas últimas 24h; fora disso, somente template |
| **Opt-in** | Consentimento por paciente (`queue_notification_consents`), revogável a qualquer momento; opt-out ("SAIR") imediato |
| **Dados sensíveis** | Mensagens nunca contêm diagnóstico, exames ou conteúdo clínico — apenas dados logísticos (senha, data, local) |
| **Segurança** | Token sempre criptografado (`WHATSAPP_TOKEN_ENCRYPTION_KEY`), nunca em log, resposta ou frontend; webhook validado por `X-Hub-Signature-256` (HMAC SHA-256, comparação `timingSafeEqual`) |
| **Idempotência** | Chave única por evento (`<id>:<tipo>`) — Meta e ClinicOS nunca duplicam mensagem |
| **Retenção** | Payloads de webhook minimizados e expurgados após 30 dias (`WHATSAPP_WEBHOOK_PAYLOAD_RETENTION_DAYS`); histórico em `whatsapp_messages` com status auditável |
| **Isolamento** | Todas as consultas escopadas por `clinic_id` (RLS) — uma clínica nunca enxerga mensagens de outra |
| **Falha segura** | Sem credenciais/Token → erro registrado, fluxo clínico segue normalmente |

---

## 6. Sequência de ativação

1. ✅ Infraestrutura: `whatsapp_integrations`, webhook assinado, criptografia, cron de envio, consentimentos (migrations 048–049 + 032).
2. ⬜ **Aprovação dos templates na Meta** (App Dashboard → WhatsApp → Message templates):
   `appointment_confirmation`, `appointment_reminder` (demais: ver seções 4.x).
3. ⬜ Teste real de envio com número homologado (credenciais via arquivo/stdin mascarado).
4. ✅ **Gatilhos de agendamento** (confirmação + lembrete) — migration 057, `after()`
   pos-commit e cron diário `appointment-reminders` (07:00); ativação depende do passo 2.
5. ⬜ Remarcação + lista de espera com oferta de vaga.
6. ⬜ Painel de métricas: taxa de entrega/leitura, no-show comparado antes/depois.

---

**Benefício esperado:** redução de faltas (lembretes + confirmação), fila mais fluida (paciente
sabe na hora que sua senha chamou), remarcação sem ligação telefônica — tudo com trilha de
auditoria e conformidade LGPD.

---

## 7. Chaves de template (referência)

| Chave (`queue_whatsapp_templates.key`) | Uso | Gatilho |
|---|---|---|
| `called` | Senha chamada | Chamada no painel (implementado) |
| `recall` | Rechamada | Rechamada no painel (implementado) |
| `appointment_confirmation` | Confirmação de agendamento | Criação de consulta (`after()` pós-commit) |
| `appointment_reminder` | Lembrete da véspera | Cron diário 07:00 |
| `appointment_cancelled` | Cancelamento/remarcação | Cancelamento ou troca de horário (previsto) |
| `appointment_offer` | Oferta de vaga | Lista de espera (previsto) |
