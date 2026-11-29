import type { Metadata } from 'next';
import { StatusBadge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Alert } from '@/components/ui/alert';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import {
  listAuthorizationRules,
  listAuthorizations,
  listInsurerOptions,
  listPlanOptions,
} from '@/lib/clinic/convenios-data';
import { ConfigForm } from '@/components/clinic/config-form';
import {
  createAuthorizationRuleAction,
  requestAuthorizationAction,
  setAuthorizationStatusAction,
} from '@/lib/clinic/actions/convenios-admin';

export const metadata: Metadata = { title: 'Autorizações · Convênios · ClinicOS' };

export default async function AutorizacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [rules, authorizations, insurers, plans] = await Promise.all([
    listAuthorizationRules(ctx), listAuthorizations(ctx),
    listInsurerOptions(ctx), listPlanOptions(ctx),
  ]);
  const canManage = access.permissions.has('convenios:autorizacoes');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios" title="Autorizações" description="Regras por operadora/contrato/plano e acompanhamento das solicitações." />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <Alert variant="info" title="Integração">Não há integração automática com operadoras. As solicitações e respostas são registradas manualmente por usuários autorizados.</Alert>

      <Card>
        <CardHeader title="Regras de autorização" description={`${rules.length} regra(s) configurada(s)`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Operadora</Th><Th>Plano</Th><Th>Tipo de guia</Th><Th>Exige autorização</Th><Th>Validade</Th><Th>Limite</Th></tr></thead>
              <tbody>
                {rules.length === 0 ? <TableEmpty colSpan={6}>Nenhuma regra configurada.</TableEmpty> : rules.map((r) => (
                  <tr key={String(r.id)}>
                    <Td>{String(r.insurer_name)}</Td><Td>{String(r.plan_name ?? 'Todos')}</Td>
                    <Td>{String(r.guide_type ?? '—')}</Td>
                    <Td>{r.requires_authorization ? 'Sim' : 'Não'}</Td>
                    <Td>{r.validity_days ? `${r.validity_days} dias` : '—'}</Td>
                    <Td>{String(r.usage_limit ?? '—')}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canManage ? (
            <div className="mt-4 border-t border-line pt-4">
              <h3 className="mb-3 text-[16px] font-bold text-navy-900">Nova regra</h3>
              <ConfigForm action={createAuthorizationRuleAction} submitLabel="Cadastrar regra" fields={[
                { name: 'insurerId', label: 'Operadora *', kind: 'select', options: [['', 'Selecione'], ...insurers.map((i) => [i.id, i.name] as [string, string])] },
                { name: 'planId', label: 'Plano', kind: 'select', options: [['', 'Todos os planos'], ...plans.map((p) => [p.id, p.name] as [string, string])] },
                { name: 'guideType', label: 'Tipo de guia' },
                { name: 'validityDays', label: 'Prazo de validade (dias)', type: 'number' },
                { name: 'usageLimit', label: 'Limite de utilização', type: 'number' },
                { name: 'requiresAuthorization', label: 'Exige autorização', kind: 'checkbox', defaultValue: 'on' },
                { name: 'requiredDocuments', label: 'Documentos exigidos', hint: 'Separe por vírgula', span: 2 },
                { name: 'notes', label: 'Observações', kind: 'textarea', span: 2 },
              ]} />
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Solicitações de autorização" description={`${authorizations.length} solicitação(ões)`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Guia</Th><Th>Operadora</Th><Th>Procedimento</Th><Th>Nº autorização</Th><Th>Validade</Th><Th>Situação</Th></tr></thead>
              <tbody>
                {authorizations.length === 0 ? <TableEmpty colSpan={6}>Nenhuma solicitação registrada.</TableEmpty> : authorizations.map((a) => (
                  <tr key={String(a.id)}>
                    <Td className="font-mono text-[13px]">{String(a.guide_number)}</Td>
                    <Td>{String(a.insurer_name)}</Td>
                    <Td>{String(a.procedure ?? a.tuss_code ?? '—')}</Td>
                    <Td>{String(a.authorization_number ?? '—')}</Td>
                    <Td>{String(a.valid_until ?? '—')}</Td>
                    <Td><StatusBadge status={String(a.status)} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canManage ? (
            <>
              <div className="mt-4 border-t border-line pt-4">
                <h3 className="mb-3 text-[16px] font-bold text-navy-900">Nova solicitação</h3>
                <ConfigForm action={requestAuthorizationAction} submitLabel="Solicitar autorização" fields={[
                  { name: 'insurerId', label: 'Operadora *', kind: 'select', options: [['', 'Selecione'], ...insurers.map((i) => [i.id, i.name] as [string, string])] },
                  { name: 'planId', label: 'Plano', kind: 'select', options: [['', 'Selecione'], ...plans.map((p) => [p.id, p.name] as [string, string])] },
                  { name: 'guideNumber', label: 'Número da guia *', required: true },
                  { name: 'tussCode', label: 'Código TUSS' },
                  { name: 'procedure', label: 'Procedimento' },
                  { name: 'validUntil', label: 'Validade pretendida', type: 'date' },
                  { name: 'notes', label: 'Observações', kind: 'textarea', span: 2 },
                ]} />
              </div>
              <form action={setAuthorizationStatusAction} className="mt-4 flex flex-wrap items-end gap-2 border-t border-line pt-4">
                <div><label htmlFor="authId" className="text-[13px] font-bold text-ink-600">ID da autorização</label><input id="authId" name="id" className="mt-1 h-10 rounded-xl border border-line px-3 text-[15px]" required /></div>
                <div>
                  <label htmlFor="authStatus" className="text-[13px] font-bold text-ink-600">Novo status</label>
                  <select id="authStatus" name="status" className="mt-1 h-10 rounded-xl border border-line bg-white px-3 text-[15px]">
                    <option value="solicitada">Solicitada</option><option value="aguardando_analise">Aguardando análise</option>
                    <option value="autorizada">Autorizada</option><option value="parcialmente_autorizada">Parcialmente autorizada</option>
                    <option value="negada">Negada</option><option value="expirada">Expirada</option><option value="cancelada">Cancelada</option>
                  </select>
                </div>
                <div><label htmlFor="authNumber" className="text-[13px] font-bold text-ink-600">Nº autorização</label><input id="authNumber" name="authorizationNumber" className="mt-1 h-10 rounded-xl border border-line px-3 text-[15px]" /></div>
                <div><label htmlFor="authPassword" className="text-[13px] font-bold text-ink-600">Senha</label><input id="authPassword" name="password" className="mt-1 h-10 rounded-xl border border-line px-3 text-[15px]" /></div>
                <button type="submit" className="h-10 rounded-xl bg-navy-900 px-5 text-[15px] font-bold text-white">Atualizar</button>
              </form>
            </>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}
