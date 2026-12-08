import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Table, TableEmpty, TableShell, Th } from '@/components/ui/table';
import { NewPanelForm } from '@/components/clinic/new-panel-form';
import { PanelRowEditor } from '@/components/clinic/panel-row-editor';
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
      <NewPanelForm rooms={rooms.map((r) => ({ id: r.id, name: r.name }))} specialties={specialties} />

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
              <PanelRowEditor
                key={p.id}
                panel={p}
                rooms={rooms.map((r) => ({ id: r.id, name: r.name }))}
                specialties={specialties}
                online={online(p.last_seen_at)}
              />
            ))}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
