-- =============================================================================
-- ClinicOS - 049 - WhatsApp: evolucao de mensagens e escopo de status
-- =============================================================================
-- Aditiva/compativel. Nao altera migrations antigas.

-- 1) Evolucao de whatsapp_messages (preserva registros existentes) -----------
alter table whatsapp_messages
  add column if not exists integration_id uuid references whatsapp_integrations(id) on delete set null,
  add column if not exists message_type text,
  add column if not exists sender_phone text,
  add column if not exists recipient_phone text,
  add column if not exists delivered_at timestamptz,
  add column if not exists read_at timestamptz,
  add column if not exists failed_at timestamptz,
  add column if not exists error_code text,
  add column if not exists idempotency_key text;

create index if not exists whatsapp_messages_integration_idx
  on whatsapp_messages (integration_id, created_at desc);
create index if not exists whatsapp_messages_external_idx
  on whatsapp_messages (clinic_id, external_id)
  where external_id is not null;
-- Idempotencia: mesmo external_id nao duplica dentro da clinica.
create unique index if not exists whatsapp_messages_clinic_external_uidx
  on whatsapp_messages (clinic_id, external_id)
  where external_id is not null;
-- Idempotencia de envio interno (acao/worker).
create unique index if not exists whatsapp_messages_idempotency_uidx
  on whatsapp_messages (clinic_id, idempotency_key)
  where idempotency_key is not null;

-- 2) Escopo para status do Chamador (evita update global por provider id) ----
create index if not exists queue_notification_logs_provider_idx
  on queue_notification_logs (provider_message_id, clinic_id)
  where provider_message_id is not null;

alter table queue_notification_logs
  add column if not exists integration_id uuid references whatsapp_integrations(id) on delete set null;

create index if not exists queue_notification_logs_integration_idx
  on queue_notification_logs (integration_id, created_at desc);

insert into schema_migrations (version) values ('049_whatsapp_messages_evolution')
on conflict (version) do nothing;
