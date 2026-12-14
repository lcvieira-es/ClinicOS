'use client';

import { useActionState } from 'react';
import { LoaderCircle, Send, MessageCircle } from 'lucide-react';
import { sendWhatsappAction } from '@/lib/clinic/actions/whatsapp';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { formatDateTime } from '@/lib/format';

interface Message {
  id: string;
  patient_id: string | null;
  patient_name: string | null;
  direction: string;
  template_key: string | null;
  body: string;
  status: string;
  sent_at: string | null;
  created_at: string;
}

interface Patient {
  id: string;
  name: string;
  phone: string | null;
}

export default function WhatsappPageClient({
  messages,
  patients,
}: {
  messages: Message[];
  patients: Patient[];
}) {
  const [state, formAction, pending] = useActionState(sendWhatsappAction, {});

  return (
    <div className="animate-fade space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">
            WhatsApp
          </h1>
          <p className="mt-1 text-xs text-ink-500">
            Envio oficial pela WhatsApp Cloud API e historico de mensagens da clinica.
          </p>
        </div>
        <a href="/app/whatsapp/integracao" className="inline-flex h-9 items-center rounded-xl border border-line px-3 text-xs font-semibold text-ink-700 hover:bg-surface-50">
          Configurar integracao
        </a>
      </div>

      <Card>
        <CardHeader
          title="Nova mensagem"
          description="Envia pela API oficial quando a integracao da clinica estiver ativa. Fora da janela de 24h, use template aprovado."
        />
        <CardBody>
          <form action={formAction} className="space-y-4">
            {state.error ? (
              <div className="rounded-xl border border-red-200 bg-danger-soft/60 px-4 py-3 text-xs font-medium text-red-700" role="alert">
                {state.error}
              </div>
            ) : null}
            {state.success ? (
              <div className="rounded-xl border border-emerald-200 bg-success-soft/60 px-4 py-3 text-xs font-medium text-emerald-700" role="status">
                {state.success}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Paciente" htmlFor="patientId">
                <Select id="patientId" name="patientId" defaultValue="">
                  <option value="">-</option>
                  {patients.map((patient) => (
                    <option key={patient.id} value={patient.id}>
                      {patient.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Telefone (com DDD) *" htmlFor="phone">
                <Input id="phone" name="phone" inputMode="tel" placeholder="11999990000" required />
              </Field>
              <Field label="Template (opcional)" htmlFor="template">
                <Input id="template" name="template" placeholder="lembrete_consulta" />
              </Field>
              <Field label="Conteudo (texto ou previa do template)" htmlFor="content" className="sm:col-span-2">
                <Input id="content" name="content" placeholder="Ola! Sua mensagem..." />
              </Field>
            </div>
            <div className="flex items-center justify-end">
              <Button type="submit" disabled={pending} size="md">
                {pending ? (
                  <>
                    <LoaderCircle className="h-4 w-4 animate-spin" strokeWidth={2} />
                    Enviando...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" strokeWidth={2} />
                    Enviar mensagem
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Historico" description={`${messages.length} mensagem(ns)`} />
        <CardBody className="p-0">
          {messages.length === 0 ? (
            <EmptyState
              icon={MessageCircle}
              title="Nenhuma mensagem registrada"
              description="As mensagens enviadas e recebidas aparecerao aqui."
              className="py-8"
            />
          ) : (
            <div className="divide-y divide-line">
              {messages.map((message) => (
                <div key={message.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-ink-900">
                      {message.patient_name ?? 'Sem paciente'}
                    </p>
                    <StatusBadge status={message.status} />
                  </div>
                  <p className="mt-1 text-xs text-ink-700">{message.body}</p>
                  <p className="mt-1 text-[10px] text-ink-400">
                    {formatDateTime(message.created_at)}
                    {message.template_key ? ` - template ${message.template_key}` : ''}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

