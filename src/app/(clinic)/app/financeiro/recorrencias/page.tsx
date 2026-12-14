import Link from 'next/link';
import { ArrowLeft, Pencil, Play, Plus, RefreshCw } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listRecurringRules, type RecurringRuleItem } from '@/lib/clinic/financeiro-etapa14';
import { listFinancialCategories } from '@/lib/clinic/financeiro';
import { listProfessionals } from '@/lib/clinic/professionals';
import { listUnits } from '@/lib/clinic/units';
import {
  createRecurringRuleAction,
  updateRecurringRuleAction,
  toggleRecurringRuleAction,
  deleteRecurringRuleAction,
  generateRecurringAction,
} from '@/lib/clinic/actions/financeiro-etapa14';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input, Select } from '@/components/ui/input';
import { Table, TableShell, Td, Th } from '@/components/ui/table';
import { Alert } from '@/components/ui/alert';
import { EmptyState } from '@/components/ui/empty-state';
import { formatCurrency, formatDate } from '@/lib/format';

export const metadata = { title: 'Recorrências financeiras' };

type Sp = { msg?: string; erro?: string; editar?: string };

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  particular: 'Particular',
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  cartao_credito: 'Cartão de crédito',
  cartao_debito: 'Cartão de débito',
  boleto: 'Boleto',
  convenio: 'Convênio',
  transferencia: 'Transferência',
  outro: 'Outro',
};

function dayLabel(rule: RecurringRuleItem): string {
  return `Dia ${rule.day_of_month} de cada mês`;
}

