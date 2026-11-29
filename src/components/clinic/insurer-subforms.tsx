'use client';

import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import {
  createInsurerAddressAction,
  createInsurerContactAction,
  uploadInsurerDocumentAction,
} from '@/lib/clinic/actions/convenios-admin';

const departments = [
  ['comercial', 'Comercial'], ['credenciamento', 'Credenciamento'],
  ['autorizacoes', 'Autorizações'], ['auditoria_medica', 'Auditoria médica'],
  ['faturamento', 'Faturamento'], ['financeiro', 'Financeiro'],
  ['atendimento_prestador', 'Atendimento ao prestador'], ['suporte_tecnico', 'Suporte técnico'],
  ['outro', 'Outro'],
];

export function AddressForm({ insurerId }: { insurerId: string }) {
  return (
    <form action={createInsurerAddressAction} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="insurerId" value={insurerId} />
      <Field label="Tipo de endereço" htmlFor="kind">
        <Select id="kind" name="kind" defaultValue="principal">
          <option value="principal">Principal</option>
          <option value="correspondencia">Correspondência</option>
          <option value="faturamento">Faturamento</option>
        </Select>
      </Field>
      <Field label="CEP" htmlFor="addr-cep"><Input id="addr-cep" name="cep" inputMode="numeric" placeholder="00000-000" /></Field>
      <Field label="Logradouro" htmlFor="street"><Input id="street" name="street" /></Field>
      <Field label="Número" htmlFor="number"><Input id="number" name="number" /></Field>
      <Field label="Complemento" htmlFor="complement"><Input id="complement" name="complement" /></Field>
      <Field label="Bairro" htmlFor="neighborhood"><Input id="neighborhood" name="neighborhood" /></Field>
      <Field label="Município" htmlFor="city"><Input id="city" name="city" /></Field>
      <Field label="UF" htmlFor="state"><Input id="state" name="state" maxLength={2} /></Field>
      <div className="sm:col-span-3"><Button type="submit">Adicionar endereço</Button></div>
    </form>
  );
}

export function ContactForm({ insurerId }: { insurerId: string }) {
  return (
    <form action={createInsurerContactAction} className="grid gap-3 sm:grid-cols-3">
      <input type="hidden" name="insurerId" value={insurerId} />
      <Field label="Nome" htmlFor="contact-name"><Input id="contact-name" name="name" required /></Field>
      <Field label="Departamento" htmlFor="department">
        <Select id="department" name="department" defaultValue="">
          <option value="">Selecione</option>
          {departments.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </Field>
      <Field label="Cargo" htmlFor="role"><Input id="role" name="role" /></Field>
      <Field label="Telefone" htmlFor="phone"><Input id="phone" name="phone" placeholder="(27) 999002233" /></Field>
      <Field label="WhatsApp" htmlFor="whatsapp"><Input id="whatsapp" name="whatsapp" /></Field>
      <Field label="E-mail" htmlFor="email"><Input id="email" name="email" type="email" /></Field>
      <Field label="Ramal" htmlFor="extension"><Input id="extension" name="extension" /></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-[15px]">
        <input type="checkbox" name="isPrimary" className="h-4 w-4 accent-navy-900" /> Contato principal
      </label>
      <div className="sm:col-span-3"><Field label="Observações" htmlFor="contact-notes"><Textarea id="contact-notes" name="notes" /></Field></div>
      <div className="sm:col-span-3"><Button type="submit">Adicionar contato</Button></div>
    </form>
  );
}

export function DocumentUploadForm({ insurerId }: { insurerId: string }) {
  return (
    <form action={uploadInsurerDocumentAction} className="grid gap-3 sm:grid-cols-2" encType="multipart/form-data">
      <input type="hidden" name="insurerId" value={insurerId} />
      <Field label="Nome do documento" htmlFor="doc-name"><Input id="doc-name" name="name" required /></Field>
      <Field label="Categoria" htmlFor="doc-category">
        <Select id="doc-category" name="category" defaultValue="contrato">
          <option value="contrato">Contrato</option>
          <option value="aditivo">Aditivo</option>
          <option value="comprovante_cadastral">Comprovante cadastral</option>
          <option value="registro_ans">Registro ANS</option>
          <option value="tabela_precos">Tabela de preços</option>
          <option value="manual_faturamento">Manual de faturamento</option>
          <option value="manual_autorizacao">Manual de autorização</option>
          <option value="outro">Outro</option>
        </Select>
      </Field>
      <Field label="Data de emissão" htmlFor="doc-issued"><Input id="doc-issued" name="issuedAt" type="date" /></Field>
      <Field label="Data de validade" htmlFor="doc-expires"><Input id="doc-expires" name="expiresAt" type="date" /></Field>
      <div className="sm:col-span-2"><Field label="Arquivo (máx. 8 MB)" htmlFor="doc-file"><Input id="doc-file" name="file" type="file" required className="block w-full text-[15px]" /></Field></div>
      <div className="sm:col-span-2"><Button type="submit">Armazenar documento</Button></div>
    </form>
  );
}
