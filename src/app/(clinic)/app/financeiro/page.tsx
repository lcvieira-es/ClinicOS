import Link from 'next/link';
import { Plus, Wallet, Pencil, RotateCcw, Ban, FileText } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listTransactionsPage, getFinancialSummary, listFinancialCategories, canCancelTransaction, canEditTransaction, canReverseTransaction, canSettleTransaction } from '@/lib/clinic/financeiro';
import { listPatientOptions } from '@/lib/clinic/patients';
import { listProfessionals } from '@/lib/clinic/professionals';
import { listUnits } from '@/lib/clinic/units';
import { settleTransactionAction, cancelTransactionAction, reverseTransactionAction } from '@/lib/clinic/actions/financeiro';
import { issueCreditNoteAction } from '@/lib/clinic/actions/financeiro-etapa14';
import { getAgingSummary, listCashSessions, listSuppliers } from '@/lib/clinic/financeiro-etapa2';
import { createSupplierAction, createInstallmentsAction, openCashSessionAction, closeCashSessionAction, addCashMovementAction } from '@/lib/clinic/actions/financeiro-etapa2';
import { listBankAccounts, listBankTransactions } from '@/lib/clinic/financeiro-banco';
import { createBankAccountAction, createBankTransactionAction, createBankTransferAction, reconcileBankTransactionAction } from '@/lib/clinic/actions/financeiro-banco';
import { listPayouts, listUnbilledAppointments } from '@/lib/clinic/financeiro-etapa4';
import { generateAppointmentChargeAction, createPayoutAction, markPayoutPaidAction } from '@/lib/clinic/actions/financeiro-etapa4';
import { listPayoutRules, listPayoutItems, type PayoutDetailItem, type PayoutRuleItem } from '@/lib/clinic/financeiro-etapa5';
import { createPayoutRuleAction, togglePayoutRuleAction, createDetailedPayoutAction, updatePayoutAdjustmentsAction, addPayoutItemAction, removePayoutItemAction, cancelPayoutAction } from '@/lib/clinic/actions/financeiro-etapa5';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { Field, Input, Select } from '@/components/ui/input';
import { Table, TableShell, Td, Th } from '@/components/ui/table';
import { Alert } from '@/components/ui/alert';
import { StatCard } from '@/components/ui/stat-card';
import { formatCurrency, formatDate } from '@/lib/format';

export const metadata = { title: 'Financeiro' };

type Sp = {
  tipo?: string; status?: string; de?: string; ate?: string; unidade?: string; categoria?: string;
  paciente?: string; profissional?: string; q?: string; page?: string; msg?: string; erro?: string;
};

function buildHref(sp: Sp, patch: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  const merged = { ...sp, ...patch };
  for (const [k, v] of Object.entries(merged)) {
    if (!v || k === 'msg' || k === 'erro') continue;
    q.set(k, v);
  }
  const s = q.toString();
  return s ? `/app/financeiro?${s}` : '/app/financeiro';
}

