'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { createInsurerAction, updateInsurerAction } from '@/lib/clinic/actions/convenios-admin';
import { CepAutoFill } from '@/components/clinic/cep-auto-fill';
import { PhoneAutoFill } from '@/components/clinic/phone-auto-fill';

const entityTypes = [
  ['operadora_saude', 'Operadora de saúde'],
  ['seguradora_saude', 'Seguradora especializada em saúde'],
  ['cooperativa_medica', 'Cooperativa médica'],
  ['medicina_grupo', 'Medicina de grupo'],
  ['autogestao', 'Autogestão'],
  ['filantropica', 'Entidade filantrópica'],
  ['administradora_beneficios', 'Administradora de benefícios'],
  ['operadora_odontologica', 'Operadora odontológica'],
  ['outra', 'Outra categoria'],
];

const tabs = [
  ['identificacao', 'Identificação'],
  ['endereco', 'Endereço'],
  ['contatos', 'Contatos'],
  ['comercial', 'Dados comerciais'],
  ['documentacao', 'Documentação'],
] as const;

type Tab = (typeof tabs)[number][0];

export function InsurerForm({
  insurer,
  action,
}: {
  insurer?: {
    id: string;
    name: string;
    legal_name: string | null;
    trade_name: string | null;
    cnpj: string | null;
    ans_registration: string | null;
    entity_type: string;
    category: string | null;
    segment: string | null;
    website: string | null;
    notes: string | null;
  };
  action: 'create' | 'update';
}) {
  const [tab, setTab] = useState<Tab>('identificacao');
  const formAction = action === 'create' ? createInsurerAction : updateInsurerAction;

  return (
    <form action={formAction} className="space-y-4">
      <PhoneAutoFill />
      {action === 'update' ? <input type="hidden" name="id" value={insurer?.id} /> : null}

      <div className="flex flex-wrap gap-2 border-b border-line pb-2">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-lg px-3 py-1.5 text-[15px] font-bold transition ${
              tab === key ? 'bg-navy-900 text-white' : 'bg-sky-50 text-navy-900 hover:bg-sky-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'identificacao' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nome da operadora" htmlFor="name">
            <Input id="name" name="name" required defaultValue={insurer?.name ?? ''} placeholder="Ex.: Plano Saúde Brasil" />
          </Field>
          <Field label="Razão social" htmlFor="legalName">
            <Input id="legalName" name="legalName" defaultValue={insurer?.legal_name ?? ''} />
          </Field>
          <Field label="Nome fantasia" htmlFor="tradeName">
            <Input id="tradeName" name="tradeName" defaultValue={insurer?.trade_name ?? ''} />
          </Field>
          <Field label="CNPJ" htmlFor="cnpj">
            <Input id="cnpj" name="cnpj" inputMode="numeric" defaultValue={insurer?.cnpj ?? ''} placeholder="Somente números" />
          </Field>
          <Field label="Registro ANS" htmlFor="ansRegistration" hint="Não exigido para entidades sem registro ANS">
            <Input id="ansRegistration" name="ansRegistration" defaultValue={insurer?.ans_registration ?? ''} />
          </Field>
          <Field label="Tipo de entidade" htmlFor="entityType">
            <Select id="entityType" name="entityType" defaultValue={insurer?.entity_type ?? 'operadora_saude'}>
              {entityTypes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </Select>
          </Field>
          <Field label="Categoria" htmlFor="category">
            <Input id="category" name="category" defaultValue={insurer?.category ?? ''} />
          </Field>
          <Field label="Segmento de atuação" htmlFor="segment">
            <Input id="segment" name="segment" defaultValue={insurer?.segment ?? ''} placeholder="Ambulatorial, hospitalar, odontológica…" />
          </Field>
          <Field label="Site institucional" htmlFor="website">
            <Input id="website" name="website" type="url" defaultValue={insurer?.website ?? ''} placeholder="https://" />
          </Field>
          <Field label="Observações" htmlFor="notes">
            <Textarea id="notes" name="notes" defaultValue={insurer?.notes ?? ''} />
          </Field>
        </div>
      ) : null}

      {tab === 'endereco' ? (
        <div className="space-y-3">
          <CepAutoFill />
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="CEP" htmlFor="cep"><Input id="cep" name="cep" inputMode="numeric" placeholder="00000-000" /></Field>
            <Field label="Logradouro" htmlFor="street"><Input id="street" name="street" /></Field>
            <Field label="Número" htmlFor="number"><Input id="number" name="number" /></Field>
            <Field label="Complemento" htmlFor="complement"><Input id="complement" name="complement" /></Field>
            <Field label="Bairro" htmlFor="neighborhood"><Input id="neighborhood" name="neighborhood" /></Field>
            <Field label="Município" htmlFor="city"><Input id="city" name="city" /></Field>
            <Field label="UF" htmlFor="state"><Input id="state" name="state" maxLength={2} /></Field>
          </div>
          <p className="text-[13px] text-ink-500">Endereços adicionais (correspondência e faturamento) podem ser cadastrados na tela de detalhes da operadora.</p>
        </div>
      ) : null}

      {tab === 'contatos' ? (
        <div className="rounded-xl border border-dashed border-line bg-sky-25 p-4 text-[15px] text-ink-500">
          Após salvar a operadora, use a aba Contatos na tela de detalhes para cadastrar um ou mais contatos (comercial, credenciamento, autorizações, faturamento etc.).
        </div>
      ) : null}

      {tab === 'comercial' ? (
        <div className="rounded-xl border border-dashed border-line bg-sky-25 p-4 text-[15px] text-ink-500">
          Código do prestador, prazos de pagamento e dados bancários são configurados no contrato da operadora. Dados bancários têm acesso restrito.
        </div>
      ) : null}

      {tab === 'documentacao' ? (
        <div className="rounded-xl border border-dashed border-line bg-sky-25 p-4 text-[15px] text-ink-500">
          Contratos, aditivos e demais arquivos podem ser anexados com segurança na área Documentos após salvar a operadora.
        </div>
      ) : null}

      <div className="flex gap-2 pt-2">
        <Button type="submit">{action === 'create' ? 'Cadastrar operadora' : 'Salvar alterações'}</Button>
        {tab !== 'identificacao' ? (
          <Button type="button" variant="secondary" onClick={() => setTab('identificacao')}>Voltar à identificação</Button>
        ) : null}
      </div>
    </form>
  );
}
