import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { ConfigForm } from '@/components/clinic/config-form';
import { saveQueueSettingAction, toggleQueueSettingAction } from '@/lib/clinic/actions/chamador';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listSettings, listSpecialties, listRooms } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Configuração de senhas · Chamador · ClinicOS' };

export default async function SenhasPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('clinic_chamador:manage')) return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [settings, specialties, rooms] = await Promise.all([
    listSettings(ctx), listSpecialties(ctx), listRooms(ctx),
  ]);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Chamador" title="Configuração de senhas" description="Prefixo e início da numeração por unidade e especialidade. A sequência reinicia a cada dia." />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <Card>
        <CardHeader title="Configurações salvas" description={`${settings.length} regra(s)`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th>Unidade</Th><Th>Especialidade</Th><Th>Prefixo</Th><Th>Início</Th><Th>Exibição</Th><Th>Áudio</Th><Th>Ativa</Th><Th /></tr></thead><tbody>
            {settings.length === 0 ? <TableEmpty colSpan={8}>Nenhuma configuração. O padrão é prefixo C, início em 1, nome completo e áudio ligado.</TableEmpty> : settings.map((s) => (
              <tr key={s.id}>
                <Td>{s.unit_name ?? 'Todas as unidades'}</Td><Td>{s.specialty || 'Todas'}</Td>
                <Td className="font-mono font-bold text-navy-900">{s.prefix}</Td><Td>{s.start_number}</Td>
                <Td>{s.display_format === 'short' ? 'Abreviada' : 'Nome completo'}</Td>
                <Td>{s.sound_enabled ? 'Sim' : 'Não'}</Td>
                <Td><Badge tone={s.active ? 'success' : 'neutral'}>{s.active ? 'Ativa' : 'Inativa'}</Badge></Td>
                <Td><form action={toggleQueueSettingAction}><input type="hidden" name="id" value={s.id} /><button type="submit" className="text-[15px] font-bold text-navy-900 hover:underline">Alternar</button></form></Td>
              </tr>
            ))}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Nova configuração" description="Use um escopo por unidade e especialidade. Prefixo de 1 a 4 letras maiúsculas." />
        <CardBody>
          <ConfigForm action={saveQueueSettingAction} submitLabel="Salvar configuração" fields={[
            { name: 'unitId', label: 'Unidade', kind: 'select', options: [['', 'Todas as unidades'], ...rooms.map((r) => [r.id, `${r.name} (${r.type})`] as [string, string])] },
            { name: 'specialty', label: 'Especialidade', kind: 'select', options: [['', 'Todas as especialidades'], ...specialties.map((s) => [s, s] as [string, string])] },
            { name: 'prefix', label: 'Prefixo *', required: true, defaultValue: 'C' },
            { name: 'startNumber', label: 'Número inicial', type: 'number', defaultValue: '1', step: '1', min: '0' },
            { name: 'displayFormat', label: 'Exibição do nome', kind: 'select', options: [['full','Nome completo'],['short','Nome abreviado']] },
            { name: 'soundEnabled', label: 'Áudio habilitado', kind: 'select', options: [['true','Sim'],['false','Não']] },
            { name: 'volume', label: 'Volume (0 a 1)', type: 'number', defaultValue: '0.8', step: '0.01', min: '0', max: '1' },
            { name: 'speechRate', label: 'Velocidade da voz (0.5 a 2)', type: 'number', defaultValue: '1', step: '0.1', min: '0.5', max: '2' },
            { name: 'alertDelayMs', label: 'Atraso do anúncio (ms)', type: 'number', defaultValue: '1200', step: '1', min: '0', max: '10000' },
            { name: 'repeatCount', label: 'Repetições (1 a 5)', type: 'number', defaultValue: '2', step: '1', min: '1', max: '5' },
            { name: 'showRoom', label: 'Mostrar consultório', kind: 'checkbox' },
          ]} />
        </CardBody>
      </Card>
    </div>
  );
}
