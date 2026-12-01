import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { ConfigForm } from '@/components/clinic/config-form';
import { PanelVideoUpload } from '@/components/clinic/panel-video-upload';
import {
  savePanelAction, togglePanelAction, deletePanelAction,
  generatePanelTokenAction, revokePanelTokenAction,
} from '@/lib/clinic/actions/chamador';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listPanels, listRooms, listSpecialties } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Painéis · Chamador · ClinicOS' };

export default async function PaineisPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string; novo?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('clinic_chamador:panels')) return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [panels, rooms, specialties] = await Promise.all([
    listPanels(ctx), listRooms(ctx), listSpecialties(ctx),
  ]);
  const online = (s: string | null) => !!s && Date.now() - new Date(s.replace(' ', 'T') + '-03:00').getTime() < 60000;

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Chamador" title="Painéis públicos" description="Cada monitor possui token individual, com expiração e revogação. O token aparece uma única vez." />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      {sp.novo ? (
        <Alert variant="warning" title="Token gerado — copie agora">
          <code className="block break-all font-mono text-[13px]">{decodeURIComponent(sp.novo)}</code>
          <p className="mt-1">URL do painel: /painel/{decodeURIComponent(sp.novo)}</p>
        </Alert>
      ) : null}

      <Card>
        <CardHeader title="Painéis cadastrados" description={`${panels.length} painel(is)`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Painel</Th><Th>Unidade</Th><Th>Especialidade</Th><Th>Vídeo</Th><Th>Conexão</Th><Th>Token</Th><Th>Ações</Th></tr></thead><tbody>
            {panels.length === 0 ? <TableEmpty colSpan={7}>Nenhum painel cadastrado.</TableEmpty> : panels.map((p) => (
              <tr key={p.id}>
                <Td className="font-semibold text-navy-900">{p.name}</Td><Td>{p.unit_name ?? 'Todas as unidades'}</Td><Td>{p.specialty ?? 'Todas'}</Td>
                <Td>{p.video_source === 'link' ? (p.video_url ?? 'Link') : p.video_source === 'arquivo' ? (p.video_file_name ?? 'Arquivo') : '—'}</Td>
                <Td><Badge tone={online(p.last_seen_at) ? 'success' : 'neutral'} dot>{online(p.last_seen_at) ? 'Online' : 'Offline'}</Badge></Td>
                <Td>{p.has_token ? (p.token_revoked ? 'Revogado' : `Expira ${p.token_expires_at ?? '—'}`) : 'Sem token'}</Td>
                <Td>
                  <div className="flex flex-wrap gap-2">
                    <form action={togglePanelAction}><input type="hidden" name="id" value={p.id} /><button type="submit" className="text-[15px] font-bold text-navy-900 hover:underline">{p.active ? 'Desativar' : 'Ativar'}</button></form>
                    <form action={generatePanelTokenAction}><input type="hidden" name="panelId" value={p.id} /><input type="hidden" name="hours" value="720" /><button type="submit" className="text-[15px] font-bold text-navy-900 hover:underline">Gerar token</button></form>
                    {p.has_token && !p.token_revoked ? <form action={revokePanelTokenAction}><input type="hidden" name="panelId" value={p.id} /><button type="submit" className="text-[15px] font-bold text-danger hover:underline">Revogar</button></form> : null}
                    <form action={deletePanelAction}><input type="hidden" name="id" value={p.id} /><button type="submit" className="text-[15px] font-bold text-danger hover:underline">Excluir</button></form>
                  </div>
                  <div className="sm:col-span-7"><PanelVideoUpload panelId={p.id} /></div>
                </Td>
              </tr>
            ))}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Novo painel" description="Vincule à unidade inteira ou a uma especialidade específica." />
        <CardBody>
          <ConfigForm action={savePanelAction} submitLabel="Cadastrar painel" fields={[
            { name: 'name', label: 'Nome do painel *', required: true },
            { name: 'unitId', label: 'Unidade', kind: 'select', options: [['', 'Todas as unidades da clínica'], ...rooms.map((r) => [r.id, r.name] as [string, string])] },
            { name: 'specialty', label: 'Especialidade', kind: 'select', options: [['', 'Unidade inteira'], ...specialties.map((s) => [s, s] as [string, string])] },
            { name: 'location', label: 'Localização' },
            { name: 'displayFormat', label: 'Exibição do nome', kind: 'select', options: [['full','Nome completo'],['short','Nome abreviado']] },
            { name: 'showHistory', label: 'Histórico visível (0 a 20)', type: 'number', defaultValue: '5' },
            { name: 'soundEnabled', label: 'Som habilitado', kind: 'select', options: [['true','Sim'],['false','Não']] },
            { name: 'volume', label: 'Volume', type: 'number', defaultValue: '0.8' },
            { name: 'speechRate', label: 'Velocidade da voz', type: 'number', defaultValue: '1' },
            { name: 'alertDelayMs', label: 'Atraso do anúncio (ms)', type: 'number', defaultValue: '1200' },
            { name: 'repeatCount', label: 'Repetições', type: 'number', defaultValue: '2' },
            { name: 'videoSource', label: 'Vídeo institucional', kind: 'select', options: [['nenhum','Sem vídeo'],['link','Link externo (YouTube/Vimeo/URL)'],['arquivo','Arquivo de vídeo enviado']] },
            { name: 'videoUrl', label: 'URL do vídeo', placeholder: 'https://...', hint: 'Usado quando a origem for Link externo', span: 2 },
            { name: 'spotlightSeconds', label: 'Duração do destaque da chamada (3 a 120 s)', type: 'number', defaultValue: '21', step: '1', min: '3', max: '120', hint: 'Ao chamar, o vídeo pausa e a senha aparece em tela cheia por esse tempo' },
          ]} />
        </CardBody>
      </Card>
    </div>
  );
}
