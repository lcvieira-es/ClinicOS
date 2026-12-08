import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listFinancialCategories, getTransactionById } from '@/lib/clinic/financeiro';
import { listPatientOptions } from '@/lib/clinic/patients';
import { listProfessionals } from '@/lib/clinic/professionals';
import { listUnits } from '@/lib/clinic/units';
import { createTransactionAction, updateTransactionAction, cancelTransactionAction, reverseTransactionAction } from '@/lib/clinic/actions/financeiro';
import { listPayments } from '@/lib/clinic/financeiro-etapa2';
import { registerPaymentAction } from '@/lib/clinic/actions/financeiro-etapa2';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/format';

export const metadata = { title: 'Lançamento financeiro' };

export default async function NewTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; erro?: string; msg?: string }>;
}) {
  const sp = await searchParams;
  const editId = (sp.edit ?? '').trim();
  const access = await requireModule('financeiro');
  if (!access.allowed || (!access.permissions.has('financeiro:create') && !editId)) {
    return <AccessRestricted homeHref="/app/financeiro" homeLabel="Voltar" />;
  }
  if (editId && !access.permissions.has('financeiro:edit')) {
    return <AccessRestricted homeHref="/app/financeiro" homeLabel="Voltar" />;
  }

  const user = access.user;
  const [categories, patients, professionals, units, existing] = await Promise.all([
    listFinancialCategories(user.id, user.activeClinicId),
    listPatientOptions(user.id, user.activeClinicId),
    listProfessionals(user.id, user.activeClinicId),
    listUnits(user.id, user.activeClinicId),
    editId ? getTransactionById(user.id, user.activeClinicId, editId) : Promise.resolve(null),
  ]);
  const payments = existing ? await listPayments(user.id, user.activeClinicId, existing.id) : [];

  const isEdit = Boolean(existing);
  const canMutate = !existing || (existing.status === 'pendente' || existing.status === 'atrasado');
  const canCancel = existing && (existing.status === 'pendente' || existing.status === 'atrasado') && !existing.cancelled_at;
  const canReverse = existing && existing.status === 'pago' && !existing.reversed_by_id;

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Gestão"
        title={isEdit ? 'Editar lançamento' : 'Novo lançamento'}
        description={isEdit ? 'Atualize um lançamento pendente/atrasado com rastreabilidade.' : 'Registre uma receita ou despesa.'}
        actions={
          <ButtonLink href="/app/financeiro" variant="outline" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar
          </ButtonLink>
        }
      />

      {sp.erro ? <Alert variant="danger" className="mb-4">{decodeURIComponent(sp.erro)}</Alert> : null}
      {sp.msg ? <Alert variant="success" className="mb-4">{decodeURIComponent(sp.msg)}</Alert> : null}

      {existing ? (
        <Card className="mb-4">
          <CardBody className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-semibold text-navy-900">Status atual:</span>
            <StatusBadge status={existing.status} />
            <span className="text-ink-500">Valor: <strong className="text-navy-900">{formatCurrency(existing.amount)}</strong></span>
            <span className="text-ink-500">Criado em: {formatDateTime(existing.created_at)}</span>
            {existing.updated_by_name ? <span className="text-ink-500">Atualizado por: {existing.updated_by_name}</span> : null}
            {existing.cancel_reason ? <span className="text-danger">Motivo: {existing.cancel_reason}</span> : null}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardBody>
          <form action={isEdit ? updateTransactionAction : createTransactionAction} className="space-y-4">
            {isEdit ? <input type="hidden" name="transactionId" value={existing!.id} /> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tipo *" htmlFor="type">
                <Select id="type" name="type" required defaultValue={existing?.type ?? 'receita'} disabled={!canMutate}>
                  <option value="receita">Receita</option>
                  <option value="despesa">Despesa</option>
                </Select>
              </Field>
              <Field label="Categoria" htmlFor="categoryId">
                <Select id="categoryId" name="categoryId" defaultValue={existing?.category_id ?? ''} disabled={!canMutate}>
                  <option value="">Sem categoria</option>
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>{category.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Descrição *" htmlFor="description" className="sm:col-span-2">
                <Input id="description" name="description" required minLength={2} maxLength={300} defaultValue={existing?.description ?? ''} disabled={!canMutate} />
              </Field>
              <Field label="Valor (R$) *" htmlFor="amount">
                <Input id="amount" name="amount" inputMode="decimal" required placeholder="350,00" defaultValue={existing ? String(existing.amount).replace('.', ',') : ''} disabled={!canMutate} />
              </Field>
              <Field label="Vencimento *" htmlFor="dueDate">
                <Input id="dueDate" name="dueDate" type="date" required defaultValue={existing?.due_date ?? ''} disabled={!canMutate} />
              </Field>
              <Field label="Competência *" htmlFor="competenceDate">
                <Input id="competenceDate" name="competenceDate" type="date" required defaultValue={existing?.competence_date ?? existing?.due_date ?? ''} disabled={!canMutate} />
              </Field>
              <Field label="Forma de pagamento" htmlFor="paymentMethod">
                <Select id="paymentMethod" name="paymentMethod" defaultValue={existing?.payment_method ?? ''} disabled={!canMutate}>
                  <option value="">—</option>
                  <option value="pix">Pix</option>
                  <option value="dinheiro">Dinheiro</option>
                  <option value="cartao_credito">Cartão de crédito</option>
                  <option value="cartao_debito">Cartão de débito</option>
                  <option value="boleto">Boleto</option>
                  <option value="convenio">Convênio</option>
                  <option value="transferencia">Transferência</option>
                  <option value="outro">Outro</option>
                </Select>
              </Field>
              <Field label="Paciente" htmlFor="patientId">
                <Select id="patientId" name="patientId" defaultValue={existing?.patient_id ?? ''} disabled={!canMutate}>
                  <option value="">—</option>
                  {patients.map((patient) => <option key={patient.id} value={patient.id}>{patient.name}</option>)}
                </Select>
              </Field>
              <Field label="Profissional" htmlFor="professionalId">
                <Select id="professionalId" name="professionalId" defaultValue={existing?.professional_id ?? ''} disabled={!canMutate}>
                  <option value="">—</option>
                  {professionals.map((professional) => <option key={professional.id} value={professional.id}>{professional.full_name}</option>)}
                </Select>
              </Field>
              <Field label="Unidade" htmlFor="unitId">
                <Select id="unitId" name="unitId" defaultValue={existing?.unit_id ?? ''} disabled={!canMutate}>
                  <option value="">—</option>
                  {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
                </Select>
              </Field>
              {!isEdit ? (
                <Field label="Origem" htmlFor="originType">
                  <Select id="originType" name="originType" defaultValue="manual">
                    <option value="manual">Manual</option>
                    <option value="consulta">Consulta</option>
                    <option value="procedimento">Procedimento</option>
                    <option value="convenio">Convênio</option>
                    <option value="estoque">Estoque</option>
                    <option value="contrato">Contrato</option>
                    <option value="integracao_externa">Integração externa</option>
                  </Select>
                </Field>
              ) : (
                <Field label="Origem" htmlFor="originType">
                  <Input id="originType" name="originType" value={existing?.origin_type ?? 'manual'} readOnly disabled />
                </Field>
              )}
              <Field label="Observações" htmlFor="notes" className="sm:col-span-2">
                <Input id="notes" name="notes" defaultValue={existing?.notes ?? ''} disabled={!canMutate} />
              </Field>
              {!isEdit ? <input type="hidden" name="idempotencyKey" value={crypto.randomUUID()} /> : null}
            </div>

            {canMutate ? (
              <div className="flex items-center justify-end">
                <button type="submit" className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800">
                  {isEdit ? 'Salvar alterações' : 'Criar lançamento'}
                </button>
              </div>
            ) : (
              <Alert variant="warning">Este lançamento não pode ser editado porque está {existing?.status === 'pago' ? 'pago/liquidado' : 'cancelado'}. Use estorno quando aplicável.</Alert>
            )}
          </form>
        </CardBody>
      </Card>

      {existing && (canCancel || canReverse) ? (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {canCancel ? (
            <Card>
              <CardHeader title="Cancelar lançamento" description="Cancelamento com justificativa (mantém histórico)." />
              <CardBody>
                <form action={cancelTransactionAction} className="space-y-3">
                  <input type="hidden" name="transactionId" value={existing.id} />
                  <Field label="Justificativa *" htmlFor="cancelReason">
                    <textarea id="cancelReason" name="reason" required minLength={3} className="min-h-[96px] w-full rounded-xl border border-line bg-white px-3 py-2 text-sm" placeholder="Descreva o motivo do cancelamento" />
                  </Field>
                  <button type="submit" className="rounded-xl bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700">Cancelar lançamento</button>
                </form>
              </CardBody>
            </Card>
          ) : null}
          {canReverse ? (
            <Card>
              <CardHeader title="Estornar lançamento pago" description="Gera lançamento de reversão rastreável e marca o original como estornado." />
              <CardBody>
                <form action={reverseTransactionAction} className="space-y-3">
                  <input type="hidden" name="transactionId" value={existing.id} />
                  <Field label="Justificativa do estorno *" htmlFor="reverseReason">
                    <textarea id="reverseReason" name="reason" required minLength={3} className="min-h-[96px] w-full rounded-xl border border-line bg-white px-3 py-2 text-sm" placeholder="Descreva o motivo do estorno" />
                  </Field>
                  <button type="submit" className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Confirmar estorno</button>
                </form>
              </CardBody>
            </Card>
          ) : null}
        </div>
      ) : null}

      {existing && (existing.status === 'pendente' || existing.status === 'atrasado') ? (
        <Card className="mt-4">
          <CardHeader title="Baixa parcial / registrar pagamento" description="Registre liquidações parciais ou totais. O saldo é controlado automaticamente." />
          <CardBody className="space-y-4">
            <form action={registerPaymentAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="transactionId" value={existing.id} />
              <Field label="Valor do pagamento (R$) *" htmlFor="payAmount"><Input id="payAmount" name="amount" required placeholder="0,00" /></Field>
              <Field label="Data do pagamento *" htmlFor="payDate"><Input id="payDate" name="paidAt" type="date" required defaultValue={new Date().toISOString().slice(0,10)} /></Field>
              <Field label="Forma" htmlFor="payMethod"><Select id="payMethod" name="paymentMethod" defaultValue={existing.payment_method ?? ''}><option value="">—</option><option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="cartao_credito">Cartão crédito</option><option value="cartao_debito">Cartão débito</option><option value="boleto">Boleto</option><option value="transferencia">Transferência</option><option value="outro">Outro</option></Select></Field>
              <Field label="Observação" htmlFor="payNotes"><Input id="payNotes" name="notes" /></Field>
              <input type="hidden" name="idempotencyKey" value={crypto.randomUUID()} />
              <div className="sm:col-span-2"><button type="submit" className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Registrar pagamento</button></div>
            </form>
            {payments.length > 0 ? (
              <div className="overflow-auto">
                <table className="min-w-full text-sm"><thead><tr className="text-left text-ink-400"><th className="py-2 pr-3">Data</th><th className="py-2 pr-3">Valor</th><th className="py-2 pr-3">Forma</th><th className="py-2">Obs.</th></tr></thead>
                  <tbody>{payments.map((p) => <tr key={p.id} className="border-t border-line/70"><td className="py-2 pr-3">{formatDate(p.paid_at)}</td><td className="py-2 pr-3 font-medium">{formatCurrency(p.amount)}</td><td className="py-2 pr-3">{p.payment_method ?? '—'}</td><td className="py-2">{p.notes ?? '—'}</td></tr>)}</tbody>
                </table>
              </div>
            ) : <p className="text-sm text-ink-500">Nenhum pagamento registrado.</p>}
          </CardBody>
        </Card>
      ) : null}

      {existing ? (
        <Card className="mt-4">
          <CardHeader title="Histórico / rastreabilidade" description="Dados de auditoria do lançamento." />
          <CardBody>
            <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <div><dt className="text-ink-400">Origem</dt><dd className="font-medium text-navy-900">{existing.origin_type}{existing.origin_id ? ` (${existing.origin_id})` : ''}</dd></div>
              <div><dt className="text-ink-400">Criado por</dt><dd className="font-medium text-navy-900">{existing.created_by_name ?? '—'}</dd></div>
              <div><dt className="text-ink-400">Atualizado por</dt><dd className="font-medium text-navy-900">{existing.updated_by_name ?? '—'}</dd></div>
              <div><dt className="text-ink-400">Cancelado em</dt><dd className="font-medium text-navy-900">{formatDateTime(existing.cancelled_at)}</dd></div>
              <div><dt className="text-ink-400">Cancelado por</dt><dd className="font-medium text-navy-900">{existing.cancelled_by_name ?? '—'}</dd></div>
              <div><dt className="text-ink-400">Tipo cancelamento</dt><dd className="font-medium text-navy-900">{existing.cancel_type ?? '—'}</dd></div>
              <div><dt className="text-ink-400">ID reversão</dt><dd className="font-medium text-navy-900">{existing.reversed_by_id ?? '—'}</dd></div>
              <div><dt className="text-ink-400">Reversão de</dt><dd className="font-medium text-navy-900">{existing.reversal_of_id ?? '—'}</dd></div>
              <div><dt className="text-ink-400">Chave idempotência</dt><dd className="font-medium text-navy-900 break-all">{existing.idempotency_key ?? '—'}</dd></div>
            </dl>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
