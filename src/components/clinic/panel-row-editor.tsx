'use client';

import { useRef, useState } from 'react';
import { ImagePlus, Palette } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Td } from '@/components/ui/table';
import { deletePanelAction, generatePanelTokenAction, revokePanelTokenAction, savePanelAction, togglePanelAction } from '@/lib/clinic/actions/chamador';

interface Panel {
  id: string;
  name: string;
  unit_id: string | null;
  unit_name: string | null;
  specialty: string | null;
  active: boolean;
  display_format: string;
  sound_enabled: boolean;
  volume: string;
  voice_name: string | null;
  speech_rate: string;
  alert_delay_ms: number;
  repeat_count: number;
  show_history: number;
  video_source: string;
  video_url: string | null;
  video_file_name: string | null;
  spotlight_seconds: number;
  last_seen_at: string | null;
  has_token: boolean;
  token_expires_at: string | null;
  token_revoked: boolean;
  bg_image_name?: string | null;
  bg_image_has_content?: boolean;
  theme?: Record<string, string>;
}
interface Room { id: string; name: string }

const FONT_OPTIONS = [
  ['', 'Padrão do sistema'],
  ['Inter, system-ui, sans-serif', 'Inter'],
  ['Arial, Helvetica, sans-serif', 'Arial'],
  ['"Trebuchet MS", sans-serif', 'Trebuchet MS'],
  ['Verdana, Geneva, sans-serif', 'Verdana'],
  ['Georgia, serif', 'Georgia'],
  ['"Times New Roman", serif', 'Times New Roman'],
  ['"Courier New", monospace', 'Courier New'],
  ['Tahoma, Geneva, sans-serif', 'Tahoma'],
];

const COLOR_FIELDS = [
  { key: 'themeBgColor', label: 'Fundo do painel', defaultValue: '#052B43' },
  { key: 'themeHeaderTextColor', label: 'Texto do cabeçalho', defaultValue: '#FFFFFF' },
  { key: 'themeClockColor', label: 'Data e relógio', defaultValue: '#FFFFFF' },
  { key: 'themePanelTitleColor', label: 'Títulos CHAMADAS / ÚLTIMAS CHAMADAS', defaultValue: '#FFFFFF' },
  { key: 'themePanelLineColor', label: 'Linhas dos títulos', defaultValue: '#0FFCBE' },
  { key: 'themeCardBgColor', label: 'Fundo do card (senha atual)', defaultValue: '#0FFCBE' },
  { key: 'themeCardTextColor', label: 'Texto do card (senha atual)', defaultValue: '#052B43' },
  { key: 'themeHistoryCardBgColor', label: 'Fundo dos cards (histórico)', defaultValue: '#0B2A45' },
  { key: 'themeHistoryCardTextColor', label: 'Texto dos cards (histórico)', defaultValue: '#FFFFFF' },
] as const;

type ColorKey = (typeof COLOR_FIELDS)[number]['key'];
type ThemeState = Record<ColorKey, string>;

const DEFAULT_THEME: ThemeState = {
  themeBgColor: '#052B43',
  themeHeaderTextColor: '#FFFFFF',
  themeClockColor: '#FFFFFF',
  themePanelTitleColor: '#FFFFFF',
  themePanelLineColor: '#0FFCBE',
  themeCardBgColor: '#0FFCBE',
  themeCardTextColor: '#052B43',
  themeHistoryCardBgColor: '#0B2A45',
  themeHistoryCardTextColor: '#FFFFFF',
};

function themeFromPanel(theme: Record<string, string> | undefined): ThemeState {
  const t = theme ?? {};
  return {
    themeBgColor: t.bgColor || DEFAULT_THEME.themeBgColor,
    themeHeaderTextColor: t.headerTextColor || DEFAULT_THEME.themeHeaderTextColor,
    themeClockColor: t.clockColor || DEFAULT_THEME.themeClockColor,
    themePanelTitleColor: t.panelTitleColor || DEFAULT_THEME.themePanelTitleColor,
    themePanelLineColor: t.panelLineColor || DEFAULT_THEME.themePanelLineColor,
    themeCardBgColor: t.cardBgColor || DEFAULT_THEME.themeCardBgColor,
    themeCardTextColor: t.cardTextColor || DEFAULT_THEME.themeCardTextColor,
    themeHistoryCardBgColor: t.historyCardBgColor || DEFAULT_THEME.themeHistoryCardBgColor,
    themeHistoryCardTextColor: t.historyCardTextColor || DEFAULT_THEME.themeHistoryCardTextColor,
  };
}

