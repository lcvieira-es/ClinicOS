'use client';

import { useState } from 'react';
import { ArrowLeft, Plus, X } from 'lucide-react';
import { ConfigForm } from '@/components/clinic/config-form';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { ButtonLink } from '@/components/ui/button';
import { saveQueueSettingAction } from '@/lib/clinic/actions/chamador';

interface Room { id: string; name: string; type: string }

export function SenhasHeader({
  rooms,
  specialties,
}: {
  rooms: Room[];
  specialties: string[];
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-ink-400">Chamador</p>
          <div className="flex items-start gap-2.5">
            <span className="mt-1.5 h-6 w-1 shrink-0 rounded-full bg-mint-400" aria-hidden />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">Configuração de senhas</h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-500 sm:text-sm">Prefixo e início da numeração por unidade e especialidade. A sequência reinicia a cada dia.</p>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex h-9 items-center gap-2 rounded-xl bg-navy-900 px-4 text-[14px] font-bold text-white hover:bg-navy-800"
          >
            {open ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {open ? 'Fechar' : 'Nova senha'}
          </button>
          <ButtonLink href="/app/chamador" variant="outline" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar
          </ButtonLink>
        </div>
      </div>

      {open ? (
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
      ) : null}
    </div>
  );
}
