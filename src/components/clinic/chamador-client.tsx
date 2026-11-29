'use client';

import { useEffect, useState } from 'react';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { StatCard } from '@/components/ui/stat-card';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { Users, Bell, Activity, UserX } from 'lucide-react';
import {
  callPatientAction, recallPatientAction, confirmPresenceAction,
  startServiceAction, noShowAction, cancelTicketAction, completeTicketAction,
} from '@/lib/clinic/actions/chamador';

export interface ChamadorTicket {
  id: string;
  ticket: string;
  patient_name: string;
  unit_name: string;
  specialty: string;
  room: string | null;
  professional_name: string | null;
  status: string;
  scheduled_start: string;
  called_at: string | null;
}

interface Snapshot {
  active: ChamadorTicket[];
  waiting: number;
  called: number;
  inService: number;
  noShow: number;
  lastCalls: Array<{
    id: string; ticket_text: string; patient_name: string; room: string | null;
    unit_name: string; called_at: string; call_type: string;
  }>;
}

export function ChamadorLive({
  initial,
  units,
  canCall,
  back,
}: {
  initial: Snapshot;
  units: Array<{ id: string; name: string }>;
  canCall: boolean;
  back: string;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot>(initial);
  const [connected, setConnected] = useState(false);
  const [unitId, setUnitId] = useState('');

  useEffect(() => {
    const source = new EventSource(`/api/chamador/stream${unitId ? `?unitId=${unitId}` : ''}`);
    source.addEventListener('snapshot', (event) => {
      try { setSnapshot(JSON.parse((event as MessageEvent).data) as Snapshot); setConnected(true); }
      catch { /* ignora payload inválido */ }
    });
    source.addEventListener('error', () => setConnected(false));
    source.onopen = () => setConnected(true);
    source.onerror = () => setConnected(false);
    return () => source.close();
  }, [unitId]);

  const actionForm = (
    action: (formData: FormData) => Promise<void>,
    ticket: ChamadorTicket,
    label: string,
    variant: 'primary' | 'secondary' | 'outline' | 'danger' = 'secondary',
  ) => (
    <form action={action} className="inline">
      <input type="hidden" name="ticketId" value={ticket.id} />
      <input type="hidden" name="back" value={back} />
      <Button type="submit" size="sm" variant={variant}>{label}</Button>
    </form>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="unitFilter" className="text-[15px] font-bold text-ink-600">Unidade</label>
          <select
            id="unitFilter"
            value={unitId}
            onChange={(e) => setUnitId(e.target.value)}
            className="h-10 rounded-xl border border-line bg-white px-3 text-[15px]"
          >
            <option value="">Todas as unidades</option>
            {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <Badge tone={connected ? 'success' : 'danger'} dot>
          {connected ? 'Painéis conectados' : 'Reconectando…'}
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Aguardando" value={snapshot.waiting} icon={Users} tone="warning" />
        <StatCard label="Chamados" value={snapshot.called} icon={Bell} tone="mint" />
        <StatCard label="Em atendimento" value={snapshot.inService} icon={Activity} tone="info" />
        <StatCard label="Não compareceram" value={snapshot.noShow} icon={UserX} tone="danger" />
      </div>

      <Card>
        <CardHeader title="Fila ativa" description={`${snapshot.active.length} senha(s) em andamento`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Senha</Th><Th>Paciente</Th><Th>Unidade / consultório</Th><Th>Especialidade</Th><Th>Profissional</Th><Th>Chamada</Th><Th>Situação</Th><Th>Ações</Th></tr></thead>
              <tbody>
                {snapshot.active.length === 0 ? <TableEmpty colSpan={8}>Nenhuma senha ativa no momento.</TableEmpty> : snapshot.active.map((t) => (
                  <tr key={t.id}>
                    <Td><span className="font-mono text-[17px] font-bold text-navy-900">{t.ticket}</span></Td>
                    <Td className="font-semibold text-navy-900">{t.patient_name}</Td>
                    <Td>{t.unit_name}{t.room ? ` · ${t.room}` : ''}</Td>
                    <Td>{t.specialty || '—'}</Td>
                    <Td>{t.professional_name ?? '—'}</Td>
                    <Td className="font-mono text-[13px]">{t.called_at ?? '—'}</Td>
                    <Td><StatusBadge status={t.status} /></Td>
                    <Td>
                      {canCall ? (
                        <div className="flex flex-wrap gap-1">
                          {(t.status === 'waiting' || t.status === 'called') ? actionForm(callPatientAction, t, 'Chamar', 'primary') : null}
                          {t.status === 'called' ? actionForm(recallPatientAction, t, 'Repetir') : null}
                          {t.status === 'called' ? actionForm(confirmPresenceAction, t, 'Presente') : null}
                          {(t.status === 'called' || t.status === 'present') ? actionForm(startServiceAction, t, 'Iniciar', 'primary') : null}
                          {(t.status === 'waiting' || t.status === 'called') ? actionForm(noShowAction, t, 'Faltou', 'danger') : null}
                          {(t.status === 'waiting' || t.status === 'called') ? actionForm(cancelTicketAction, t, 'Cancelar', 'outline') : null}
                          {t.status === 'in_service' ? actionForm(completeTicketAction, t, 'Finalizar', 'primary') : null}
                        </div>
                      ) : <span className="text-[13px] text-ink-500">Somente leitura</span>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Últimas chamadas" description="Histórico preservado, incluindo rechamadas" />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Senha</Th><Th>Paciente</Th><Th>Consultório</Th><Th>Unidade</Th><Th>Tipo</Th><Th>Horário</Th></tr></thead>
              <tbody>
                {snapshot.lastCalls.length === 0 ? <TableEmpty colSpan={6}>Nenhuma chamada registrada.</TableEmpty> : snapshot.lastCalls.map((c) => (
                  <tr key={c.id}>
                    <Td className="font-mono font-bold text-navy-900">{c.ticket_text}</Td>
                    <Td>{c.patient_name}</Td><Td>{c.room ?? '—'}</Td><Td>{c.unit_name}</Td>
                    <Td>{c.call_type === 'rechamada' ? 'Rechamada' : 'Chamada'}</Td>
                    <Td className="font-mono text-[13px]">{c.called_at}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
        </CardBody>
      </Card>
    </div>
  );
}
