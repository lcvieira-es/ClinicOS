import { requireModule } from '@/lib/clinic/module-guard';
import { listInventoryBarcodes, listInventoryCategories, listInventoryConsumptionSummary, listInventoryItems, listInventoryLocations, listInventoryLots, listInventoryMovements, listInventoryMovementsBySource, listInventoryStocksByLocation, listInventorySuppliers, listInventoryUnits } from '@/lib/clinic/estoque';
import { addInventoryMovementAction, createInventoryBarcodeAction, createInventoryCategoryAction, createInventoryConsumptionAction, createInventoryItemAction, createInventoryLocationAction, createInventoryReceiptAction, createInventorySupplierAction } from '@/lib/clinic/actions/estoque';
import { PageHeader } from '@/components/ui/page-header';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input, Select } from '@/components/ui/input';
import { Button, ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Alert } from '@/components/ui/alert';
import { StatusBadge } from '@/components/ui/badge';
import { Table, TableShell, Td, Th } from '@/components/ui/table';
import { AccessRestricted } from '@/components/feedback/access-restricted';

export const metadata = { title: 'Estoque' };

function fmtQty(v: string | null | undefined) {
  const n = Number(v ?? 0);
  return Number.isNaN(n) ? (v ?? '0') : n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
}
function fmtMoney(v: string | null | undefined) {
  if (v == null || v === '') return '—';
  const n = Number(v);
  return Number.isNaN(n) ? v : n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export default async function EstoquePage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; item?: string; tipo?: string; q?: string; refType?: string; refId?: string; tab?: string }>;
}) {
  const access = await requireModule('estoque');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }

  const sp = await searchParams;
  const user = access.user;
  const canCreate = access.permissions.has('estoque:create');
  const canEdit = access.permissions.has('estoque:edit');

  const [items, units, categories, suppliers, locations, movements, barcodes, stocksByLocation, lots, consumption30] = await Promise.all([
    listInventoryItems(user.id, user.activeClinicId),
    listInventoryUnits(user.id, user.activeClinicId),
    listInventoryCategories(user.id, user.activeClinicId),
    listInventorySuppliers(user.id, user.activeClinicId),
    listInventoryLocations(user.id, user.activeClinicId),
    listInventoryMovements(user.id, user.activeClinicId, { limit: 30, itemId: sp.item, type: sp.tipo }),
    listInventoryBarcodes(user.id, user.activeClinicId, 30),
    listInventoryStocksByLocation(user.id, user.activeClinicId),
    listInventoryLots(user.id, user.activeClinicId, 30),
    listInventoryConsumptionSummary(user.id, user.activeClinicId, 30),
  ]);
  const refType = sp.refType ?? '';
  const refId = sp.refId ?? '';
  const sourceModule = refType === 'appointment' ? 'consulta' : refType === 'patient' ? 'paciente' : refType === 'procedure' ? 'procedimento' : '';
  const linkedMovements = (refId && sourceModule)
    ? await listInventoryMovementsBySource(user.id, user.activeClinicId, sourceModule, refId)
    : [];
  const tab = (sp.tab === 'novo' || sp.tab === 'categorias' || sp.tab === 'fornecedores' || sp.tab === 'locais') ? sp.tab : 'itens';
  const tabs = [
    { key: 'itens', label: 'Itens em estoque' },
    { key: 'novo', label: 'Novo item' },
    { key: 'categorias', label: 'Categorias' },
    { key: 'fornecedores', label: 'Fornecedores' },
    { key: 'locais', label: 'Locais de estoque' },
  ] as const;
  const tabHref = (key: string) => {
    const q = new URLSearchParams();
    q.set('tab', key);
    if (sp.q) q.set('q', sp.q);
    if (sp.item) q.set('item', sp.item);
    if (sp.tipo) q.set('tipo', sp.tipo);
    if (sp.refType) q.set('refType', sp.refType);
    if (sp.refId) q.set('refId', sp.refId);
    return `/app/estoque?${q.toString()}`;
  };
  const q = (sp.q ?? '').trim().toLowerCase();
  const filteredItems = q
    ? items.filter((i) => [i.name, i.sku, i.internal_code, i.gtin, i.brand, i.category_name, i.category].some((v) => (v ?? '').toLowerCase().includes(q)))
    : items;
  const lowStock = items.filter((item) => item.is_low);
  const today = new Date();
  const in30 = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);
  const expiring = items.filter((i) => {
    if (!i.expires_at) return false;
    const [dd, mm, yyyy] = i.expires_at.split('/');
    if (!dd || !mm || !yyyy) return false;
    const d = new Date(Number(yyyy), Number(mm) - 1, Number(dd));
    return d <= in30;
  });
  const totalValue = items.reduce((acc, item) => acc + Number(item.quantity || 0) * Number(item.unit_cost || 0), 0);

  return (
    <div className="animate-fade">
      <PageHeader
        eyebrow="Gestão"
        title="Estoque"
        description="Cadastro de produtos, movimentações e controle de saldo mínimo (fundação para evolução completa do módulo)."
        className="mb-[10px]"
        actions={
          <div className="flex gap-2">
            <ButtonLink href="/app/estoque/inventarios" variant="outline" size="sm">
              Inventários
            </ButtonLink>
            <a className="inline-flex items-center rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25" href="/api/estoque/export?type=items">Exportar itens (CSV)</a>
            <a className="inline-flex items-center rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink-700 hover:bg-sky-25" href="/api/estoque/export?type=movements">Exportar movimentações (CSV)</a>
          </div>
        }
      />

      {sp.erro ? <div className="mb-4"><Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert></div> : null}
      {sp.msg ? <div className="mb-4"><Alert variant="success">{decodeURIComponent(sp.msg)}</Alert></div> : null}

      <div className="mb-[10px] grid gap-[10px] sm:grid-cols-2 xl:grid-cols-5">
        <Card><CardBody><p className="text-[12px] font-semibold uppercase tracking-wide text-ink-400">Itens cadastrados</p><p className="mt-2 text-2xl font-bold text-navy-900">{items.length}</p></CardBody></Card>
        <Card><CardBody><p className="text-[12px] font-semibold uppercase tracking-wide text-ink-400">Estoque baixo</p><p className="mt-2 text-2xl font-bold text-danger">{lowStock.length}</p></CardBody></Card>
        <Card><CardBody><p className="text-[12px] font-semibold uppercase tracking-wide text-ink-400">Categorias</p><p className="mt-2 text-2xl font-bold text-navy-900">{categories.length}</p></CardBody></Card>
        <Card><CardBody><p className="text-[12px] font-semibold uppercase tracking-wide text-ink-400">Locais</p><p className="mt-2 text-2xl font-bold text-navy-900">{locations.length}</p></CardBody></Card>
        <Card><CardBody><p className="text-[12px] font-semibold uppercase tracking-wide text-ink-400">Valor estimado</p><p className="mt-2 text-2xl font-bold text-navy-900">{fmtMoney(String(totalValue))}</p></CardBody></Card>
      </div>

      {lowStock.length > 0 && (
        <div className="mb-4">
          <Alert variant="warning">
            {lowStock.length} item(ns) abaixo do mínimo: {lowStock.slice(0, 5).map((i) => i.name).join(', ')}{lowStock.length > 5 ? '...' : ''}.
          </Alert>
        </div>
      )}
      {expiring.length > 0 && (
        <div className="mb-6">
          <Alert variant="danger">
            {expiring.length} item(ns) vencido(s) ou vencendo em 30 dias: {expiring.slice(0, 5).map((i) => `${i.name} (${i.expires_at})`).join(', ')}{expiring.length > 5 ? '...' : ''}.
          </Alert>
        </div>
      )}

      {refId && sourceModule && (
        <div className="mb-6">
          <Card>
            <CardHeader title="Consumos vinculados ao atendimento" description={`Referência: ${sourceModule} • ${refId}`} />
            <CardBody className="p-0">
              {linkedMovements.length === 0 ? (
                <div className="p-6"><EmptyState title="Nenhum consumo vinculado" description="Registre o consumo abaixo para vinculá-lo a este atendimento." /></div>
              ) : (
                <TableShell>
                  <Table>
                    <thead><tr><Th>Data</Th><Th>Item</Th><Th>Qtd.</Th><Th>Local</Th><Th>Lote</Th><Th>Usuário</Th></tr></thead>
                    <tbody>
                      {linkedMovements.map((m) => (
                        <tr key={m.id} className="border-t border-line/70">
                          <Td>{m.created_at}</Td>
                          <Td className="font-medium text-navy-900">{m.item_name}</Td>
                          <Td>{fmtQty(m.quantity)}</Td>
                          <Td>{m.location_name ?? '—'}</Td>
                          <Td>{m.lot_code ?? '—'}</Td>
                          <Td>{m.performed_by_name ?? '—'}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </TableShell>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      <div className="mt-0">
        <div className="flex flex-wrap border-b border-line">
          {tabs.map((t, i) => (
            <a
              key={t.key}
              href={tabHref(t.key)}
              className={`-mb-px border border-line px-4 py-2.5 text-sm font-semibold transition ${
                tab === t.key
                  ? 'relative z-10 border-b-white bg-white text-navy-900'
                  : 'bg-sky-25/60 text-ink-600 hover:bg-sky-50 hover:text-navy-900'
              } ${i === 0 ? 'rounded-tl-xl' : '-ml-px'} ${i === tabs.length - 1 ? 'rounded-tr-xl' : ''}`}
            >
              {t.label}
            </a>
          ))}
        </div>

        <div className="[&>div]:rounded-t-none [&>div]:border-t-0">
          {tab === 'itens' && (
        <Card>
          <CardHeader title="Itens em estoque" description="Produtos e insumos cadastrados." />
          <CardBody className="p-0">
            <div className="border-b border-line/70 p-4">
              <form method="get" className="flex flex-wrap gap-2">
                <Input name="q" defaultValue={sp.q ?? ''} placeholder="Buscar por nome, SKU, código, marca..." />
                {sp.item ? <input type="hidden" name="item" value={sp.item} /> : null}
                {sp.tipo ? <input type="hidden" name="tipo" value={sp.tipo} /> : null}
                <Button type="submit" variant="secondary">Buscar</Button>
              </form>
            </div>
            {filteredItems.length === 0 ? (
              <div className="p-6"><EmptyState title="Nenhum item cadastrado" description="Cadastre produtos e insumos para controlar entradas e saídas." /></div>
            ) : (
              <TableShell>
                <Table>
                  <thead><tr><Th>Item</Th><Th>Categoria</Th><Th>Qtd.</Th><Th>Mín.</Th><Th>Custo</Th><Th>Status</Th></tr></thead>
                  <tbody>
                    {filteredItems.map((item) => (
                      <tr key={item.id} className="border-t border-line/70">
                        <Td>
                          <div className="font-medium text-navy-900">{item.name}</div>
                          <div className="text-xs text-ink-400">{item.sku || item.internal_code || item.gtin || 'Sem código'}</div>
                        </Td>
                        <Td>{item.category_name ?? item.category ?? '—'}</Td>
                        <Td className={item.is_low ? 'font-semibold text-danger' : ''}>{fmtQty(item.quantity)} {item.unit_of_measure}</Td>
                        <Td>{fmtQty(item.minimum_quantity)}</Td>
                        <Td>{fmtMoney(item.unit_cost)}</Td>
                        <Td>{item.is_low ? <span className="rounded-full bg-danger-soft px-2 py-1 text-xs font-semibold text-danger">Baixo</span> : <StatusBadge status={item.is_active ? 'ativo' : 'inativo'} />}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableShell>
            )}
          </CardBody>
        </Card>
          )}

          {tab === 'novo' && canCreate && (
            <Card>
              <CardHeader title="Novo item" description="Cadastro mestre do produto/insumo." />
              <CardBody>
                <form action={createInventoryItemAction} className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2"><Field label="Nome *" htmlFor="name"><Input id="name" name="name" required /></Field></div>
                  <Field label="Categoria (texto)" htmlFor="category"><Input id="category" name="category" placeholder="Medicamento, material..." /></Field>
                  <Field label="Categoria cadastrada" htmlFor="categoryId">
                    <Select id="categoryId" name="categoryId" defaultValue=""><option value="">Selecione</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
                  </Field>
                  <Field label="SKU" htmlFor="sku"><Input id="sku" name="sku" /></Field>
                  <Field label="Código interno" htmlFor="internalCode"><Input id="internalCode" name="internalCode" /></Field>
                  <Field label="GTIN/EAN" htmlFor="gtin"><Input id="gtin" name="gtin" /></Field>
                  <Field label="Marca" htmlFor="brand"><Input id="brand" name="brand" /></Field>
                  <Field label="Unidade de medida *" htmlFor="unitOfMeasure"><Input id="unitOfMeasure" name="unitOfMeasure" defaultValue="un" required /></Field>
                  <Field label="Unidade de compra" htmlFor="purchaseUnit"><Input id="purchaseUnit" name="purchaseUnit" /></Field>
                  <Field label="Unidade de consumo" htmlFor="consumptionUnit"><Input id="consumptionUnit" name="consumptionUnit" /></Field>
                  <Field label="Fator conversão" htmlFor="conversionFactor"><Input id="conversionFactor" name="conversionFactor" type="number" step="0.000001" defaultValue="1" /></Field>
                  <Field label="Quantidade inicial" htmlFor="quantity"><Input id="quantity" name="quantity" type="number" step="0.001" defaultValue="0" /></Field>
                  <Field label="Qtd. mínima" htmlFor="minimumQuantity"><Input id="minimumQuantity" name="minimumQuantity" type="number" step="0.001" defaultValue="0" /></Field>
                  <Field label="Qtd. máxima" htmlFor="maximumQuantity"><Input id="maximumQuantity" name="maximumQuantity" type="number" step="0.001" /></Field>
                  <Field label="Custo unitário (R$)" htmlFor="unitCost"><Input id="unitCost" name="unitCost" type="number" step="0.01" /></Field>
                  <Field label="Preço venda (R$)" htmlFor="salePrice"><Input id="salePrice" name="salePrice" type="number" step="0.01" /></Field>
                  <Field label="Fornecedor (texto)" htmlFor="supplier"><Input id="supplier" name="supplier" /></Field>
                  <Field label="Fornecedor cadastrado" htmlFor="supplierId">
                    <Select id="supplierId" name="supplierId" defaultValue=""><option value="">Selecione</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
                  </Field>
                  <Field label="Lote" htmlFor="batch"><Input id="batch" name="batch" /></Field>
                  <Field label="Validade" htmlFor="expiresAt"><Input id="expiresAt" name="expiresAt" type="date" /></Field>
                  <Field label="Localização" htmlFor="location"><Input id="location" name="location" /></Field>
                  <Field label="Unidade" htmlFor="unitId">
                    <Select id="unitId" name="unitId" defaultValue=""><option value="">Selecione</option>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
                  </Field>
                  <Field label="Controla lote" htmlFor="controlLot"><Select id="controlLot" name="controlLot" defaultValue="false"><option value="false">Não</option><option value="true">Sim</option></Select></Field>
                  <Field label="Controla validade" htmlFor="controlExpiry"><Select id="controlExpiry" name="controlExpiry" defaultValue="false"><option value="false">Não</option><option value="true">Sim</option></Select></Field>
                  <div className="sm:col-span-2"><Field label="Observações" htmlFor="notes"><Input id="notes" name="notes" /></Field></div>
                  <div className="sm:col-span-2"><Button type="submit">Cadastrar item</Button></div>
                </form>
              </CardBody>
            </Card>
          )}

          {tab === 'categorias' && canCreate && (
            <Card>
              <CardHeader title="Categorias" description="Cadastre categorias para organizar os itens." />
              <CardBody>
                <form action={createInventoryCategoryAction} className="flex gap-2">
                  <Input id="catName" name="name" placeholder="Nova categoria" required />
                  <Button type="submit" variant="secondary">Adicionar</Button>
                </form>
                {categories.length > 0 && <ul className="mt-3 space-y-1 text-sm text-ink-700">{categories.map((c) => <li key={c.id}>• {c.name}</li>)}</ul>}
              </CardBody>
            </Card>
          )}

          {tab === 'fornecedores' && canCreate && (
            <Card>
              <CardHeader title="Fornecedores" description="Cadastre fornecedores para vínculo nos itens." />
              <CardBody>
                <form action={createInventorySupplierAction} className="flex gap-2">
                  <Input id="supName" name="name" placeholder="Novo fornecedor" required />
                  <Button type="submit" variant="secondary">Adicionar</Button>
                </form>
                {suppliers.length > 0 && <ul className="mt-3 space-y-1 text-sm text-ink-700">{suppliers.map((s) => <li key={s.id}>• {s.name}</li>)}</ul>}
              </CardBody>
            </Card>
          )}

          {tab === 'locais' && canCreate && (
            <Card>
              <CardHeader title="Locais de estoque" description="Setores, salas, armários ou depósitos." />
              <CardBody>
                <form action={createInventoryLocationAction} className="grid gap-2 max-w-xl">
                  <Input id="locName" name="name" placeholder="Nome do local" required />
                  <Select id="locType" name="type" defaultValue="setor">
                    <option value="setor">Setor</option>
                    <option value="sala">Sala</option>
                    <option value="armario">Armário</option>
                    <option value="gaveta">Gaveta</option>
                    <option value="deposito">Depósito</option>
                    <option value="farmacia">Farmácia</option>
                    <option value="outro">Outro</option>
                  </Select>
                  <Button type="submit" variant="secondary">Adicionar local</Button>
                </form>
                {locations.length > 0 && <ul className="mt-3 space-y-1 text-sm text-ink-700">{locations.map((l) => <li key={l.id}>• {l.name} <span className="text-ink-400">({l.type})</span></li>)}</ul>}
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      <div className="mt-[10px] grid gap-[10px] xl:grid-cols-2">
        <div className="space-y-[10px]">
          {canEdit && items.length > 0 && (
            <Card>
              <CardHeader title="Movimentação" description="Entrada, saída, ajuste ou perda (com saldo antes/depois)." />
              <CardBody>
                <form action={addInventoryMovementAction} className="grid gap-3">
                  <Field label="Item" htmlFor="itemId">
                    <Select id="itemId" name="itemId" required defaultValue="">{items.map((item) => <option key={item.id} value={item.id}>{item.name} ({fmtQty(item.quantity)})</option>)}</Select>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Tipo" htmlFor="type">
                      <Select id="type" name="type" defaultValue="entrada">
                        <option value="entrada">Entrada</option>
                        <option value="saida">Saída</option>
                        <option value="ajuste">Ajuste (saldo final)</option>
                        <option value="perda">Perda</option>
                      </Select>
                    </Field>
                    <Field label="Quantidade" htmlFor="movQuantity"><Input id="movQuantity" name="quantity" type="number" step="0.001" min="0" required /></Field>
                  </div>
                  <p className="text-xs text-ink-400">Se informar local: entrada/saída/perda movimentam o local; ajuste define o saldo final do local.</p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Custo unitário (R$)" htmlFor="movUnitCost"><Input id="movUnitCost" name="unitCost" type="number" step="0.01" /></Field>
                    <Field label="Referência" htmlFor="reference"><Input id="reference" name="reference" placeholder="NF, pedido..." /></Field>
                  </div>
                  <Field label="Local de estoque" htmlFor="locationId">
                    <Select id="locationId" name="locationId" defaultValue=""><option value="">Sem local específico (saldo global)</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.type})</option>)}</Select>
                  </Field>
                  <Field label="Lote (opcional)" htmlFor="lotId">
                    <Select id="lotId" name="lotId" defaultValue=""><option value="">Sem lote</option>{lots.map((l) => <option key={l.id} value={l.id}>{l.item_name} — {l.lot_code} ({fmtQty(l.quantity)})</option>)}</Select>
                  </Field>
                  <Field label="Motivo" htmlFor="reason"><Input id="reason" name="reason" /></Field>
                  <Field label="Observações" htmlFor="movNotes"><Input id="movNotes" name="notes" /></Field>
                  <Button type="submit">Registrar movimentação</Button>
                </form>
              </CardBody>
            </Card>
          )}

          {canEdit && items.length > 0 && (
            <Card>
              <CardHeader title="Consumo clínico (base segura)" description="Baixa explícita por atendimento/paciente/procedimento, sem acoplar o fluxo clínico existente." />
              <CardBody>
                <form action={createInventoryConsumptionAction} className="grid gap-3">
                  <Field label="Item" htmlFor="consItem"><Select id="consItem" name="itemId" required defaultValue="">{items.map((item) => <option key={item.id} value={item.id}>{item.name} ({fmtQty(item.quantity)})</option>)}</Select></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Quantidade" htmlFor="consQty"><Input id="consQty" name="quantity" type="number" step="0.001" min="0.001" required /></Field>
                    <Field label="Tipo de referência" htmlFor="refType">
                      <Select id="refType" name="referenceType" defaultValue={sp.refType ?? 'manual'}>
                        <option value="manual">Manual</option>
                        <option value="appointment">Consulta/atendimento (ID)</option>
                        <option value="patient">Paciente (ID)</option>
                        <option value="procedure">Procedimento (ref.)</option>
                      </Select>
                    </Field>
                  </div>
                  <Field label="ID/referência (opcional)" htmlFor="refId"><Input id="refId" name="referenceId" defaultValue={sp.refId ?? ''} placeholder="UUID da consulta/paciente ou referência" /></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Local" htmlFor="consLoc"><Select id="consLoc" name="locationId" defaultValue=""><option value="">Sem local</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
                    <Field label="Lote" htmlFor="consLot"><Select id="consLot" name="lotId" defaultValue=""><option value="">Sem lote</option>{lots.map((l) => <option key={l.id} value={l.id}>{l.item_name} — {l.lot_code}</option>)}</Select></Field>
                  </div>
                  <Field label="Motivo/observação" htmlFor="consReason"><Input id="consReason" name="reason" placeholder="Uso em procedimento..." /></Field>
                  <Button type="submit">Registrar consumo</Button>
                </form>
              </CardBody>
            </Card>
          )}
        </div>
      </div>

      {canCreate && items.length > 0 && (
        <div className="mt-[10px]">
          <Card>
            <CardHeader title="Códigos de barras / identificadores" description="Vincule EAN/QR/código interno aos itens para operação rápida." />
            <CardBody>
              <form action={createInventoryBarcodeAction} className="grid gap-3 md:grid-cols-4">
                <Field label="Item" htmlFor="barcodeProductId">
                  <Select id="barcodeProductId" name="productId" required defaultValue="">
                    <option value="">Selecione</option>
                    {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </Select>
                </Field>
                <Field label="Código" htmlFor="barcodeCode"><Input id="barcodeCode" name="code" required placeholder="EAN, QR, interno..." /></Field>
                <Field label="Tipo" htmlFor="barcodeType">
                  <Select id="barcodeType" name="codeType" defaultValue="internal">
                    <option value="internal">Interno</option>
                    <option value="ean13">EAN-13</option>
                    <option value="ean8">EAN-8</option>
                    <option value="upc">UPC</option>
                    <option value="code128">Code 128</option>
                    <option value="qrcode">QR Code</option>
                    <option value="gs1_datamatrix">GS1 DataMatrix</option>
                    <option value="other">Outro</option>
                  </Select>
                </Field>
                <div className="flex items-end gap-3">
                  <label className="flex items-center gap-2 text-sm text-ink-700"><input type="checkbox" name="isPrimary" value="true" /> Principal</label>
                  <Button type="submit" variant="secondary">Vincular código</Button>
                </div>
              </form>
              {barcodes.length > 0 && (
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-ink-400"><th className="py-2 pr-3">Item</th><th className="py-2 pr-3">Código</th><th className="py-2 pr-3">Tipo</th><th className="py-2">Principal</th></tr></thead>
                    <tbody>{barcodes.map((b) => <tr key={b.id} className="border-t border-line/70"><td className="py-2 pr-3 text-navy-900">{b.item_name}</td><td className="py-2 pr-3 font-mono text-xs">{b.code}</td><td className="py-2 pr-3">{b.code_type}</td><td className="py-2">{b.is_primary ? 'Sim' : 'Não'}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      )}

      {canEdit && items.length > 0 && (
        <div className="mt-[10px]">
          <Card>
            <CardHeader title="Entrada por compra / NF" description="Registra documento de entrada, lote (opcional) e movimentação de entrada." />
            <CardBody>
              <form action={createInventoryReceiptAction} className="grid gap-3 md:grid-cols-4">
                <Field label="Nº documento/NF" htmlFor="docNumber"><Input id="docNumber" name="documentNumber" placeholder="NF-e, pedido..." /></Field>
                <Field label="Data emissão" htmlFor="issueDate"><Input id="issueDate" name="issueDate" type="date" /></Field>
                <Field label="Fornecedor" htmlFor="receiptSupplier">
                  <Select id="receiptSupplier" name="supplierId" defaultValue=""><option value="">Selecione</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
                </Field>
                <Field label="Local de entrada" htmlFor="receiptLocation">
                  <Select id="receiptLocation" name="locationId" defaultValue=""><option value="">Sem local</option>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select>
                </Field>
                <Field label="Item *" htmlFor="receiptItem">
                  <Select id="receiptItem" name="itemId" required defaultValue=""><option value="">Selecione</option>{items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select>
                </Field>
                <Field label="Quantidade *" htmlFor="receiptQty"><Input id="receiptQty" name="quantity" type="number" step="0.001" min="0.001" required /></Field>
                <Field label="Custo unitário (R$)" htmlFor="receiptCost"><Input id="receiptCost" name="unitCost" type="number" step="0.01" /></Field>
                <Field label="Lote" htmlFor="receiptLot"><Input id="receiptLot" name="lotCode" placeholder="Código do lote" /></Field>
                <Field label="Validade do lote" htmlFor="receiptExpires"><Input id="receiptExpires" name="expiresAt" type="date" /></Field>
                <div className="md:col-span-2"><Field label="Observações" htmlFor="receiptNotes"><Input id="receiptNotes" name="notes" /></Field></div>
                <div className="flex items-end"><Button type="submit">Registrar entrada</Button></div>
              </form>
            </CardBody>
          </Card>
        </div>
      )}

      <div className="mt-[10px] grid gap-[10px] xl:grid-cols-2">
        <Card>
          <CardHeader title="Consumo (últimos 30 dias)" description="Itens com maior saída/perda no período." />
          <CardBody className="p-0">
            {consumption30.length === 0 ? (
              <div className="p-6"><EmptyState title="Sem consumo no período" description="Saídas e perdas registradas aparecerão aqui." /></div>
            ) : (
              <TableShell>
                <Table>
                  <thead><tr><Th>Item</Th><Th>Qtd. saída/perda</Th></tr></thead>
                  <tbody>{consumption30.map((c) => <tr key={c.item_name} className="border-t border-line/70"><Td className="font-medium text-navy-900">{c.item_name}</Td><Td>{fmtQty(c.total_out)}</Td></tr>)}</tbody>
                </Table>
              </TableShell>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Posição crítica" description="Itens abaixo do mínimo e/ou com vencimento próximo." />
          <CardBody className="p-0">
            {(lowStock.length === 0 && expiring.length === 0) ? (
              <div className="p-6"><EmptyState title="Sem alertas críticos" description="Nenhum item abaixo do mínimo ou vencendo em 30 dias." /></div>
            ) : (
              <TableShell>
                <Table>
                  <thead><tr><Th>Item</Th><Th>Qtd.</Th><Th>Mín.</Th><Th>Validade</Th></tr></thead>
                  <tbody>
                    {[...new Map([...lowStock, ...expiring].map(i => [i.id, i])).values()].map((i) => (
                      <tr key={i.id} className="border-t border-line/70">
                        <Td className="font-medium text-navy-900">{i.name}</Td>
                        <Td className={i.is_low ? 'font-semibold text-danger' : ''}>{fmtQty(i.quantity)}</Td>
                        <Td>{fmtQty(i.minimum_quantity)}</Td>
                        <Td>{i.expires_at ?? '—'}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableShell>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-[10px] grid gap-[10px] xl:grid-cols-2">
        <Card>
          <CardHeader title="Lotes" description="Lotes cadastrados/atualizados por entradas." />
          <CardBody className="p-0">
            {lots.length === 0 ? (
              <div className="p-6"><EmptyState title="Sem lotes" description="Ao registrar entrada com código de lote, ele aparecerá aqui." /></div>
            ) : (
              <TableShell>
                <Table>
                  <thead><tr><Th>Item</Th><Th>Lote</Th><Th>Validade</Th><Th>Qtd.</Th><Th>Fornecedor</Th></tr></thead>
                  <tbody>
                    {lots.map((l) => (
                      <tr key={l.id} className="border-t border-line/70">
                        <Td className="font-medium text-navy-900">{l.item_name}</Td>
                        <Td>{l.lot_code}</Td>
                        <Td>{l.expires_at ?? '—'}</Td>
                        <Td>{fmtQty(l.quantity)}</Td>
                        <Td>{l.supplier_name ?? '—'}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableShell>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Saldo por local" description="Saldos controlados por local (quando a movimentação informa local)." />
          <CardBody className="p-0">
            {stocksByLocation.length === 0 ? (
              <div className="p-6"><EmptyState title="Sem saldo por local" description="Registre uma movimentação informando o local para iniciar o controle por local." /></div>
            ) : (
              <TableShell>
                <Table>
                  <thead><tr><Th>Local</Th><Th>Item</Th><Th>Qtd. no local</Th><Th>Mín. local</Th></tr></thead>
                  <tbody>
                    {stocksByLocation.map((s) => (
                      <tr key={s.id} className="border-t border-line/70">
                        <Td>{s.location_name}</Td>
                        <Td className="font-medium text-navy-900">{s.item_name}</Td>
                        <Td>{fmtQty(s.quantity)}</Td>
                        <Td>{s.min_quantity == null ? '—' : fmtQty(s.min_quantity)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableShell>
            )}
          </CardBody>
        </Card>
      </div>

      <div className="mt-[10px]">
        <Card>
          <CardHeader title="Movimentações recentes" description="Histórico auditável das últimas movimentações." />
          <CardBody className="p-0">
            <div className="border-b border-line/70 p-4">
              <form method="get" className="grid gap-2 md:grid-cols-4">
                {sp.q ? <input type="hidden" name="q" value={sp.q} /> : null}
                <Select name="item" defaultValue={sp.item ?? ''}>
                  <option value="">Todos os itens</option>
                  {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                </Select>
                <Select name="tipo" defaultValue={sp.tipo ?? ''}>
                  <option value="">Todos os tipos</option>
                  <option value="entrada">Entrada</option>
                  <option value="saida">Saída</option>
                  <option value="ajuste">Ajuste</option>
                  <option value="perda">Perda</option>
                </Select>
                <Button type="submit" variant="secondary">Filtrar</Button>
                <a className="inline-flex items-center text-sm text-navy-700 underline" href="/app/estoque">Limpar filtros</a>
              </form>
            </div>
            {movements.length === 0 ? (
              <div className="p-6"><EmptyState title="Sem movimentações" description="As movimentações registradas aparecerão aqui." /></div>
            ) : (
              <TableShell>
                <Table>
                  <thead><tr><Th>Data</Th><Th>Item</Th><Th>Tipo</Th><Th>Qtd.</Th><Th>Saldo global</Th><Th>Local</Th><Th>Saldo local</Th><Th>Lote</Th><Th>Usuário</Th><Th>Motivo/Ref.</Th></tr></thead>
                  <tbody>
                    {movements.map((m) => (
                      <tr key={m.id} className="border-t border-line/70">
                        <Td>{m.created_at}</Td>
                        <Td className="font-medium text-navy-900">{m.item_name}</Td>
                        <Td>{m.type}</Td>
                        <Td>{fmtQty(m.quantity)}</Td>
                        <Td>{m.balance_before == null ? '—' : `${fmtQty(m.balance_before)} → ${fmtQty(m.balance_after)}`}</Td>
                        <Td>{m.location_name ?? '—'}</Td>
                        <Td>{m.location_balance_before == null ? '—' : `${fmtQty(m.location_balance_before)} → ${fmtQty(m.location_balance_after)}`}</Td>
                        <Td>{m.lot_code ?? '—'}</Td>
                        <Td>{m.performed_by_name ?? '—'}</Td>
                        <Td>{[m.reason, m.reference].filter(Boolean).join(' · ') || '—'}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableShell>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
