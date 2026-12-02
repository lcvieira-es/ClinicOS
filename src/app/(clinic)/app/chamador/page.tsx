import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Activity, Bell, ListOrdered, Monitor, UserX, Users } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { getDashboard, listCalls, listAllowedUnits } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Chamador · ClinicOS' };

function getAreas(modules: Set<string>) {
  return [
    { href: '/app/chamador/filas', label: 'Central de filas', desc: 'Chamar, rechamar e gerenciar a fila' },
    { href: '/app/chamador/senhas', label: 'Configuração de senhas', desc: 'Prefixos e numeração por especialidade' },
    { href: '/app/chamador/especialidades', label: 'Especialidades', desc: 'Especialidades com senha própria' },
    { href: '/app/chamador/consultorios', label: 'Consultórios', desc: 'Unidades e salas de atendimento' },
    { href: '/app/chamador/paineis', label: 'Painéis', desc: 'Monitores, tokens e conexão' },
    { href: '/app/chamador/audio', label: 'Áudio e voz', desc: 'Alerta sonoro e anúncio por idioma' },
    { href: '/app/chamador/historico', label: 'Histórico', desc: 'Todas as chamadas e rechamadas' },
    ...(modules.has('clinic_chamador_i18n') ? [
      { href: '/app/chamador/idiomas', label: 'Idiomas', desc: 'Catálogo BCP-47 extensível' },
      { href: '/app/chamador/traducoes', label: 'Traduções', desc: 'Textos e pronúncia das senhas' },
    ] : []),
    ...(modules.has('clinic_chamador_whatsapp') ? [
      { href: '/app/chamador/notificacoes', label: 'Notificações', desc: 'WhatsApp e histórico de mensagens' },
    ] : []),
  ];
}

export default async function ChamadorPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; unitId?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [dash, calls, units] = await Promise.all([
    getDashboard(ctx, { unitId: sp.unitId }), listCalls(ctx, { limit: 10, unitId: sp.unitId }), listAllowedUnits(ctx),
  ]);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Operação"
        title="Chamador"
        description="Filas, senhas e painéis por unidade e especialidade."
        actions={<Link href="/app/chamador/filas" className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-[15px] font-bold text-white hover:bg-navy-800"><Bell className="h-4 w-4" /> Abrir central</Link>}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <form method="get" action="/app/chamador" className="flex flex-wrap items-end gap-2 rounded-card border border-line bg-white p-4 shadow-card">
        <div className="min-w-[240px] flex-1">
          <label htmlFor="unitId" className="text-[13px] font-bold text-ink-600">Unidade</label>
          <select id="unitId" name="unitId" defaultValue={sp.unitId ?? ''} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[15px]">
            <option value="">Todas as unidades</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <button type="submit" className="h-10 rounded-xl bg-navy-900 px-5 text-[15px] font-bold text-white">Filtrar</button>
      </form>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Aguardando" value={dash.waiting} icon={Users} tone="warning" />
        <StatCard label="Chamados" value={dash.called} icon={Bell} tone="mint" />
        <StatCard label="Em atendimento" value={dash.inService} icon={Activity} tone="info" />
        <StatCard label="Não compareceram" value={dash.noShow} icon={UserX} tone="danger" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Filas por especialidade" description="Senhas ativas no dia de hoje" />
          <CardBody>
            {dash.bySpecialty.length === 0 ? <p className="text-[15px] text-ink-500">Nenhuma senha emitida hoje.</p> : (
              <TableShell><Table><thead><tr><Th>Especialidade</Th><Th>Aguardando</Th><Th>Chamados</Th></tr></thead><tbody>
                {dash.bySpecialty.map((s) => (
                  <tr key={s.specialty}><Td>{s.specialty || 'Geral'}</Td><Td>{s.waiting}</Td><Td>{s.called}</Td></tr>
                ))}
              </tbody></Table></TableShell>
            )}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Painéis" description={`${dash.panelsOnline} de ${dash.panels} conectados agora`} />
          <CardBody>
            <div className="flex flex-wrap gap-2">
              <Badge tone={Number(dash.panelsOnline) > 0 ? 'success' : 'neutral'} dot>
                {Number(dash.panelsOnline) > 0 ? 'Painéis online' : 'Nenhum painel conectado'}
              </Badge>
              <Link href="/app/chamador/paineis" className="text-[15px] font-bold text-navy-900 hover:underline">Gerenciar painéis →</Link>
            </div>
            <p className="mt-4 text-[15px] text-ink-500">Últimas chamadas</p>
            <ul className="mt-2 divide-y divide-line">
              {calls.length === 0 ? <li className="py-2 text-[15px] text-ink-500">Nenhuma chamada registrada.</li> : calls.slice(0, 5).map((c) => (
                <li key={c.id} className="flex justify-between py-2 text-[15px]">
                  <span className="font-mono font-bold text-navy-900">{c.ticket_text}</span>
                  <span className="text-ink-600">{c.patient_name}</span>
                  <span className="font-mono text-[13px] text-ink-500">{c.called_at}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Áreas do módulo" description="Acesso conforme permissões do perfil" />
        <CardBody>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {getAreas(access.modules).map((a) => (
              <Link key={a.href} href={a.href} className="group flex items-start gap-3 rounded-xl border border-line bg-white p-4 transition hover:border-navy-600/40 hover:bg-sky-25">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 text-navy-900"><ListOrdered className="h-5 w-5" /></span>
                <span><span className="block text-[16px] font-bold text-navy-900 group-hover:underline">{a.label}</span><span className="block text-[13px] text-ink-500">{a.desc}</span></span>
              </Link>
            ))}
            <Link href="/app/chamador/historico" className="group flex items-start gap-3 rounded-xl border border-line bg-white p-4 transition hover:border-navy-600/40 hover:bg-sky-25">
              <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-100 text-navy-900"><Monitor className="h-5 w-5" /></span>
              <span><span className="block text-[16px] font-bold text-navy-900 group-hover:underline">Histórico completo</span><span className="block text-[13px] text-ink-500">Chamadas e rechamadas preservadas</span></span>
            </Link>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
