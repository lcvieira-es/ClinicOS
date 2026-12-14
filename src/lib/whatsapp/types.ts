export type WhatsAppMessageType = "text" | "image" | "audio" | "document" | "location" | "unknown";
export type WhatsAppDirection = "enviada" | "recebida";
export type WhatsAppStatus = "pendente" | "enviada" | "entregue" | "lida" | "erro";

export interface WhatsAppIntegration {
  id: string;
  clinic_id: string;
  waba_id: string | null;
  phone_number_id: string;
  business_id: string | null;
  display_phone_number: string | null;
  verified_name: string | null;
  access_token_encrypted: string;
  token_expires_at: string | null;
  connection_status: string;
  is_active: boolean;
}

export interface NormalizedInboundMessage {
  providerMessageId: string;
  from: string;
  toPhoneNumberId: string;
  timestamp: string | null;
  type: WhatsAppMessageType;
  body: string | null;
  mediaId?: string | null;
  mediaMimeType?: string | null;
  location?: { latitude?: number; longitude?: number; name?: string; address?: string } | null;
  raw: unknown;
}

export interface NormalizedStatusUpdate {
  providerMessageId: string;
  status: "sent" | "delivered" | "read" | "failed";
  timestamp: string | null;
  recipientId: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
  raw: unknown;
}

export interface NormalizedWebhookEvent {
  phoneNumberId: string | null;
  displayPhoneNumber: string | null;
  messages: NormalizedInboundMessage[];
  statuses: NormalizedStatusUpdate[];
}

export interface SendTextInput {
  clinicId: string;
  integrationId?: string | null;
  to: string;
  body: string;
  patientId?: string | null;
  appointmentId?: string | null;
  userId?: string | null;
  templateKey?: string | null;
  idempotencyKey?: string | null;
  source?: string;
}

export interface SendTemplateInput {
  clinicId: string;
  integrationId?: string | null;
  to: string;
  templateName: string;
  languageCode?: string;
  components?: unknown[];
  patientId?: string | null;
  appointmentId?: string | null;
  userId?: string | null;
  idempotencyKey?: string | null;
  source?: string;
}

export interface SendResult {
  ok: boolean;
  messageId?: string;
  providerMessageId?: string;
  status?: WhatsAppStatus;
  error?: string;
  errorCode?: string;
}
