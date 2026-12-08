'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ImagePlus, Palette, Plus, X } from 'lucide-react';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Button, ButtonLink } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { savePanelAction } from '@/lib/clinic/actions/chamador';

interface Room { id: string; name: string }

const FONT_OPTIONS = [
  ['','Padrão do sistema'],
  ['Inter, system-ui, sans-serif','Inter'],
  ['Arial, Helvetica, sans-serif','Arial'],
  ['"Trebuchet MS", sans-serif','Trebuchet MS'],
  ['Verdana, Geneva, sans-serif','Verdana'],
  ['Georgia, serif','Georgia'],
  ['"Times New Roman", serif','Times New Roman'],
  ['"Courier New", monospace','Courier New'],
  ['Tahoma, Geneva, sans-serif','Tahoma'],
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

type ColorKey = typeof COLOR_FIELDS[number]['key'];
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

export function NewPanelForm({
  rooms,
  specialties,
}: {
  rooms: Room[];
  specialties: string[];
}) {
  const [open, setOpen] = useState(false);
  const [showColors, setShowColors] = useState(false);
  const [bgName, setBgName] = useState('');
  const [bgPreview, setBgPreview] = useState<string | null>(null);
  const [fontFamily, setFontFamily] = useState('');
  const [theme, setTheme] = useState<ThemeState>(DEFAULT_THEME);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => { if (bgPreview) URL.revokeObjectURL(bgPreview); };
  }, [bgPreview]);

  function setColor(key: ColorKey, value: string) {
    setTheme((prev) => ({ ...prev, [key]: value }));
  }

  function onBgChange(file: File | null) {
    setBgName(file?.name ?? '');
    setBgPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-ink-400">Chamador</p>
          <div className="flex items-start gap-2.5">
            <span className="mt-1.5 h-6 w-1 shrink-0 rounded-full bg-mint-400" aria-hidden />
            <div>
              <h1 className="text-xl font-bold tracking-tight text-navy-900 sm:text-2xl">Painéis públicos</h1>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-500 sm:text-sm">Cada monitor possui token individual, com expiração e revogação. O token aparece uma única vez.</p>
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
            {open ? 'Fechar' : 'Cadastrar painel'}
          </button>
          <ButtonLink href="/app/chamador" variant="outline" size="sm">
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar
          </ButtonLink>
        </div>
      </div>

      {open ? (
        <Card>
          <CardHeader title="Novo painel" description="Vincule à unidade inteira ou a uma especialidade específica." />
          <CardBody>
            <form action={savePanelAction} encType="multipart/form-data" className="grid gap-4 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <Field label="Nome do painel *" htmlFor="name">
                  <Input id="name" name="name" required />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Unidade" htmlFor="unitId">
                  <Select id="unitId" name="unitId" defaultValue="">
                    <option value="">Todas as unidades da clínica</option>
                    {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </Select>
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Especialidade" htmlFor="specialty">
                  <Select id="specialty" name="specialty" defaultValue="">
                    <option value="">Unidade inteira</option>
                    {specialties.map((s) => <option key={s} value={s}>{s}</option>)}
                  </Select>
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Localização" htmlFor="location">
                  <Input id="location" name="location" />
                </Field>
              </div>

              <div className="sm:col-span-3">
                <Field label="Exibição do nome" htmlFor="displayFormat">
                  <Select id="displayFormat" name="displayFormat" defaultValue="full">
                    <option value="full">Nome completo</option>
                    <option value="short">Nome abreviado</option>
                  </Select>
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Histórico visível (0 a 20)" htmlFor="showHistory">
                  <Input id="showHistory" name="showHistory" type="number" defaultValue="5" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Som habilitado" htmlFor="soundEnabled">
                  <Select id="soundEnabled" name="soundEnabled" defaultValue="true">
                    <option value="true">Sim</option>
                    <option value="false">Não</option>
                  </Select>
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Volume" htmlFor="volume">
                  <Input id="volume" name="volume" type="number" defaultValue="0.8" />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Velocidade da voz" htmlFor="speechRate">
                  <Input id="speechRate" name="speechRate" type="number" defaultValue="1" className="w-[90%]" />
                </Field>
              </div>

              <div className="sm:col-span-4">
                <Field label="Atraso do anúncio (ms)" htmlFor="alertDelayMs">
                  <Input id="alertDelayMs" name="alertDelayMs" type="number" defaultValue="1200" />
                </Field>
              </div>
              <div className="sm:col-span-3">
                <Field label="Repetições" htmlFor="repeatCount">
                  <Input id="repeatCount" name="repeatCount" type="number" defaultValue="2" />
                </Field>
              </div>
              <div className="sm:col-span-5">
                <Field label="Vídeo institucional" htmlFor="videoSource">
                  <Select id="videoSource" name="videoSource" defaultValue="nenhum">
                    <option value="nenhum">Sem vídeo</option>
                    <option value="link">Link externo (YouTube/Vimeo/URL)</option>
                    <option value="arquivo">Arquivo de vídeo enviado</option>
                  </Select>
                </Field>
              </div>

              <div className="sm:col-span-8">
                <Field label="URL do vídeo" htmlFor="videoUrl" hint="Usado quando a origem for Link externo">
                  <Input id="videoUrl" name="videoUrl" placeholder="https://..." />
                </Field>
              </div>
              <div className="sm:col-span-4">
                <Field label="Duração do destaque da chamada (3 a 120 s)" htmlFor="spotlightSeconds" hint="Ao chamar, o vídeo pausa e a senha aparece em tela cheia por esse tempo">
                  <Input id="spotlightSeconds" name="spotlightSeconds" type="number" defaultValue="21" min="3" max="120" step="1" />
                </Field>
              </div>

              <div className="sm:col-span-12 border-t border-line pt-4">
                <p className="mb-3 text-[14px] font-bold text-navy-900">Personalização visual do painel</p>
                <div className="flex flex-wrap items-end gap-3">
                  <div>
                    <input ref={fileRef} id="bgImage" name="bgImage" type="file" accept="image/*" className="hidden" onChange={(e) => onBgChange(e.target.files?.[0] ?? null)} />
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
                  <div className="min-w-[220px]">
                    <Field label="Fonte dos textos" htmlFor="themeFontFamily">
                      <Select id="themeFontFamily" name="themeFontFamily" value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}>
                        {FONT_OPTIONS.map(([v,l]) => <option key={v || 'default'} value={v}>{l}</option>)}
                      </Select>
                    </Field>
                  </div>
                </div>
              </div>

              {showColors ? (
                <div className="sm:col-span-12 rounded-xl border border-line bg-slate-50/60 p-4">
                  <p className="mb-3 text-[13px] font-bold text-navy-900">Editor de cores</p>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {COLOR_FIELDS.map((f) => (
                      <label key={f.key} className="flex items-center gap-3 rounded-lg border border-line bg-white px-3 py-2 text-[13px] text-ink-700">
                        <input type="color" name={f.key} value={theme[f.key]} onChange={(e) => setColor(f.key, e.target.value)} className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent p-0" />
                        <span className="min-w-0 flex-1">{f.label}</span>
                        <span className="font-mono text-[11px] text-ink-400">{theme[f.key]}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="sm:col-span-12">
                <p className="mb-2 text-[14px] font-bold text-navy-900">Pré-visualização do painel</p>
                <div className="overflow-hidden rounded-2xl border border-line">
                  <div
                    className="p-4 text-white"
                    style={{
                      fontFamily: fontFamily || undefined,
                      backgroundColor: theme.themeBgColor,
                      backgroundImage: bgPreview ? 'url(' + bgPreview + ')' : undefined,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }}
                  >
                    <div className="mb-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-[20px] font-bold" style={{ color: theme.themeHeaderTextColor }}>ClinicOS</p>
                        <p className="text-[12px] opacity-70" style={{ color: theme.themeHeaderTextColor }}>Clínica Demonstração</p>
                      </div>
                      <p className="font-mono text-[20px] font-bold" style={{ color: theme.themeClockColor }}>07/12/2026 14:30</p>
                    </div>
                    <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
                      <div className="flex min-h-[140px] items-center justify-center rounded-[18px] border border-white/10 bg-white/5 text-[13px] text-white/60">
                        Vídeo / conteúdo
                      </div>
                      <div className="space-y-2">
                        <div className="flex items-center gap-3">
                          <p className="shrink-0 text-[13px] font-bold uppercase tracking-[0.12em]" style={{ color: theme.themePanelTitleColor }}>Chamadas</p>
                          <span className="h-[3px] flex-1" style={{ backgroundColor: theme.themePanelLineColor, opacity: 0.5 }} />
                        </div>
                        <div className="rounded-[16px] p-3 shadow" style={{ backgroundColor: theme.themeCardBgColor, color: theme.themeCardTextColor }}>
                          <p className="text-[10px] font-bold uppercase tracking-widest">Senha atual</p>
                          <p className="font-mono text-[34px] font-black leading-none">A001</p>
                          <p className="mt-1 text-[16px] font-bold">Maria Silva</p>
                          <p className="text-[12px]">Consultório 1</p>
                        </div>
                        <div className="flex items-center gap-3">
                          <p className="shrink-0 text-[11px] uppercase tracking-widest" style={{ color: theme.themePanelTitleColor }}>Últimas chamadas</p>
                          <span className="h-[3px] flex-1" style={{ backgroundColor: theme.themePanelLineColor, opacity: 0.5 }} />
                        </div>
                        <div className="rounded-[12px] px-3 py-2" style={{ backgroundColor: theme.themeHistoryCardBgColor, color: theme.themeHistoryCardTextColor }}>
                          <p className="font-mono text-[16px] font-bold">A000</p>
                          <p className="text-[12px] opacity-90">João Santos</p>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="sm:col-span-12">
                <Button type="submit">Salvar painel</Button>
              </div>
            </form>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}