export default async function FinanceiroPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const access = await requireModule('financeiro');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const sp = await searchParams;
  const user = access.user;
  const canCreate = access.permissions.has('financeiro:create');
  const canEdit = access.permissions.has('financeiro:edit');
  const canExport = access.permissions.has('financeiro:export');
  const page = Math.max(1, Number(sp.page ?? '1') || 1);

  const [txResult, summary, categories, patients, professionals, units, aging, suppliers, cashSessions, bankAccounts, bankTxs, payouts, unbilled] = await Promise.all([
    listTransactionsPage(user.id, user.activeClinicId, {
      type: sp.tipo, status: sp.status, from: sp.de, to: sp.ate,
      unitId: sp.unidade, categoryId: sp.categoria, patientId: sp.paciente, professionalId: sp.profissional,
      q: sp.q, page, pageSize: 20,
    }),
    getFinancialSummary(user.id, user.activeClinicId),
    listFinancialCategories(user.id, user.activeClinicId),
    listPatientOptions(user.id, user.activeClinicId),
    listProfessionals(user.id, user.activeClinicId),
    listUnits(user.id, user.activeClinicId),
    getAgingSummary(user.id, user.activeClinicId),
    listSuppliers(user.id, user.activeClinicId),
    listCashSessions(user.id, user.activeClinicId),
    listBankAccounts(user.id, user.activeClinicId),
    listBankTransactions(user.id, user.activeClinicId),
    listPayouts(user.id, user.activeClinicId),
    listUnbilledAppointments(user.id, user.activeClinicId),
  ]);

  const { items: transactions, total, pageSize } = txResult;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Exporta com os mesmos filtros aplicados na tela.
  const exportQs = new URLSearchParams();
  for (const [key, value] of Object.entries({
    de: sp.de, ate: sp.ate, tipo: sp.tipo, status: sp.status, unidade: sp.unidade,
    categoria: sp.categoria, paciente: sp.paciente, profissional: sp.profissional, q: sp.q,
  })) {
    if (value) exportQs.set(key, value);
  }
  const exportQueryString = exportQs.toString();
  const exportHref = `/api/financeiro/export?type=transactions${exportQueryString ? `&${exportQueryString}` : ''}`;

  const [payoutRules, payoutItems] = await Promise.all([
    listPayoutRules(user.id, user.activeClinicId),
    listPayoutItems(user.id, user.activeClinicId, payouts.map((p) => p.id)),
  ]);
  const itemsByPayout = payoutItems.reduce<Record<string, PayoutDetailItem[]>>((acc, item) => {
    (acc[item.payout_id] ??= []).push(item);
    return acc;
  }, {});

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Gestão"
        title="Financeiro"
        description="Lançamentos de receitas e despesas com rastreabilidade."
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/app/financeiro/relatorios" variant="outline" size="md">
              Relatórios
            </ButtonLink>
            <ButtonLink href="/app/financeiro/cobrancas" variant="outline" size="md">
              Cobranças
            </ButtonLink>
            <ButtonLink href="/app/financeiro/recorrencias" variant="outline" size="md">
              Recorrências
            </ButtonLink>
            {canExport ? (
              <a className="inline-flex items-center rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25" href={exportHref}>Exportar (CSV)</a>
            ) : null}
            {canCreate ? (
              <ButtonLink href="/app/financeiro/novo" size="md">
                <Plus className="h-4 w-4" />
                Novo lançamento
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      {sp.erro ? <Alert variant="danger" className="mb-4">{decodeURIComponent(sp.erro)}</Alert> : null}
      {sp.msg ? <Alert variant="success" className="mb-4">{decodeURIComponent(sp.msg)}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Receitas do mês (realizadas)" value={formatCurrency(summary.revenueMonth)} icon={Wallet} tone="success" />
        <StatCard label="Despesas do mês (realizadas)" value={formatCurrency(summary.expenseMonth)} icon={Wallet} tone="danger" />
        <StatCard label="A receber (em aberto)" value={formatCurrency(summary.receivableOpen)} hint={`Vencido: ${formatCurrency(summary.overdueReceivable)}`} icon={Wallet} tone="warning" />
        <StatCard label="A pagar (em aberto)" value={formatCurrency(summary.payableOpen)} hint={`Vencido: ${formatCurrency(summary.overduePayable)}`} icon={Wallet} tone="info" />
      </div>

      <Card className="mt-5">
        <CardBody className="!p-4">
          <form method="get" action="/app/financeiro" className="grid gap-2 md:grid-cols-4 xl:grid-cols-8 items-end">
            <Field label="De" htmlFor="de"><Input id="de" name="de" type="date" defaultValue={sp.de ?? ''} /></Field>
            <Field label="Até" htmlFor="ate"><Input id="ate" name="ate" type="date" defaultValue={sp.ate ?? ''} /></Field>
            <Field label="Tipo" htmlFor="tipo">
              <Select id="tipo" name="tipo" defaultValue={sp.tipo ?? ''}>
                <option value="">Todos os tipos</option>
                <option value="receita">Receita</option>
                <option value="despesa">Despesa</option>
              </Select>
            </Field>
            <Field label="Status" htmlFor="status">
              <Select id="status" name="status" defaultValue={sp.status ?? ''}>
                <option value="">Todos os status</option>
                <option value="pendente">Pendente</option>
                <option value="pago">Pago</option>
                <option value="atrasado">Atrasado</option>
                <option value="cancelado">Cancelado</option>
              </Select>
            </Field>
            <Field label="Unidade" htmlFor="unidade">
              <Select id="unidade" name="unidade" defaultValue={sp.unidade ?? ''}>
                <option value="">Todas</option>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </Select>
            </Field>
            <Field label="Categoria" htmlFor="categoria">
              <Select id="categoria" name="categoria" defaultValue={sp.categoria ?? ''}>
                <option value="">Todas</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Paciente" htmlFor="paciente">
              <Select id="paciente" name="paciente" defaultValue={sp.paciente ?? ''}>
                <option value="">Todos</option>
                {patients.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            </Field>
            <Field label="Profissional" htmlFor="profissional">
              <Select id="profissional" name="profissional" defaultValue={sp.profissional ?? ''}>
                <option value="">Todos</option>
                {professionals.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </Select>
            </Field>
            <div className="md:col-span-3 xl:col-span-6">
              <Field label="Busca (descrição/observação)" htmlFor="q"><Input id="q" name="q" defaultValue={sp.q ?? ''} placeholder="Ex.: consulta, aluguel..." /></Field>
            </div>
            <div className="md:col-span-1 xl:col-span-2 flex gap-2">
              <button type="submit" className="inline-flex h-10 items-center justify-center rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white hover:bg-navy-800">Filtrar</button>
              <Link href="/app/financeiro" className="inline-flex h-10 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-700 hover:bg-sky-25">Limpar</Link>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card className="mt-4">
        <CardHeader title="Lançamentos" description={`${total} registro(s) • página ${page} de ${totalPages}`} />
        <CardBody className="p-0">
          {transactions.length === 0 ? (
            <EmptyState icon={Wallet} title="Nenhum lançamento encontrado" description="Ajuste os filtros ou crie um novo lançamento." className="py-8" />
          ) : (
            <TableShell>
              <Table>
                <thead>
                  <tr>
                    <Th>Vencimento</Th>
                    <Th>Descrição</Th>
                    <Th className="hidden lg:table-cell">Categoria</Th>
                    <Th className="hidden xl:table-cell">Unidade</Th>
                    <Th>Tipo</Th>
                    <Th>Status</Th>
                    <Th className="text-right">Valor</Th>
                    {canEdit ? <Th className="text-right">Ações</Th> : null}
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((transaction) => (
                    <tr key={transaction.id} className="align-top">
                      <Td>
                        <div>{formatDate(transaction.due_date)}</div>
                        {transaction.paid_at ? <div className="text-[10px] text-ink-400">Pago em {formatDate(transaction.paid_at)}</div> : null}
                      </Td>
                      <Td>
                        <p className="text-xs font-bold text-ink-900">{transaction.description}</p>
                        <div className="mt-0.5 space-y-0.5 text-[10px] text-ink-400">
                          {transaction.patient_name ? <p>Paciente: {transaction.patient_name}</p> : null}
                          {transaction.professional_name ? <p>Profissional: {transaction.professional_name}</p> : null}
                          {transaction.cancel_reason ? <p className="text-danger">Motivo: {transaction.cancel_reason}</p> : null}
                          {transaction.origin_type && transaction.origin_type !== 'manual' ? <p>Origem: {transaction.origin_type}</p> : null}
                        </div>
                      </Td>
                      <Td className="hidden lg:table-cell"><span className="text-xs text-ink-600">{transaction.category_name ?? '—'}</span></Td>
                      <Td className="hidden xl:table-cell"><span className="text-xs text-ink-600">{transaction.unit_name ?? '—'}</span></Td>
                      <Td><Badge tone={transaction.type === 'receita' ? 'success' : 'danger'}>{transaction.type}</Badge></Td>
                      <Td>
                        <div className="space-y-1">
                          <StatusBadge status={transaction.status} />
                          {transaction.cancel_type === 'estorno' ? <div className="text-[10px] font-semibold text-danger">Estornado</div> : null}
                          {transaction.cancel_type === 'nota_credito' ? <div className="text-[10px] font-semibold text-danger">Nota de crédito</div> : null}
                        </div>
                      </Td>
                      <Td className="text-right font-semibold text-navy-900">{formatCurrency(transaction.amount)}</Td>
                      {canEdit ? (
                        <Td className="text-right">
                          <div className="flex flex-col items-end gap-1.5">
                            {canEditTransaction(transaction) ? (
                              <Link href={`/app/financeiro/novo?edit=${transaction.id}`} className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[10px] font-semibold text-ink-700 hover:bg-sky-25">
                                <Pencil className="h-3 w-3" /> Editar
                              </Link>
                            ) : null}
                            {canSettleTransaction(transaction) ? (
                              <form action={settleTransactionAction}>
                                <input type="hidden" name="transactionId" value={transaction.id} />
                                <button type="submit" className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-emerald-700">Baixar</button>
                              </form>
                            ) : null}
                            {canCancelTransaction(transaction) ? (
                              <details className="text-left">
                                <summary className="cursor-pointer list-none rounded-lg border border-amber-200 px-2 py-1 text-[10px] font-semibold text-amber-700 hover:bg-amber-50">Cancelar</summary>
                                <form action={cancelTransactionAction} className="mt-2 w-56 space-y-2 rounded-xl border border-line bg-white p-2 shadow-sm">
                                  <input type="hidden" name="transactionId" value={transaction.id} />
                                  <label className="block text-[10px] font-semibold text-ink-600">Justificativa *
                                    <textarea name="reason" required minLength={3} className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" rows={2} />
                                  </label>
                                  <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-amber-700"><Ban className="h-3 w-3" /> Confirmar cancelamento</button>
                                </form>
                              </details>
                            ) : null}
                            {canReverseTransaction(transaction) ? (
                              <details className="text-left">
                                <summary className="cursor-pointer list-none rounded-lg border border-red-200 px-2 py-1 text-[10px] font-semibold text-red-700 hover:bg-red-50">Estornar</summary>
                                <form action={reverseTransactionAction} className="mt-2 w-56 space-y-2 rounded-xl border border-line bg-white p-2 shadow-sm">
                                  <input type="hidden" name="transactionId" value={transaction.id} />
                                  <label className="block text-[10px] font-semibold text-ink-600">Justificativa do estorno *
                                    <textarea name="reason" required minLength={3} className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" rows={2} />
                                  </label>
                                  <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-700"><RotateCcw className="h-3 w-3" /> Confirmar estorno</button>
                                </form>
                              </details>
                            ) : null}
                            {canReverseTransaction(transaction) && !transaction.reversal_of_id ? (
                              <details className="text-left">
                                <summary className="cursor-pointer list-none rounded-lg border border-sky-200 px-2 py-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-50">Nota de crédito</summary>
                                <form action={issueCreditNoteAction} className="mt-2 w-56 space-y-2 rounded-xl border border-line bg-white p-2 shadow-sm">
                                  <input type="hidden" name="transactionId" value={transaction.id} />
                                  <label className="block text-[10px] font-semibold text-ink-600">Justificativa *
                                    <textarea name="reason" required minLength={3} className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" rows={2} />
                                  </label>
                                  <button type="submit" className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2 py-1 text-[10px] font-semibold text-white hover:bg-navy-800"><FileText className="h-3 w-3" /> Emitir nota de crédito</button>
                                </form>
                              </details>
                            ) : null}
                          </div>
                        </Td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </Table>
            </TableShell>
          )}
        </CardBody>
      </Card>

      <div className="mt-4 flex items-center justify-between gap-3 text-sm text-ink-600">
        <div>Mostrando {transactions.length} de {total} registro(s).</div>
        <div className="flex items-center gap-2">
          <Link href={buildHref(sp, { page: String(Math.max(1, page - 1)) })} aria-disabled={page <= 1} className={`rounded-xl border px-3 py-2 font-semibold ${page <= 1 ? 'pointer-events-none border-line/60 text-ink-300' : 'border-line bg-white hover:bg-sky-25'}`}>Anterior</Link>
          <span className="px-2">Página {page} / {totalPages}</span>
          <Link href={buildHref(sp, { page: String(Math.min(totalPages, page + 1)) })} aria-disabled={page >= totalPages} className={`rounded-xl border px-3 py-2 font-semibold ${page >= totalPages ? 'pointer-events-none border-line/60 text-ink-300' : 'border-line bg-white hover:bg-sky-25'}`}>Próxima</Link>
        </div>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Aging (inadimplência / vencimentos)" description="Em aberto por faixa de vencimento (saldo estimado)." />
          <CardBody className="grid gap-3 sm:grid-cols-2 text-sm">
            <div className="rounded-xl border border-line p-3"><p className="font-semibold text-navy-900">A receber</p><p>Em dia: {formatCurrency(aging.receivable.current)}</p><p>1-30 dias: {formatCurrency(aging.receivable.d1_30)}</p><p>31-60 dias: {formatCurrency(aging.receivable.d31_60)}</p><p>61+ dias: {formatCurrency(aging.receivable.d61p)}</p></div>
            <div className="rounded-xl border border-line p-3"><p className="font-semibold text-navy-900">A pagar</p><p>Em dia: {formatCurrency(aging.payable.current)}</p><p>1-30 dias: {formatCurrency(aging.payable.d1_30)}</p><p>31-60 dias: {formatCurrency(aging.payable.d31_60)}</p><p>61+ dias: {formatCurrency(aging.payable.d61p)}</p></div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Parcelamento (AP/AR)" description="Gera parcelas mensais como lançamentos rastreáveis." />
          <CardBody>
            {canCreate ? (
              <form action={createInstallmentsAction} className="grid gap-2 sm:grid-cols-2">
                <Field label="Tipo" htmlFor="ipType"><Select id="ipType" name="type" defaultValue="receita"><option value="receita">Receita</option><option value="despesa">Despesa</option></Select></Field>
                <Field label="Parcelas" htmlFor="ipCount"><Input id="ipCount" name="installments" type="number" min={2} max={120} defaultValue={2} required /></Field>
                <Field label="Descrição *" htmlFor="ipDesc" className="sm:col-span-2"><Input id="ipDesc" name="description" required /></Field>
                <Field label="Valor total (R$) *" htmlFor="ipTotal"><Input id="ipTotal" name="totalAmount" required placeholder="1200,00" /></Field>
                <Field label="1º vencimento *" htmlFor="ipDue"><Input id="ipDue" name="firstDueDate" type="date" required /></Field>
                <Field label="Competência" htmlFor="ipComp"><Input id="ipComp" name="competenceDate" type="date" /></Field>
                <Field label="Fornecedor (nome)" htmlFor="ipSupplier"><Input id="ipSupplier" name="supplierName" /></Field>
                <Field label="Nº documento" htmlFor="ipDoc"><Input id="ipDoc" name="documentNumber" /></Field>
                <Field label="Categoria" htmlFor="ipCat"><Select id="ipCat" name="categoryId" defaultValue=""><option value="">Sem</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
                <div className="sm:col-span-2"><button type="submit" className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800">Gerar parcelas</button></div>
              </form>
            ) : <p className="text-sm text-ink-500">Sem permissão para criar.</p>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Fornecedores" description="Cadastro simples para contas a pagar." />
          <CardBody>
            {canCreate ? (
              <form action={createSupplierAction} className="grid gap-2 sm:grid-cols-2">
                <Field label="Nome *" htmlFor="supName"><Input id="supName" name="name" required /></Field>
                <Field label="Documento" htmlFor="supDoc"><Input id="supDoc" name="document" /></Field>
                <Field label="E-mail" htmlFor="supEmail"><Input id="supEmail" name="email" type="email" /></Field>
                <Field label="Telefone" htmlFor="supPhone"><Input id="supPhone" name="phone" /></Field>
                <div className="sm:col-span-2"><button type="submit" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25">Salvar fornecedor</button></div>
              </form>
            ) : null}
            {suppliers.length > 0 && <ul className="mt-3 space-y-1 text-sm text-ink-700">{suppliers.slice(0, 10).map((s) => <li key={s.id}>• {s.name}{s.document ? ` (${s.document})` : ''}</li>)}</ul>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Caixa / Tesouraria" description="Abertura, fechamento e movimentos básicos (sangria/suprimento)." />
          <CardBody className="space-y-4">
            {canCreate ? (
              <form action={openCashSessionAction} className="grid gap-2 sm:grid-cols-2">
                <Field label="Nome do caixa" htmlFor="cxName"><Input id="cxName" name="name" placeholder="Caixa principal" /></Field>
                <Field label="Saldo inicial (R$)" htmlFor="cxOpen"><Input id="cxOpen" name="openingAmount" defaultValue="0,00" /></Field>
                <Field label="Unidade" htmlFor="cxUnit"><Select id="cxUnit" name="unitId" defaultValue=""><option value="">Sem unidade</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
                <div className="flex items-end"><button type="submit" className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800">Abrir caixa</button></div>
              </form>
            ) : null}
            {cashSessions.length > 0 ? (
              <div className="space-y-2">
                {cashSessions.slice(0, 5).map((s) => (
                  <div key={s.id} className="rounded-xl border border-line p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div><span className="font-semibold text-navy-900">{s.name}</span> <span className="text-ink-400">({s.status})</span> {s.unit_name ? <span className="text-ink-400">• {s.unit_name}</span> : null}</div>
                      <div className="text-ink-500">Abertura: {formatCurrency(s.opening_amount)} {s.closing_amount ? ` • Fechamento: ${formatCurrency(s.closing_amount)}` : ''}</div>
                    </div>
                    {s.status === 'aberto' ? (
                      <div className="mt-2 grid gap-2 md:grid-cols-2">
                        <form action={addCashMovementAction} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="sessionId" value={s.id} />
                          <label className="text-xs">Tipo<select name="type" className="ml-1 rounded border border-line px-2 py-1"><option value="suprimento">Suprimento</option><option value="sangria">Sangria</option><option value="entrada">Entrada</option><option value="saida">Saída</option></select></label>
                          <label className="text-xs">Valor<input name="amount" className="ml-1 w-24 rounded border border-line px-2 py-1" placeholder="0,00" required /></label>
                          <label className="text-xs">Desc.<input name="description" className="ml-1 w-36 rounded border border-line px-2 py-1" /></label>
                          <button type="submit" className="rounded-lg border border-line px-2 py-1 text-xs font-semibold">Lançar</button>
                        </form>
                        <form action={closeCashSessionAction} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="sessionId" value={s.id} />
                          <label className="text-xs">Saldo fechamento<input name="closingAmount" className="ml-1 w-24 rounded border border-line px-2 py-1" placeholder="0,00" /></label>
                          <button type="submit" className="rounded-lg bg-amber-600 px-2 py-1 text-xs font-semibold text-white">Fechar caixa</button>
                        </form>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-ink-500">Nenhum caixa registrado.</p>}
          </CardBody>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Contas bancárias" description="Contas, saldos e cadastro (base Etapa 3)." />
          <CardBody className="space-y-4">
            {canCreate ? (
              <form action={createBankAccountAction} className="grid gap-2 sm:grid-cols-2">
                <Field label="Nome *" htmlFor="baName"><Input id="baName" name="name" required /></Field>
                <Field label="Banco" htmlFor="baBank"><Input id="baBank" name="bankName" /></Field>
                <Field label="Agência" htmlFor="baAg"><Input id="baAg" name="agency" /></Field>
                <Field label="Conta" htmlFor="baNum"><Input id="baNum" name="accountNumber" /></Field>
                <Field label="Tipo" htmlFor="baType"><Select id="baType" name="accountType" defaultValue="corrente"><option value="corrente">Corrente</option><option value="poupanca">Poupança</option><option value="caixa">Caixa</option><option value="carteira_digital">Carteira digital</option><option value="outro">Outro</option></Select></Field>
                <Field label="Saldo inicial" htmlFor="baOpen"><Input id="baOpen" name="openingBalance" defaultValue="0,00" /></Field>
                <div className="sm:col-span-2"><button type="submit" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25">Salvar conta</button></div>
              </form>
            ) : null}
            {bankAccounts.length > 0 ? <ul className="space-y-1 text-sm">{bankAccounts.map((a)=><li key={a.id} className="flex justify-between gap-2 border-t border-line/60 pt-1"><span>{a.name} <span className="text-ink-400">({a.account_type})</span></span><span className="font-semibold">{formatCurrency(a.current_balance)}</span></li>)}</ul> : <p className="text-sm text-ink-500">Nenhuma conta cadastrada.</p>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Movimento bancário / transferência" description="Lançamento manual e transferência entre contas." />
          <CardBody className="space-y-4">
            {canCreate ? (
              <>
                <form action={createBankTransactionAction} className="grid gap-2 sm:grid-cols-2">
                  <Field label="Conta *" htmlFor="btAcc"><Select id="btAcc" name="bankAccountId" required defaultValue="">{bankAccounts.map((a)=><option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
                  <Field label="Tipo" htmlFor="btType"><Select id="btType" name="type" defaultValue="credito"><option value="credito">Crédito</option><option value="debito">Débito</option></Select></Field>
                  <Field label="Valor *" htmlFor="btAmt"><Input id="btAmt" name="amount" required placeholder="0,00" /></Field>
                  <Field label="Data *" htmlFor="btDate"><Input id="btDate" name="occurredAt" type="date" required /></Field>
                  <Field label="Descrição *" htmlFor="btDesc" className="sm:col-span-2"><Input id="btDesc" name="description" required /></Field>
                  <div className="sm:col-span-2"><button type="submit" className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800">Registrar movimento</button></div>
                </form>
                <form action={createBankTransferAction} className="grid gap-2 sm:grid-cols-2 border-t border-line/70 pt-3">
                  <Field label="Origem *" htmlFor="trFrom"><Select id="trFrom" name="fromAccountId" required defaultValue="">{bankAccounts.map((a)=><option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
                  <Field label="Destino *" htmlFor="trTo"><Select id="trTo" name="toAccountId" required defaultValue="">{bankAccounts.map((a)=><option key={a.id} value={a.id}>{a.name}</option>)}</Select></Field>
                  <Field label="Valor *" htmlFor="trAmt"><Input id="trAmt" name="amount" required placeholder="0,00" /></Field>
                  <Field label="Data *" htmlFor="trDate"><Input id="trDate" name="transferDate" type="date" required /></Field>
                  <div className="sm:col-span-2"><button type="submit" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25">Transferir</button></div>
                </form>
              </>
            ) : <p className="text-sm text-ink-500">Sem permissão.</p>}
          </CardBody>
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Extrato / conciliação básica" description="Últimos movimentos bancários. Concilie com um lançamento financeiro pelo ID." />
          <CardBody className="p-0">
            {bankTxs.length === 0 ? <div className="p-4 text-sm text-ink-500">Sem movimentos bancários.</div> : (
              <TableShell><Table>
                <thead><tr><Th>Data</Th><Th>Conta</Th><Th>Tipo</Th><Th>Descrição</Th><Th className="text-right">Valor</Th><Th>Conciliação</Th></tr></thead>
                <tbody>{bankTxs.map((bt)=>(
                  <tr key={bt.id}>
                    <Td>{formatDate(bt.occurred_at)}</Td>
                    <Td>{bt.account_name}</Td>
                    <Td><Badge tone={bt.type==='credito'?'success':'danger'}>{bt.type}</Badge></Td>
                    <Td>{bt.description}</Td>
                    <Td className="text-right font-semibold">{formatCurrency(bt.amount)}</Td>
                    <Td>
                      {bt.reconciled_at ? <span className="text-xs text-emerald-700">Conciliado</span> : <span className="text-xs text-ink-400">Pendente</span>}
                      {canEdit ? (
                        <form action={reconcileBankTransactionAction} className="mt-1 flex gap-1">
                          <input type="hidden" name="bankTransactionId" value={bt.id} />
                          <input name="financialTransactionId" defaultValue={bt.financial_transaction_id ?? ''} placeholder="ID lançamento (vazio=remover)" className="w-44 rounded border border-line px-2 py-1 text-[10px]" />
                          <button type="submit" className="rounded border border-line px-2 py-1 text-[10px] font-semibold">OK</button>
                        </form>
                      ) : null}
                    </Td>
                  </tr>
                ))}</tbody>
              </Table></TableShell>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Faturamento de consultas (Etapa 4)" description="Consultas realizadas sem lançamento financeiro (geração manual idempotente)." />
          <CardBody>
            {unbilled.length === 0 ? <p className="text-sm text-ink-500">Nenhuma consulta pendente de faturamento.</p> : (
              <ul className="space-y-2 text-sm">{unbilled.map((a:any)=>(
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2">
                  <span>{formatDate(a.scheduled_start)} • {a.patient_name} • {a.professional_name} • {formatCurrency(a.amount)}</span>
                  {canCreate ? <form action={generateAppointmentChargeAction}><input type="hidden" name="appointmentId" value={a.id} /><button type="submit" className="rounded-lg bg-navy-900 px-2 py-1 text-xs font-semibold text-white">Gerar lançamento</button></form> : null}
                </li>
              ))}</ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Repasses médicos (base)" description="Cálculo por período sobre receitas pagas do profissional." />
          <CardBody className="space-y-3">
            {canCreate ? (
              <form action={createPayoutAction} className="grid gap-2 sm:grid-cols-2">
                <Field label="Profissional" htmlFor="poProf"><Select id="poProf" name="professionalId" required defaultValue="">{professionals.map((p)=><option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></Field>
                <Field label="Comissão (%)" htmlFor="poPct"><Input id="poPct" name="commissionPercent" defaultValue="50" /></Field>
                <Field label="Início" htmlFor="poStart"><Input id="poStart" name="periodStart" type="date" required /></Field>
                <Field label="Fim" htmlFor="poEnd"><Input id="poEnd" name="periodEnd" type="date" required /></Field>
                <div className="sm:col-span-2"><button type="submit" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25">Calcular repasse</button></div>
              </form>
            ) : null}
            {payouts.length > 0 ? <ul className="space-y-2 text-sm">{payouts.slice(0,8).map((p)=>(
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2">
                <span>{p.professional_name} • {formatDate(p.period_start)} a {formatDate(p.period_end)} • Bruto {formatCurrency(p.gross_amount)} • Comissão {formatCurrency(p.commission_amount)}{Number(p.discount_amount) > 0 ? ` • Desconto ${formatCurrency(p.discount_amount)}` : ''}{Number(p.tax_amount) > 0 ? ` • Imposto ${formatCurrency(p.tax_amount)}` : ''} • Líquido {formatCurrency(p.payout_amount)} <Badge tone={p.status==='pago'?'success':p.status==='cancelado'?'danger':'warning'}>{p.status}</Badge></span>
                {canEdit && p.status==='aberto' ? <form action={markPayoutPaidAction}><input type="hidden" name="payoutId" value={p.id} /><button type="submit" className="rounded-lg bg-emerald-600 px-2 py-1 text-xs font-semibold text-white">Marcar pago</button></form> : null}
              </li>
            ))}</ul> : <p className="text-sm text-ink-500">Nenhum repasse calculado.</p>}
          </CardBody>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Regras de comissão (Etapa 5)" description="Percentual por critério: profissional, tipo, categoria ou procedimento. A regra mais específica vence (profissional > procedimento > tipo > categoria)." />
          <CardBody className="space-y-4">
            {canCreate ? (
              <form action={createPayoutRuleAction} className="grid gap-2 sm:grid-cols-2">
                <Field label="Profissional" htmlFor="prProf"><Select id="prProf" name="professionalId" defaultValue=""><option value="">Qualquer</option>{professionals.map((p)=><option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></Field>
                <Field label="Tipo de atendimento" htmlFor="prType"><Select id="prType" name="appointmentType" defaultValue=""><option value="">Qualquer</option><option value="consulta">Consulta</option><option value="retorno">Retorno</option><option value="procedimento">Procedimento</option><option value="teleconsulta">Teleconsulta</option><option value="avaliacao">Avaliação</option></Select></Field>
                <Field label="Categoria financeira" htmlFor="prCat"><Select id="prCat" name="categoryId" defaultValue=""><option value="">Qualquer</option>{categories.map((c)=><option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
                <Field label="Procedimento contém" htmlFor="prProc"><Input id="prProc" name="procedureMatch" placeholder="Ex.: implante" /></Field>
                <Field label="Comissão (%) *" htmlFor="prPct"><Input id="prPct" name="commissionPercent" required placeholder="50" /></Field>
                <Field label="Prioridade" htmlFor="prPri"><Input id="prPri" name="priority" type="number" min={0} max={999} defaultValue={0} /></Field>
                <Field label="Vigência de" htmlFor="prFrom"><Input id="prFrom" name="validFrom" type="date" /></Field>
                <Field label="Vigência até" htmlFor="prTo"><Input id="prTo" name="validUntil" type="date" /></Field>
                <div className="sm:col-span-2"><button type="submit" className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800">Criar regra</button></div>
              </form>
            ) : <p className="text-sm text-ink-500">Sem permissão para criar regras.</p>}
            {payoutRules.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {payoutRules.map((r: PayoutRuleItem) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2">
                    <span className="min-w-0">
                      <Badge tone={r.is_active ? 'mint' : 'neutral'}>{r.is_active ? 'ativa' : 'inativa'}</Badge>{' '}
                      <span className="text-ink-700">
                        {r.professional_name ?? 'Qualquer profissional'} • {r.appointment_type ?? 'qualquer tipo'}
                        {r.category_name ? ` • ${r.category_name}` : ''}
                        {r.procedure_match ? ` • contém "${r.procedure_match}"` : ''}
                        {' • '}{Number(r.commission_percent)}% • prioridade {r.priority}
                        {r.valid_from || r.valid_until ? ` • vig. ${r.valid_from ? formatDate(r.valid_from) : '...'} a ${r.valid_until ? formatDate(r.valid_until) : '...'}` : ''}
                      </span>
                    </span>
                    {canEdit ? (
                      <form action={togglePayoutRuleAction}>
                        <input type="hidden" name="ruleId" value={r.id} />
                        <button type="submit" className="rounded-lg border border-line px-2 py-1 text-[10px] font-semibold text-ink-700 hover:bg-sky-25">{r.is_active ? 'Desativar' : 'Ativar'}</button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-ink-500">Nenhuma regra cadastrada — vale o percentual padrão do profissional.</p>}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Repasse detalhado (Etapa 5)" description="Gera um item em medical_payout_items por receita paga do período, aplicando regras, desconto e imposto. Receitas já repassadas não são duplicadas." />
          <CardBody>
            {canCreate ? (
              <form action={createDetailedPayoutAction} className="grid gap-2 sm:grid-cols-2">
                <Field label="Profissional *" htmlFor="pdProf"><Select id="pdProf" name="professionalId" required defaultValue="">{professionals.map((p)=><option key={p.id} value={p.id}>{p.full_name}</option>)}</Select></Field>
                <Field label="Comissão padrão (%)" htmlFor="pdPct"><Input id="pdPct" name="commissionPercent" placeholder="Padrão do profissional" /></Field>
                <Field label="Início *" htmlFor="pdStart"><Input id="pdStart" name="periodStart" type="date" required /></Field>
                <Field label="Fim *" htmlFor="pdEnd"><Input id="pdEnd" name="periodEnd" type="date" required /></Field>
                <Field label="Desconto (R$)" htmlFor="pdDisc"><Input id="pdDisc" name="discountAmount" placeholder="0,00" /></Field>
                <Field label="Imposto retido (R$)" htmlFor="pdTax"><Input id="pdTax" name="taxAmount" placeholder="0,00" /></Field>
                <Field label="Observações" htmlFor="pdNotes" className="sm:col-span-2"><Input id="pdNotes" name="notes" /></Field>
                <div className="sm:col-span-2"><button type="submit" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25">Gerar repasse detalhado</button></div>
              </form>
            ) : <p className="text-sm text-ink-500">Sem permissão para gerar repasses.</p>}
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Itens dos repasses (Etapa 5)" description="Detalhe por repasse: itens, ajustes de desconto/imposto, item manual e cancelamento." />
        <CardBody className="space-y-4">
          {payouts.length === 0 ? <p className="text-sm text-ink-500">Nenhum repasse para detalhar.</p> : payouts.map((p) => {
            const items = itemsByPayout[p.id] ?? [];
            return (
              <div key={p.id} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-navy-900">{p.professional_name} • {formatDate(p.period_start)} a {formatDate(p.period_end)}</span>
                  <span className="flex flex-wrap items-center gap-2 text-ink-500">
                    Bruto {formatCurrency(p.gross_amount)} • Comissão {formatCurrency(p.commission_amount)}
                    {Number(p.discount_amount) > 0 ? ` • Desconto ${formatCurrency(p.discount_amount)}` : ''}
                    {Number(p.tax_amount) > 0 ? ` • Imposto ${formatCurrency(p.tax_amount)}` : ''}
                    • Líquido <span className="font-bold text-navy-900">{formatCurrency(p.payout_amount)}</span>
                    <Badge tone={p.status==='pago'?'success':p.status==='cancelado'?'danger':'warning'}>{p.status}</Badge>
                  </span>
                </div>
                <p className="mt-1 text-xs text-ink-500">{items.length} item(ns) • comissão efetiva {Number(p.commission_percent)}%{p.notes ? ` • Obs.: ${p.notes}` : ''}</p>

                {items.length > 0 ? (
                  <TableShell className="mt-2"><Table>
                    <thead><tr><Th>Descrição</Th><Th className="text-right">Base</Th><Th className="text-right">%</Th><Th className="text-right">Comissão</Th><Th>Origem</Th>{canEdit && p.status === 'aberto' ? <Th className="text-right">Ações</Th> : null}</tr></thead>
                    <tbody>{items.map((it) => (
                      <tr key={it.id}>
                        <Td className="text-xs">{it.description ?? '—'}</Td>
                        <Td className="text-right text-xs">{formatCurrency(it.amount)}</Td>
                        <Td className="text-right text-xs">{Number(it.commission_percent)}%</Td>
                        <Td className="text-right text-xs font-semibold">{formatCurrency(it.commission_amount)}</Td>
                        <Td className="text-xs"><Badge tone={it.source === 'manual' ? 'info' : 'neutral'}>{it.source}</Badge></Td>
                        {canEdit && p.status === 'aberto' ? (
                          <Td className="text-right">
                            <form action={removePayoutItemAction}>
                              <input type="hidden" name="payoutId" value={p.id} />
                              <input type="hidden" name="itemId" value={it.id} />
                              <button type="submit" className="rounded-lg border border-red-200 px-2 py-1 text-[10px] font-semibold text-red-700 hover:bg-red-50">Remover</button>
                            </form>
                          </Td>
                        ) : null}
                      </tr>
                    ))}</tbody>
                  </Table></TableShell>
                ) : <p className="mt-2 text-xs text-ink-400">Sem itens detalhados (repasse da base Etapa 4).</p>}

                {p.status === 'aberto' && (canCreate || canEdit) ? (
                  <div className="mt-3 grid gap-3 md:grid-cols-2">
                    {canEdit ? (
                      <form action={updatePayoutAdjustmentsAction} className="space-y-2 rounded-xl border border-line/70 p-2">
                        <p className="text-xs font-bold text-navy-900">Desconto / imposto</p>
                        <input type="hidden" name="payoutId" value={p.id} />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <label className="text-xs">Desconto (R$)<input name="discountAmount" defaultValue={Number(p.discount_amount) > 0 ? String(p.discount_amount).replace('.', ',') : ''} className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" placeholder="0,00" /></label>
                          <label className="text-xs">Imposto (R$)<input name="taxAmount" defaultValue={Number(p.tax_amount) > 0 ? String(p.tax_amount).replace('.', ',') : ''} className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" placeholder="0,00" /></label>
                        </div>
                        <label className="block text-xs">Observações<input name="notes" defaultValue={p.notes ?? ''} className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" /></label>
                        <button type="submit" className="rounded-lg border border-line bg-white px-3 py-1 text-xs font-semibold text-ink-700 hover:bg-sky-25">Aplicar ajustes</button>
                      </form>
                    ) : <div />}
                    {canCreate ? (
                      <form action={addPayoutItemAction} className="space-y-2 rounded-xl border border-line/70 p-2">
                        <p className="text-xs font-bold text-navy-900">Item manual</p>
                        <input type="hidden" name="payoutId" value={p.id} />
                        <label className="block text-xs">Descrição *<input name="description" required minLength={2} className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" /></label>
                        <div className="grid gap-2 sm:grid-cols-2">
                          <label className="text-xs">Valor base (R$) *<input name="amount" required className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" placeholder="0,00" /></label>
                          <label className="text-xs">Comissão (%) *<input name="commissionPercent" required className="mt-1 w-full rounded-lg border border-line px-2 py-1 text-xs" placeholder="50" /></label>
                        </div>
                        <button type="submit" className="rounded-lg bg-navy-900 px-3 py-1 text-xs font-semibold text-white hover:bg-navy-800">Adicionar item</button>
                      </form>
                    ) : <div />}
                    {canEdit ? (
                      <div className="md:col-span-2 border-t border-line/60 pt-2">
                        <details className="text-left">
                          <summary className="cursor-pointer list-none rounded-lg border border-red-200 px-2 py-1 text-[10px] font-semibold text-red-700 hover:bg-red-50">Cancelar repasse</summary>
                          <form action={cancelPayoutAction} className="mt-2 flex w-72 items-center gap-2 rounded-xl border border-line bg-white p-2 shadow-sm">
                            <input type="hidden" name="payoutId" value={p.id} />
                            <span className="flex-1 text-[10px] text-ink-600">Os itens voltam a ficar disponíveis para novo repasse.</span>
                            <button type="submit" className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-700">Confirmar</button>
                          </form>
                        </details>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </CardBody>
      </Card>
    </div>
  );
}