export default async function RecorrenciasPage({ searchParams }: { searchParams: Promise<Sp> }) {
  const access = await requireModule('financeiro');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const sp = await searchParams;
  const user = access.user;
  const canCreate = access.permissions.has('financeiro:create');
  const canEdit = access.permissions.has('financeiro:edit');
  const canDelete = access.permissions.has('financeiro:delete');

  const [rules, categories, professionals, units] = await Promise.all([
    listRecurringRules(user.id, user.activeClinicId),
    listFinancialCategories(user.id, user.activeClinicId),
    listProfessionals(user.id, user.activeClinicId),
    listUnits(user.id, user.activeClinicId),
  ]);

  const editing = sp.editar ? rules.find((r) => r.id === sp.editar) ?? null : null;
  const activeRules = rules.filter((r) => r.active).length;

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Gestão"
        title="Recorrências financeiras"
        description="Despesas e receitas fixas: gere lançamentos automaticamente todo dia do mês."
        actions={
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/app/financeiro" variant="outline" size="md">
              <ArrowLeft className="h-4 w-4" />
              Financeiro
            </ButtonLink>
            {canCreate ? (
              <ButtonLink href="#nova-regra" size="md">
                <Plus className="h-4 w-4" />
                Nova regra
              </ButtonLink>
            ) : null}
          </div>
        }
      />

      {sp.erro ? <Alert variant="danger" className="mb-4">{decodeURIComponent(sp.erro)}</Alert> : null}
      {sp.msg ? <Alert variant="success" className="mb-4">{decodeURIComponent(sp.msg)}</Alert> : null}

      <div className="grid gap-3 sm:grid-cols-3 xl:grid-cols-4">
        <Card>
          <CardBody className="!p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Regras cadastradas</p>
            <p className="mt-1 text-2xl font-bold text-navy-900">{rules.length}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="!p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Ativas</p>
            <p className="mt-1 text-2xl font-bold text-mint-600">{activeRules}</p>
          </CardBody>
        </Card>
        <Card>
          <CardBody className="!p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Geração</p>
            <p className="mt-1 text-sm font-semibold text-navy-900">Diária às 03:30 (automática)</p>
            <p className="text-[11px] text-ink-500">ou sob demanda pelo botão abaixo</p>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4" id="nova-regra">
        <CardHeader
          title={editing ? `Editar regra: ${editing.description}` : 'Nova regra de recorrência'}
          description="O lançamento é criado no dia do mês informado (dias maiores que o tamanho do mês usam o último dia). Lançamentos anteriores já gerados não são duplicados."
        />
        <CardBody>
          {canCreate || (editing && canEdit) ? (
            <form action={editing ? updateRecurringRuleAction : createRecurringRuleAction} className="grid gap-3 md:grid-cols-3 xl:grid-cols-4">
              {editing ? <input type="hidden" name="ruleId" value={editing.id} /> : null}
              <Field label="Tipo *" htmlFor="rcType">
                <Select id="rcType" name="type" defaultValue={editing?.type ?? 'despesa'}>
                  <option value="despesa">Despesa</option>
                  <option value="receita">Receita</option>
                </Select>
              </Field>
              <Field label="Descrição *" htmlFor="rcDesc" className="md:col-span-2">
                <Input id="rcDesc" name="description" required defaultValue={editing?.description ?? ''} placeholder="Ex.: Aluguel da unidade" />
              </Field>
              <Field label="Valor (R$) *" htmlFor="rcAmount">
                <Input id="rcAmount" name="amount" required defaultValue={editing ? String(editing.amount).replace('.', ',') : ''} placeholder="1200,00" />
              </Field>
              <Field label="Dia do mês *" htmlFor="rcDay">
                <Input id="rcDay" name="dayOfMonth" type="number" min={1} max={31} required defaultValue={editing?.day_of_month ?? 5} />
              </Field>
              <Field label="Início *" htmlFor="rcStart">
                <Input id="rcStart" name="startDate" type="date" required defaultValue={editing?.start_date ?? ''} />
              </Field>
              <Field label="Término (opcional)" htmlFor="rcEnd">
                <Input id="rcEnd" name="endDate" type="date" defaultValue={editing?.end_date ?? ''} />
              </Field>
              <Field label="Forma de pagamento" htmlFor="rcPay">
                <Select id="rcPay" name="paymentMethod" defaultValue={editing?.payment_method ?? ''}>
                  <option value="">Não definida</option>
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Categoria" htmlFor="rcCat">
                <Select id="rcCat" name="categoryId" defaultValue={editing?.category_id ?? ''}>
                  <option value="">Sem</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
              <Field label="Unidade" htmlFor="rcUnit">
                <Select id="rcUnit" name="unitId" defaultValue={editing?.unit_id ?? ''}>
                  <option value="">Sem</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </Select>
              </Field>
              <Field label="Profissional" htmlFor="rcProf">
                <Select id="rcProf" name="professionalId" defaultValue={editing?.professional_id ?? ''}>
                  <option value="">Sem</option>
                  {professionals.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </Select>
              </Field>
              <Field label="Fornecedor (nome)" htmlFor="rcSupplier">
                <Input id="rcSupplier" name="supplierName" defaultValue={editing?.supplier_name ?? ''} />
              </Field>
              <Field label="Observações" htmlFor="rcNotes" className="md:col-span-2 xl:col-span-4">
                <Input id="rcNotes" name="notes" defaultValue={editing?.notes ?? ''} />
              </Field>
              <div className="flex gap-2 md:col-span-2">
                <button type="submit" className="rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:bg-navy-800">
                  {editing ? 'Salvar alterações' : 'Criar regra'}
                </button>
                {editing ? (
                  <Link href="/app/financeiro/recorrencias" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25">
                    Cancelar
                  </Link>
                ) : null}
              </div>
            </form>
          ) : (
            <p className="text-sm text-ink-500">Sem permissão para criar/editar regras.</p>
          )}
        </CardBody>
      </Card>

      <Card className="mt-4">
        <CardHeader
          title="Regras cadastradas"
          description={`${rules.length} regra(s) • ${activeRules} ativa(s). A geração é idempotente: cada ocorrência gera no máximo um lançamento.`}
          action={
            canCreate ? (
              <form action={generateRecurringAction}>
                <button type="submit" className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink-700 hover:bg-sky-25">
                  <Play className="h-3.5 w-3.5" /> Gerar pendências agora
                </button>
              </form>
            ) : null
          }
        />
        <CardBody className="p-0">
          {rules.length === 0 ? (
            <EmptyState
              icon={RefreshCw}
              title="Nenhuma regra cadastrada"
              description="Cadastre despesas fixas (aluguel, salários, assinaturas) para gerar os lançamentos automaticamente."
              className="py-8"
            />
          ) : (
            <TableShell>
              <Table>
                <thead>
                  <tr>
                    <Th>Status</Th>
                    <Th>Descrição</Th>
                    <Th>Tipo</Th>
                    <Th className="text-right">Valor</Th>
                    <Th className="hidden md:table-cell">Recorrência</Th>
                    <Th className="hidden lg:table-cell">Detalhes</Th>
                    <Th className="hidden xl:table-cell">Próxima</Th>
                    {(canEdit || canDelete) ? <Th className="text-right">Ações</Th> : null}
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule) => (
                    <tr key={rule.id} className="align-top">
                      <Td>
                        <Badge tone={rule.active ? 'mint' : 'neutral'}>{rule.active ? 'Ativa' : 'Pausada'}</Badge>
                      </Td>
                      <Td>
                        <p className="text-xs font-bold text-ink-900">{rule.description}</p>
                        <div className="mt-0.5 space-y-0.5 text-[10px] text-ink-400">
                          <p>Início: {formatDate(rule.start_date)}{rule.end_date ? ` • Término: ${formatDate(rule.end_date)}` : ' • sem término'}</p>
                          {rule.last_generated_date ? <p>Última geração: {formatDate(rule.last_generated_date)}</p> : <p>Nunca gerada</p>}
                          {rule.notes ? <p>Obs.: {rule.notes}</p> : null}
                        </div>
                      </Td>
                      <Td><Badge tone={rule.type === 'receita' ? 'success' : 'danger'}>{rule.type}</Badge></Td>
                      <Td className="text-right text-xs font-semibold text-navy-900">{formatCurrency(Number(rule.amount))}</Td>
                      <Td className="hidden md:table-cell text-xs text-ink-600">{dayLabel(rule)}</Td>
                      <Td className="hidden lg:table-cell text-[11px] text-ink-600">
                        <div>{rule.category_name ?? 'Sem categoria'}</div>
                        <div>{rule.unit_name ?? 'Sem unidade'}</div>
                        <div>{rule.professional_name ?? 'Sem profissional'}</div>
                        {rule.payment_method ? <div>{PAYMENT_METHOD_LABELS[rule.payment_method] ?? rule.payment_method}</div> : null}
                        {rule.supplier_name ? <div>Fornecedor: {rule.supplier_name}</div> : null}
                      </Td>
                      <Td className="hidden xl:table-cell text-xs">
                        {rule.next_occurrence ? (
                          <span className="font-semibold text-navy-900">{formatDate(rule.next_occurrence)}</span>
                        ) : (
                          <span className="text-ink-400">{rule.active ? '—' : 'Pausada'}</span>
                        )}
                      </Td>
                      {(canEdit || canDelete) ? (
                        <Td className="text-right">
                          <div className="flex flex-col items-end gap-1.5">
                            {canEdit ? (
                              <Link href={`/app/financeiro/recorrencias?editar=${rule.id}#nova-regra`} className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[10px] font-semibold text-ink-700 hover:bg-sky-25">
                                <Pencil className="h-3 w-3" /> Editar
                              </Link>
                            ) : null}
                            {canEdit ? (
                              <form action={toggleRecurringRuleAction}>
                                <input type="hidden" name="ruleId" value={rule.id} />
                                <button type="submit" className="rounded-lg border border-line px-2 py-1 text-[10px] font-semibold text-ink-700 hover:bg-sky-25">
                                  {rule.active ? 'Pausar' : 'Ativar'}
                                </button>
                              </form>
                            ) : null}
                            {canDelete ? (
                              <details className="text-left">
                                <summary className="cursor-pointer list-none rounded-lg border border-red-200 px-2 py-1 text-[10px] font-semibold text-red-700 hover:bg-red-50">Excluir</summary>
                                <form action={deleteRecurringRuleAction} className="mt-2 w-56 space-y-2 rounded-xl border border-line bg-white p-2 shadow-sm">
                                  <input type="hidden" name="ruleId" value={rule.id} />
                                  <span className="block text-[10px] text-ink-600">Remove a regra (soft delete). Lançamentos já gerados permanecem.</span>
                                  <button type="submit" className="rounded-lg bg-red-600 px-2 py-1 text-[10px] font-semibold text-white hover:bg-red-700">Confirmar exclusão</button>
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

      <Card className="mt-4">
        <CardHeader title="Como funciona" />
        <CardBody className="space-y-2 text-sm text-ink-600">
          <p>• Todo dia (03:30) o cron verifica as regras ativas e cria os lançamentos com vencimento no dia do mês — também é possível gerar sob demanda.</p>
          <p>• Cada ocorrência é única por regra + data (chave de idempotência): repetir a geração nunca duplica lançamentos.</p>
          <p>• Lançamentos passados do dia viram <strong>atrasado</strong>; os de hoje ficam <strong>pendente</strong>, prontos para baixa normal.</p>
          <p>• A geração retroage no máximo 24 meses; observações da regra são copiadas para o lançamento.</p>
        </CardBody>
      </Card>
    </div>
  );
}
