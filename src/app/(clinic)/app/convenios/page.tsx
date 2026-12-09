import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import {
  Building,
  CalendarClock,
  ClipboardCheck,
  ClipboardList,
  FileText,
  Gavel,
  LayoutDashboard,
  ListChecks,
  ShieldCheck,
  TableProperties,
  Wallet,
} from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import {
  getDashboard,
  listExpiringContracts,
  listPendingCoverages,
} from '@/lib/clinic/convenios-data';
import { listClaims } from '@/lib/clinic/convenios';
import { getGlosaSummary } from '@/lib/clinic/convenios-glosas';

export const metadata: Metadata = { title: 'Convênios · ClinicOS' };

function money(value: string): string {
  const n = Number(value);
  return Number.isFinite(n)
    ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
    : 'R$ 0,00';
}

const areas = [
  { href: '/app/convenios/operadoras', label: 'Operadoras', icon: Building, desc: 'Cadastro, endereços, contatos e documentos' },
  { href: '/app/convenios/contratos', label: 'Contratos', icon: FileText, desc: 'Vigência, reajustes e status' },
  { href: '/app/convenios/planos', label: 'Planos de saúde', icon: ShieldCheck, desc: 'Produtos e segmentações' },
  { href: '/app/convenios/coberturas', label: 'Coberturas', icon: ListChecks, desc: 'Procedimentos e TUSS' },
  { href: '/app/convenios/tabelas', label: 'Tabelas de preços', icon: TableProperties, desc: 'Valores contratados por procedimento' },
  { href: '/app/convenios/autorizacoes', label: 'Autorizações', icon: ClipboardCheck, desc: 'Regras e solicitações' },
  { href: '/app/convenios/guias', label: 'Guias', icon: ClipboardList, desc: 'Emissão, envio e status das guias' },
  { href: '/app/convenios/glosas', label: 'Glosas', icon: Gavel, desc: 'Contestação e recuperação de valores' },
  { href: '/app/convenios/documentos', label: 'Documentos', icon: FileText, desc: 'Arquivos com acesso restrito' },
  { href: '/app/convenios/pacientes', label: 'Vínculos de pacientes', icon: Wallet, desc: 'Carteirinhas e planos dos pacientes' },
  { href: '/app/convenios/relatorios', label: 'Relatórios', icon: LayoutDashboard, desc: 'Indicadores e pendências' },
];

export default async function ConveniosPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) {
    return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  }
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [dash, expiring, pending, claims, glosas] = await Promise.all([
    getDashboard(ctx),
    listExpiringContracts(ctx),
    listPendingCoverages(ctx),
    listClaims(ctx.userId, ctx.clinicId),
    getGlosaSummary(ctx),
  ]);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Gestão"
        title="Convênios"
        description="Operadoras, contratos, planos, coberturas e valores em um só lugar."
        actions={
          <div className="flex gap-2">
            <Link
              href="/app/convenios/operadoras/novo"
              className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-[15px] font-bold text-white transition hover:bg-navy-800"
            >
              <Building className="h-4 w-4" /> Nova operadora
            </Link>
            <Link
              href="/app/convenios/novo"
              className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900 transition hover:bg-sky-50"
            >
              <FileText className="h-4 w-4" /> Nova guia
            </Link>
          </div>
        }
      />

      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Operadoras" value={dash.insurers} hint={`${dash.insurersActive} ativas · ${dash.insurersInactive} inativas`} icon={Building} tone="navy" />
        <StatCard label="Planos" value={dash.plans} hint={`${dash.plansActive} ativos`} icon={ShieldCheck} tone="mint" />
        <StatCard label="Contratos vigentes" value={dash.contractsActive} hint={`${dash.contractsExpiring} vencem em 30 dias`} icon={FileText} tone="info" />
        <StatCard label="Guias" value={dash.claims} hint={`Apresentado ${money(dash.claimsPresented)}`} icon={ClipboardCheck} tone="warning" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Contratos próximos do vencimento" description="Vigência terminando em até 30 dias" />
          <CardBody>
            {expiring.length === 0 ? (
              <p className="text-[15px] text-ink-500">Nenhum contrato próximo do vencimento.</p>
            ) : (
              <ul className="divide-y divide-line">
                {expiring.map((c) => (
                  <li key={String(c.id)} className="flex items-center justify-between py-2">
                    <div>
                      <p className="text-[15px] font-semibold text-navy-900">{String(c.insurer_name)} · {String(c.number)}</p>
                      <p className="text-[13px] text-ink-500">Vence em {String(c.end_date)}</p>
                    </div>
                    <Badge tone="warning">Atenção</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Pendências de configuração" description="Planos com coberturas sem código TUSS" />
          <CardBody>
            {pending.length === 0 ? (
              <p className="text-[15px] text-ink-500">Nenhuma pendência identificada.</p>
            ) : (
              <ul className="divide-y divide-line">
                {pending.map((p) => (
                  <li key={String(p.id)} className="flex items-center justify-between py-2">
                    <p className="text-[15px] font-semibold text-navy-900">{String(p.plan_name)}</p>
                    <Badge tone="warning">{String(p.without_tuss)} sem TUSS</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Áreas do módulo" description="Acesso restrito conforme as permissões do seu perfil" />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {areas.map((area) => {
              const Icon = area.icon;
              return (
                <Link
                  key={area.href}
                  href={area.href}
                  className="group flex items-start gap-3 rounded-xl border border-line bg-white p-4 transition hover:border-navy-600/40 hover:bg-sky-25"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 text-navy-900">
                    <Icon className="h-5 w-5" />
                  </span>
                  <span>
                    <span className="block text-[16px] font-bold text-navy-900 group-hover:underline">{area.label}</span>
                    <span className="block text-[13px] text-ink-500">{area.desc}</span>
                  </span>
                </Link>
              );
            })}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Últimas guias"
          description={`${dash.claims} registro(s) · apresentado ${money(dash.claimsPresented)} · aprovado ${money(dash.claimsApproved)} · glosas: ${glosas.total} (${money(String(glosas.amountOpen))} em aberto)`}
        />
        <CardBody>
          {claims.length === 0 ? (
            <p className="text-[15px] text-ink-500">Nenhuma guia cadastrada.</p>
          ) : (
            <ul className="divide-y divide-line">
              {claims.slice(0, 10).map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>
                    <p className="text-[15px] font-semibold text-navy-900">{c.guide_number} · {c.patient_name}</p>
                    <p className="text-[13px] text-ink-500">{c.provider_name} · {c.procedure_name || c.tuss_code || '—'}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[15px] text-ink-700">{money(c.presented_amount)}</span>
                    <Badge tone={c.status === 'paga' ? 'success' : c.status === 'glosada' ? 'danger' : 'info'}>{c.status}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <p className="flex items-center gap-2 text-[13px] text-ink-500">
        <CalendarClock className="h-4 w-4" /> Dados calculados a partir dos registros da clínica. Valores históricos não são alterados por reajustes.
      </p>
    </div>
  );
}