export function PanelRowEditor({
  panel,
  rooms,
  specialties,
  online,
}: {
  panel: Panel;
  rooms: Room[];
  specialties: string[];
  online: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  const [sending, setSending] = useState(false);
  const [showColors, setShowColors] = useState(false);
  const [bgName, setBgName] = useState(panel.bg_image_name ?? '');
  const [fontFamily, setFontFamily] = useState(panel.theme?.fontFamily ?? '');
  const [theme, setTheme] = useState<ThemeState>(themeFromPanel(panel.theme));
  const fileRef = useRef<HTMLInputElement | null>(null);

  function setColor(key: ColorKey, value: string) {
    setTheme((prev) => ({ ...prev, [key]: value }));
  }

  async function upload() {
    if (!file) { setStatus('Selecione um arquivo de vídeo.'); return; }
    if (!file.type.startsWith('video/')) { setStatus('O arquivo deve ser um vídeo.'); return; }
    setSending(true);
    setStatus('Enviando...');
    try {
      const fd = new FormData();
      fd.set('file', file);
      const res = await fetch('/api/chamador/video/' + panel.id, { method: 'POST', body: fd });
      const data = await res.json();
      setStatus(res.ok ? ('Vídeo enviado: ' + data.name) : (data.error ?? 'Falha no envio.'));
    } catch {
      setStatus('Falha de conexão.');
    } finally {
      setSending(false);
    }
  }

  if (editing) {
    return (
      <tr>
        <Td colSpan={7}>
          <div className="space-y-4 rounded-xl border border-line bg-slate-50/60 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[15px] font-bold text-navy-900">Editando painel: {panel.name}</p>
              <button type="button" onClick={() => setEditing(false)} className="text-[13px] font-bold text-ink-500 hover:underline">Cancelar</button>
            </div>

            <form action={savePanelAction} encType="multipart/form-data" className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="id" value={panel.id} />
              <label className="text-[13px] font-semibold text-ink-600">Nome do painel *
                <input name="name" defaultValue={panel.name} required className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Unidade
                <select name="unitId" defaultValue={panel.unit_id ?? ''} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="">Todas as unidades da clínica</option>
                  {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Especialidade
                <select name="specialty" defaultValue={panel.specialty ?? ''} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="">Unidade inteira</option>
                  {panel.specialty && !specialties.includes(panel.specialty) ? <option value={panel.specialty}>{panel.specialty}</option> : null}
                  {specialties.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Localização
                <input name="location" defaultValue={''} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Exibição do nome
                <select name="displayFormat" defaultValue={panel.display_format} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="full">Nome completo</option>
                  <option value="short">Nome abreviado</option>
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Histórico visível (0 a 20)
                <input name="showHistory" type="number" defaultValue={panel.show_history} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Som habilitado
                <select name="soundEnabled" defaultValue={String(panel.sound_enabled)} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="true">Sim</option>
                  <option value="false">Não</option>
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Volume
                <input name="volume" type="number" step="0.1" min="0" max="1" defaultValue={panel.volume} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Velocidade da voz
                <input name="speechRate" type="number" step="0.1" defaultValue={panel.speech_rate} className="mt-1 h-10 w-[90%] rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Atraso do anúncio (ms)
                <input name="alertDelayMs" type="number" defaultValue={panel.alert_delay_ms} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Repetições
                <input name="repeatCount" type="number" defaultValue={panel.repeat_count} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Vídeo institucional
                <select name="videoSource" defaultValue={panel.video_source} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                  <option value="nenhum">Sem vídeo</option>
                  <option value="link">Link externo (YouTube/Vimeo/URL)</option>
                  <option value="arquivo">Arquivo de vídeo enviado</option>
                </select>
              </label>
              <label className="text-[13px] font-semibold text-ink-600">URL do vídeo
                <input name="videoUrl" defaultValue={panel.video_url ?? ''} placeholder="https://..." className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>
              <label className="text-[13px] font-semibold text-ink-600">Destaque da chamada (3 a 120 s)
                <input name="spotlightSeconds" type="number" min={3} max={120} defaultValue={panel.spotlight_seconds} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]" />
              </label>

              <div className="sm:col-span-2 border-t border-line pt-4">
                <p className="mb-3 text-[14px] font-bold text-navy-900">Personalização visual do painel</p>
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <input ref={fileRef} name="bgImage" type="file" accept="image/*" className="hidden" onChange={(e) => setBgName(e.target.files?.[0]?.name ?? panel.bg_image_name ?? '')} />
                    <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-[13px] font-bold text-navy-900 hover:bg-slate-50">
                      <ImagePlus className="h-4 w-4" />
                      Imagem de fundo
                    </button>
                    {bgName ? <p className="mt-1 text-[12px] text-ink-500">{bgName}</p> : null}
                  </div>
                  <button type="button" onClick={() => setShowColors((v) => !v)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-[13px] font-bold text-navy-900 hover:bg-slate-50">
                    <Palette className="h-4 w-4" />
                    Personalizar cor
                  </button>
                  <label className="min-w-[220px] text-[13px] font-semibold text-ink-600">Fonte dos textos
                    <select name="themeFontFamily" value={fontFamily} onChange={(e) => setFontFamily(e.target.value)} className="mt-1 h-10 w-full rounded-xl border border-line bg-white px-3 text-[14px]">
                      {FONT_OPTIONS.map(([v, l]) => <option key={v || 'default'} value={v}>{l}</option>)}
                    </select>
                  </label>
                </div>
              </div>

              {showColors ? (
                <div className="sm:col-span-2 rounded-xl border border-line bg-white p-4">
                  <p className="mb-3 text-[13px] font-bold text-navy-900">Editor de cores</p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {COLOR_FIELDS.map((f) => (
                      <label key={f.key} className="flex items-center gap-3 rounded-lg border border-line bg-slate-50/60 px-3 py-2 text-[13px] text-ink-700">
                        <input type="color" name={f.key} value={theme[f.key]} onChange={(e) => setColor(f.key, e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent p-0" />
                        <span className="min-w-0 flex-1">{f.label}</span>
                        <span className="font-mono text-[11px] text-ink-400">{theme[f.key]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="sm:col-span-2 flex gap-3">
                <button type="submit" className="h-10 rounded-xl bg-navy-900 px-4 text-[13px] font-bold text-white">Salvar alterações</button>
                <button type="button" onClick={() => setEditing(false)} className="h-10 rounded-xl border border-line bg-white px-4 text-[13px] font-bold text-navy-900">Cancelar</button>
              </div>
            </form>

            <div className="border-t border-line pt-3">
              <p className="mb-2 text-[13px] font-bold text-ink-600">Arquivo de vídeo (máx. 25 MB)</p>
              <div className="flex flex-wrap items-end gap-2">
                <input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block text-[13px]" />
                <button type="button" onClick={upload} disabled={sending} className="h-10 rounded-xl bg-navy-900 px-4 text-[13px] font-bold text-white disabled:opacity-50">
                  {sending ? 'Enviando...' : 'Enviar vídeo'}
                </button>
                {status ? <p className="w-full text-[13px] text-ink-500">{status}</p> : null}
              </div>
            </div>
          </div>
        </Td>
      </tr>
    );
  }

  return (
    <tr>
      <Td className="font-semibold text-navy-900">{panel.name}</Td>
      <Td>{panel.unit_name ?? 'Todas as unidades'}</Td>
      <Td>{panel.specialty ?? 'Todas'}</Td>
      <Td>{panel.video_source === 'link' ? (panel.video_url ?? 'Link') : panel.video_source === 'arquivo' ? (panel.video_file_name ?? 'Arquivo') : '—'}</Td>
      <Td><Badge tone={online ? 'success' : 'neutral'} dot>{online ? 'Online' : 'Offline'}</Badge></Td>
      <Td>{panel.has_token ? (panel.token_revoked ? 'Revogado' : ('Expira ' + (panel.token_expires_at ?? '—'))) : 'Sem token'}</Td>
      <Td>
        <div className="flex flex-wrap gap-2">
          <form action={togglePanelAction}><input type="hidden" name="id" value={panel.id} /><button type="submit" className="text-[15px] font-bold text-navy-900 hover:underline">{panel.active ? 'Desativar' : 'Ativar'}</button></form>
          <form action={generatePanelTokenAction}><input type="hidden" name="panelId" value={panel.id} /><input type="hidden" name="hours" value="720" /><button type="submit" className="text-[15px] font-bold text-navy-900 hover:underline">Gerar token</button></form>
          {panel.has_token && !panel.token_revoked ? <form action={revokePanelTokenAction}><input type="hidden" name="panelId" value={panel.id} /><button type="submit" className="text-[15px] font-bold text-danger hover:underline">Revogar</button></form> : null}
          <button type="button" onClick={() => setEditing(true)} className="text-[15px] font-bold text-navy-900 hover:underline">Editar</button>
          <form action={deletePanelAction}><input type="hidden" name="id" value={panel.id} /><button type="submit" className="text-[15px] font-bold text-danger hover:underline">Excluir</button></form>
        </div>
      </Td>
    </tr>
  );
}
