'use client';

import { useActionState } from 'react';
import { Settings, Save } from 'lucide-react';
import { saveTelemedicineSettingsAction } from '@/lib/clinic/actions/telemedicina';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';

type SettingsData = {
  enabled: boolean;
  waiting_room_enabled: boolean;
  consent_required: boolean;
  recording_enabled: boolean;
  max_participants: number;
  default_room_duration_min: number;
};

export default function TelemedicineSettingsClient({ initial }: { initial: SettingsData }) {
  const [state, action, pending] = useActionState(saveTelemedicineSettingsAction, {});
  return (
    <Card>
      <CardHeader title="Configurações de telemedicina" description="Configurações por clínica. Gravação fica desabilitada por padrão." />
      <CardBody>
        <form action={action} className="space-y-4">
          {state.error ? <div className="rounded-xl border border-red-200 bg-danger-soft/60 px-4 py-3 text-xs font-medium text-red-700">{state.error}</div> : null}
          {state.success ? <div className="rounded-xl border border-emerald-200 bg-success-soft/60 px-4 py-3 text-xs font-medium text-emerald-700">{state.success}</div> : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm text-ink-800"><input type="checkbox" name="enabled" defaultChecked={initial.enabled} className="h-4 w-4" /> Habilitar telemedicina na clínica</label>
            <label className="flex items-center gap-2 text-sm text-ink-800"><input type="checkbox" name="waitingRoomEnabled" defaultChecked={initial.waiting_room_enabled} className="h-4 w-4" /> Sala de espera habilitada</label>
            <label className="flex items-center gap-2 text-sm text-ink-800"><input type="checkbox" name="consentRequired" defaultChecked={initial.consent_required} className="h-4 w-4" /> Exigir consentimento</label>
            <label className="flex items-center gap-2 text-sm text-ink-800"><input type="checkbox" name="recordingEnabled" defaultChecked={initial.recording_enabled} className="h-4 w-4" /> Permitir gravação (desabilitado por padrão)</label>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Máximo de participantes" htmlFor="maxParticipants">
              <Input id="maxParticipants" name="maxParticipants" type="number" min={2} max={50} defaultValue={String(initial.max_participants)} />
            </Field>
            <Field label="Duração padrão da sala (min)" htmlFor="defaultRoomDurationMin">
              <Input id="defaultRoomDurationMin" name="defaultRoomDurationMin" type="number" min={5} max={480} defaultValue={String(initial.default_room_duration_min)} />
            </Field>
          </div>

          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-ink-400">Provedor de vídeo: LiveKit (configuração de credenciais na Fase 2). Nenhum segredo é exibido aqui.</p>
            <Button type="submit" disabled={pending}><Save className={`h-4 w-4 ${pending ? 'animate-pulse' : ''}`} />{pending ? 'Salvando...' : 'Salvar configurações'}</Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
