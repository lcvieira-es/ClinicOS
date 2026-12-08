'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { saveQueueSettingAction } from '@/lib/clinic/actions/chamador';

interface Setting {
  id: string;
  unit_id: string | null;
  unit_name: string | null;
  specialty: string;
  prefix: string;
  start_number: number;
  display_format: string;
  sound_enabled: boolean;
  volume: string;
  speech_rate: string;
  alert_delay_ms: number;
  repeat_count: number;
  active: boolean;
}

interface Room { id: string; name: string; type: string }

export function SettingsManager({
  settings,
  rooms,
  specialties,
}: {
  settings: Setting[];
  rooms: Room[];
  specialties: string[];
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingIndex = editingId ? settings.findIndex((s) => s.id === editingId) : -1;
  const editing = editingIndex >= 0 ? settings[editingIndex] : null;

  return (
    <div className="space-y-5">
      {editing ? (
        <Card>
          <CardHeader title={`Editando configuração — ITEM ${editingIndex + 1}`} description={`${editing.unit_name ?? 'Todas as unidades'} · ${editing.specialty || 'Todas as especialidades'}`} />
          <CardBody>
            <form action={saveQueueSettingAction} className="grid gap-3 sm:grid-cols-2">
              <label className="text-[13px] font-semibold text-ink-600">Unidade
                <select name="unitId" defaultValue={editing.unit_id ?? ''} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="">Todas as unidades</option>
                  {rooms.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.type})</option>)}
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Especialidade
                <select name="specialty" defaultValue={editing.specialty ?? ''} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="">Todas as especialidades</option>
                  {specialties.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Prefixo *
                <input name="prefix" required defaultValue={editing.prefix} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Número inicial
                <input name="startNumber" type="number" min={0} step={1} defaultValue={editing.start_number} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Exibição do nome
                <select name="displayFormat" defaultValue={editing.display_format} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="full">Nome completo</option>
                  <option value="short">Nome abreviado</option>
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Áudio habilitado
                <select name="soundEnabled" defaultValue={String(editing.sound_enabled)} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="true">Sim</option>
                  <option value="false">Não</option>
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Volume (0 a 1)
                <input name="volume" type="number" min={0} max={1} step={0.01} defaultValue={editing.volume} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Velocidade da voz (0.5 a 2)
                <input name="speechRate" type="number" min={0.5} max={2} step={0.1} defaultValue={editing.speech_rate} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Atraso do anúncio (ms)
                <input name="alertDelayMs" type="number" min={0} max={10000} step={1} defaultValue={editing.alert_delay_ms} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Repetições (1 a 5)
                <input name="repeatCount" type="number" min={1} max={5} step={1} defaultValue={editing.repeat_count} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="flex items-center gap-2 text-[13px] font-semibold text-ink-600">
                <input name="showRoom" type="checkbox" defaultChecked className="h-4 w-4 accent-navy-900" />
                Mostrar consultório
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Situação
                <select name="active" defaultValue={String(editing.active)} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="true">Ativa</option>
                  <option value="false">Inativa</option>
                </select>
              </label>
              <div className="sm:col-span-2 flex gap-3">
                <button type="submit" className="h-10 rounded-xl bg-navy-900 px-4 text-[13px] font-bold text-white">Salvar alterações</button>
                <button type="button" onClick={() => setEditingId(null)} className="h-10 rounded-xl border border-line bg-white px-4 text-[13px] font-bold text-navy-900">Cancelar</button>
              </div>
            </form>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Configurações salvas" description={`${settings.length} regra(s)`} />
        <CardBody>
          <TableShell><Table><thead><tr><Th className="w-16">Item</Th><Th>Unidade</Th><Th>Especialidade</Th><Th>Prefixo</Th><Th>Início</Th><Th>Exibição</Th><Th>Áudio</Th><Th>Ativa</Th><Th /></tr></thead><tbody>
            {settings.length === 0 ? <TableEmpty colSpan={9}>Nenhuma configuração. O padrão é prefixo C, início em 1, nome completo e áudio ligado.</TableEmpty> : settings.map((s, index) => (
              <tr key={s.id} className={editingId === s.id ? 'bg-sky-50/60' : undefined}>
                <Td className="font-mono font-bold text-navy-900">{index + 1}</Td>
                <Td>{s.unit_name ?? 'Todas as unidades'}</Td>
                <Td>{s.specialty || 'Todas'}</Td>
                <Td className="font-mono font-bold text-navy-900">{s.prefix}</Td>
                <Td>{s.start_number}</Td>
                <Td>{s.display_format === 'short' ? 'Abreviada' : 'Nome completo'}</Td>
                <Td>{s.sound_enabled ? 'Sim' : 'Não'}</Td>
                <Td><Badge tone={s.active ? 'success' : 'neutral'}>{s.active ? 'Ativa' : 'Inativa'}</Badge></Td>
                <Td>
                  <button type="button" onClick={() => setEditingId(s.id)} className="text-[15px] font-bold text-navy-900 hover:underline">
                    Editar
                  </button>
                </Td>
              </tr>
            ))}
          </tbody></Table></TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
