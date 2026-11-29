'use client';

import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { createPatientInsuranceAction } from '@/lib/clinic/actions/convenios-admin';

export function PatientInsuranceForm({
  patients,
  insurers,
  plans,
  defaultPatientId,
}: {
  patients: Array<{ id: string; name: string }>;
  insurers: Array<{ id: string; name: string }>;
  plans: Array<{ id: string; name: string }>;
  defaultPatientId?: string;
}) {
  return (
    <form action={createPatientInsuranceAction} className="grid gap-4 sm:grid-cols-2">
      <Field label="Paciente *" htmlFor="pi-patient">
        <Select id="pi-patient" name="patientId" defaultValue={defaultPatientId ?? ''} required>
          <option value="">Selecione</option>
          {patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </Field>
      <Field label="Operadora *" htmlFor="pi-insurer">
        <Select id="pi-insurer" name="insurerId" required>
          <option value="">Selecione</option>
          {insurers.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </Select>
      </Field>
      <Field label="Plano" htmlFor="pi-plan">
        <Select id="pi-plan" name="planId">
          <option value="">Selecione</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
      </Field>
      <Field label="Número da carteirinha" htmlFor="pi-card"><Input id="pi-card" name="cardNumber" /></Field>
      <Field label="Código do beneficiário" htmlFor="pi-benef"><Input id="pi-benef" name="beneficiaryCode" /></Field>
      <Field label="Tipo de vínculo" htmlFor="pi-holder">
        <Select id="pi-holder" name="holderType" defaultValue="titular">
          <option value="titular">Titular</option><option value="dependente">Dependente</option>
        </Select>
      </Field>
      <Field label="Nome do titular" htmlFor="pi-holder-name"><Input id="pi-holder-name" name="holderName" /></Field>
      <Field label="CPF do titular" htmlFor="pi-holder-cpf"><Input id="pi-holder-cpf" name="holderCpf" inputMode="numeric" /></Field>
      <Field label="Grau de parentesco" htmlFor="pi-rel"><Input id="pi-rel" name="relationship" /></Field>
      <Field label="Data de adesão" htmlFor="pi-adhesion"><Input id="pi-adhesion" name="adhesionDate" type="date" /></Field>
      <Field label="Data de validade" htmlFor="pi-expiry"><Input id="pi-expiry" name="expiryDate" type="date" /></Field>
      <label className="flex items-center gap-2 self-end pb-2 text-[15px]"><input type="checkbox" name="isPrimary" className="h-4 w-4 accent-navy-900" /> Convênio principal</label>
      <div className="sm:col-span-2"><Button type="submit">Vincular convênio</Button></div>
    </form>
  );
}
