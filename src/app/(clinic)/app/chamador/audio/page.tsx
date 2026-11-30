import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ConfigForm } from '@/components/clinic/config-form';
import { saveQueueSettingAction } from '@/lib/clinic/actions/chamador';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listSettings } from '@/lib/clinic/chamador';

export const metadata: Metadata = { title: 'Áudio e voz · Chamador · ClinicOS' };

export default async function AudioPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('chamador');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  if (!access.permissions.has('clinic_chamador:manage')) return <AccessRestricted homeHref="/app/chamador" homeLabel="Voltar" />;
  const sp = await searchParams;
  const settings = await listSettings({ userId: access.user.id, clinicId: access.user.activeClinicId });
  const global = settings.find((s) => !s.unit_id && !s.specialty);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Chamador" title="Áudio e voz" description="Alerta sonoro e anúncio em português brasileiro via Web Audio e SpeechSynthesis." />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <Alert variant="info" title="Narrador estilo aeroporto">
        O painel usa um sinoCC0 (domínio público) como alerta e uma voz feminina natural em português brasileiro para narrar senha, nome completo e consultório.
        Exemplo: “Atenção! Senha C um. Maria Oliveira. Dirija-se ao consultório dois.” O número é pronunciado dígito a dígito (C23 → “Cê vinte e três”).
        No painel é possível testar a voz e escolher entre os perfis feminino, masculino ou padrão do navegador.
      </Alert>
      <Card>
        <CardHeader title="Configuração global de áudio" description="Aplicável quando não houver configuração específica por unidade/especialidade." />
        <CardBody>
          <ConfigForm action={saveQueueSettingAction} submitLabel="Salvar áudio" fields={[
            { name: 'prefix', label: 'Prefixo padrão', required: true, defaultValue: global?.prefix ?? 'C' },
            { name: 'startNumber', label: 'Número inicial', type: 'number', defaultValue: String(global?.start_number ?? 1) },
            { name: 'displayFormat', label: 'Exibição do nome', kind: 'select', options: [['full','Nome completo'],['short','Nome abreviado']] },
            { name: 'soundEnabled', label: 'Som habilitado', kind: 'select', options: [['true','Sim'],['false','Não']] },
            { name: 'volume', label: 'Volume (0 a 1)', type: 'number', defaultValue: global?.volume ?? '0.8', step: '0.01', min: '0', max: '1' },
            { name: 'voiceName', label: 'Perfil / voz do narrador', kind: 'select', defaultValue: global?.voice_name ?? 'aeroporto-feminina', hint: 'A voz feminina natural é preferida automaticamente quando disponível no navegador', options: [['aeroporto-feminina','Feminina natural · estilo aeroporto'],['aeroporto-masculina','Masculina natural · estilo aeroporto'],['sistema','Voz padrão do navegador']] },
            { name: 'speechRate', label: 'Velocidade (0.5 a 2)', type: 'number', defaultValue: global?.speech_rate ?? '1', step: '0.1', min: '0.5', max: '2' },
            { name: 'alertDelayMs', label: 'Intervalo entre alerta e voz (ms)', type: 'number', defaultValue: String(global?.alert_delay_ms ?? 1200), step: '1', min: '0', max: '10000' },
            { name: 'repeatCount', label: 'Repetições do anúncio', type: 'number', defaultValue: String(global?.repeat_count ?? 2), step: '1', min: '1', max: '5' },
            { name: 'showRoom', label: 'Anunciar consultório', kind: 'checkbox' },
          ]} />
        </CardBody>
      </Card>
    </div>
  );
}
