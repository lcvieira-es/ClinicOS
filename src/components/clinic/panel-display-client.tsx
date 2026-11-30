'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface Snapshot {
  clinic: string;
  panel: string;
  format: string;
  soundEnabled: boolean;
  volume: number;
  voiceName: string | null;
  rate: number;
  alertDelayMs: number;
  repeatCount: number;
  ticket: string | null;
  patient: string | null;
  room: string | null;
  specialty: string | null;
  history: Array<{ ticket: string; patient: string; room: string | null; at: string }>;
  serverTime: string;
}

/** Perfis de voz disponíveis no painel. O perfil padrão imita o comunicador de aeroporto. */
export const VOICE_PROFILES = [
  { value: 'aeroporto-feminina', label: 'Feminina natural · estilo aeroporto' },
  { value: 'aeroporto-masculina', label: 'Masculina natural · estilo aeroporto' },
  { value: 'sistema', label: 'Voz padrão do navegador' },
] as const;

type VoiceProfile = (typeof VOICE_PROFILES)[number]['value'];

/** Nomes de vozes femininas pt-BR mais comuns nos navegadores/sistemas. */
const FEMALE_PT_BR = [
  'microsoft aria', 'microsoft francisca', 'francisca', 'aria',
  'google português (brasil)', 'google portuguese (brazil)',
  'luciana', 'helena', 'marina', '巴西葡萄牙语',
];
const MALE_PT_BR = ['microsoft guilherme', 'guilherme', 'microsoft lucas', 'lucas', 'daniel'];

function pickVoice(profile: string, configured: string | null): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const pt = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith('pt'));
  const pool = pt.length > 0 ? pt : voices;
  if (!pool.length) return null;

  // Nome de voz configurado explicitamente pelo administrador.
  if (configured && !configured.startsWith('aeroporto-') && configured !== 'sistema') {
    const exact = voices.find((v) => v.name === configured || v.name.toLowerCase() === configured.toLowerCase());
    if (exact) return exact;
  }
  if (profile === 'sistema') return pool[0] ?? null;

  const wantFemale = profile !== 'aeroporto-masculina';
  const names = wantFemale ? FEMALE_PT_BR : MALE_PT_BR;
  const preferred = pool.find((v) => names.some((n) => v.name.toLowerCase().includes(n)));
  if (preferred) return preferred;
  // heurística: nomes tipicamente femininos quando não há correspondência exata
  return pool.find((v) => /aria|francisca|luciana|helena|marina|female|mulher|samantha|victoria/i.test(v.name))
    ?? pool[0]
    ?? null;
}

/**
 * Painel público em tela cheia.
 * Alerta: arquivo WAV CC0 baixado (sino estilo aeroporto), com fallback Web Audio.
 * Narração: SpeechSynthesis em pt-BR, com voz feminina natural preferencial,
 * fila de anúncios e ativação manual para navegadores que bloqueiam autoplay.
 */
export function PainelDisplay({ token }: { token: string }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [volume, setVolume] = useState(0.8);
  const [showHistory, setShowHistory] = useState(true);
  const [voiceProfile, setVoiceProfile] = useState<VoiceProfile>('aeroporto-feminina');
  const lastAnnounced = useRef<string>('');
  const audioCtx = useRef<AudioContext | null>(null);
  const chime = useRef<HTMLAudioElement | null>(null);
  const queue = useRef<string[]>([]);
  const speaking = useRef(false);

  if (typeof window !== 'undefined' && !chime.current) {
    chime.current = new Audio('/audio/chamador-chime.wav');
    chime.current.preload = 'auto';
  }

  const playAlert = useCallback((gain: number) => {
    if (!soundOn) return;
    try {
      const file = chime.current;
      if (file) {
        file.pause();
        file.currentTime = 0;
        file.volume = Math.min(1, Math.max(0, gain));
        void file.play().catch(() => fallbackBeep());
        return;
      }
      fallbackBeep();
    } catch { fallbackBeep(); }

    function fallbackBeep() {
      try {
        const ctx = audioCtx.current ?? new AudioContext();
        audioCtx.current = ctx;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(1175, ctx.currentTime + 0.12);
        g.gain.setValueAtTime(gain, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.connect(g).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.36);
      } catch { /* áudio indisponível */ }
    }
  }, [soundOn]);

  const speak = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const run = () => {
      if (speaking.current) return;
      const next = queue.current.shift();
      if (!next) return;
      speaking.current = true;
      const utterance = new SpeechSynthesisUtterance(next);
      utterance.lang = 'pt-BR';
      utterance.rate = data?.rate ?? 0.95;
      utterance.pitch = voiceProfile.startsWith('aeroporto-') ? 1.05 : 1;
      utterance.volume = volume;
      const voice = pickVoice(voiceProfile, data?.voiceName ?? null);
      if (voice) utterance.voice = voice;
      utterance.onend = () => { speaking.current = false; run(); };
      utterance.onerror = () => { speaking.current = false; run(); };
      window.speechSynthesis.speak(utterance);
    };
    queue.current.push(text);
    run();
  }, [data?.rate, data?.voiceName, volume, voiceProfile]);

  const announce = useCallback((snapshot: Snapshot) => {
    if (!snapshot.ticket || !snapshot.patient) return;
    const key = `${snapshot.ticket}|${snapshot.patient}|${snapshot.history[0]?.at ?? ''}`;
    if (key === lastAnnounced.current) return;
    lastAnnounced.current = key;

    const spokenNumber = snapshot.ticket.split('').join(' ');
    const room = snapshot.room ? `Dirija-se ao consultório ${snapshot.room}. ` : '';
    const text = `Atenção! Senha ${spokenNumber}. ${snapshot.patient}. ${room}`;
    if (soundOn) playAlert(volume);
    const timer = setTimeout(() => {
      for (let i = 0; i < Math.min(snapshot.repeatCount, 5); i++) speak(text);
    }, Math.min(snapshot.alertDelayMs, 10000));
    return () => clearTimeout(timer);
  }, [playAlert, soundOn, speak, volume]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    const source = new EventSource(`/api/chamador/panel/${encodeURIComponent(token)}`);
    source.addEventListener('snapshot', (event) => {
      try {
        const snap = JSON.parse((event as MessageEvent).data) as Snapshot;
        setData(snap);
        setConnected(true);
        setSoundOn(snap.soundEnabled);
        setVolume(snap.volume);
        if (snap.voiceName && VOICE_PROFILES.some((p) => p.value === snap.voiceName)) {
          setVoiceProfile(snap.voiceName as VoiceProfile);
        }
        if (audioReady) cleanup = announce(snap);
      } catch { /* ignora */ }
    });
    source.addEventListener('error', (event) => {
      const msg = (event as MessageEvent).data;
      if (msg?.includes('expirado')) setConnected(false);
    });
    source.onerror = () => setConnected(false);
    return () => { source.close(); cleanup?.(); };
  }, [token, audioReady, announce]);

  const activateAudio = () => {
    try {
      audioCtx.current = new AudioContext();
      void audioCtx.current.resume();
      if (chime.current) void chime.current.play().then(() => chime.current?.pause()).catch(() => {});
      if ('speechSynthesis' in window) {
        window.speechSynthesis.getVoices(); // carrega a lista de vozes
        const u = new SpeechSynthesisUtterance('Áudio ativado.');
        u.lang = 'pt-BR'; u.volume = 0.01;
        window.speechSynthesis.speak(u);
      }
      setAudioReady(true);
    } catch { setAudioReady(true); }
  };

  const testVoice = () => {
    if (!audioReady) { activateAudio(); return; }
    if (soundOn) playAlert(volume);
    setTimeout(() => speak('Atenção! Senha C um. Maria Oliveira. Dirija-se ao consultório dois.'), Math.min(data?.alertDelayMs ?? 1200, 10000));
  };

  const displayName = data?.patient
    ? (data.format === 'short' ? data.patient.split(' ').slice(0, 2).join(' ') : data.patient)
    : '';

  return (
    <div className="flex min-h-screen flex-col bg-navy-950 text-white">
      <header className="flex items-center justify-between border-b border-white/10 px-8 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-mint-400 text-navy-950">
            <span className="text-xl font-bold">C</span>
          </div>
          <div>
            <p className="text-[26px] font-bold tracking-tight">{data?.clinic ?? 'ClinicOS'}</p>
            <p className="text-[15px] text-white/50">{data?.panel ?? 'Painel de chamadas'}</p>
          </div>
        </div>
        <div className="flex items-center gap-4">
          <Badge status={connected ? 'conectado' : 'desconectado'} />
          <div className="text-right">
            <p className="font-mono text-[22px] font-bold">{data?.serverTime ?? '--/--/---- --:--:--'}</p>
            <p className="text-[13px] text-white/50">A Evolução inteligente na gestão de clínicas.</p>
          </div>
        </div>
      </header>

      {!audioReady ? (
        <div className="mx-auto mt-6 w-[min(720px,90vw)] rounded-2xl border border-mint-400/30 bg-mint-400/10 p-4 text-center">
          <p className="text-[16px] text-white/80">Ative o áudio para ouvir o comunicador de chamadas.</p>
          <button
            type="button"
            onClick={activateAudio}
            className="mt-3 rounded-xl bg-mint-400 px-6 py-2.5 text-[16px] font-bold text-navy-950 hover:bg-mint-300"
          >
            Ativar áudio
          </button>
        </div>
      ) : (
        <div className="mx-auto mt-6 flex w-[min(720px,90vw)] flex-wrap items-center justify-center gap-4 text-[14px] text-white/60">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={soundOn} onChange={(e) => setSoundOn(e.target.checked)} /> Som
          </label>
          <label className="flex flex-1 items-center gap-2">
            Volume
            <input
              type="range" min={0} max={1} step={0.05} value={volume}
              onChange={(e) => setVolume(Number(e.target.value))} className="flex-1 accent-mint-400"
            />
          </label>
          <select
            value={voiceProfile}
            onChange={(e) => setVoiceProfile(e.target.value as VoiceProfile)}
            className="rounded-lg border border-white/20 bg-navy-900 px-2 py-1 text-[14px] text-white"
            aria-label="Voz do narrador"
          >
            {VOICE_PROFILES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
          <button type="button" onClick={testVoice} className="underline">Testar voz</button>
          <button type="button" onClick={() => setShowHistory((v) => !v)} className="underline">
            {showHistory ? 'Ocultar histórico' : 'Mostrar histórico'}
          </button>
        </div>
      )}

      <main className="flex flex-1 flex-col items-center justify-center px-8 py-10 text-center">
        {data?.ticket ? (
          <>
            <p className="text-[26px] uppercase tracking-[0.2em] text-mint-400">Senha atual</p>
            <p className="mt-2 font-mono text-[clamp(90px,18vw,260px)] font-black leading-none tracking-tight text-white">
              {data.ticket}
            </p>
            <p className="mt-6 text-[clamp(30px,5vw,64px)] font-bold text-white">{displayName}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-4 text-[clamp(18px,2.5vw,30px)] text-white/70">
              {data.room ? <span>Consultório <strong className="text-mint-400">{data.room}</strong></span> : null}
              {data.specialty ? <span>{data.specialty}</span> : null}
            </div>
          </>
        ) : (
          <>
            <p className="text-[clamp(28px,4vw,54px)] font-bold text-white/80">Aguardando próxima chamada</p>
            <p className="mt-3 text-[18px] text-white/40">As chamadas aparecerão automaticamente neste painel.</p>
          </>
        )}
      </main>

      {showHistory && data?.history?.length ? (
        <footer className="border-t border-white/10 bg-white/[0.03] px-8 py-5">
          <p className="mb-3 text-[14px] uppercase tracking-[0.16em] text-white/40">Últimas chamadas</p>
          <div className="flex flex-wrap justify-center gap-3">
            {data.history.slice(0, 8).map((c, i) => (
              <div key={i} className="rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-left">
                <p className="font-mono text-[20px] font-bold text-mint-400">{c.ticket}</p>
                <p className="text-[15px] text-white/80">{c.patient}</p>
                <p className="text-[13px] text-white/40">{c.room ?? '—'} · {c.at}</p>
              </div>
            ))}
          </div>
        </footer>
      ) : null}
    </div>
  );
}

function Badge({ status, children }: { status: string; children?: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[14px] font-bold ${
      status === 'conectado' ? 'bg-mint-400/15 text-mint-400' : 'bg-danger-soft/20 text-red-300'
    }`}>
      <span className="h-2 w-2 rounded-full bg-current" aria-hidden />
      {children ?? (status === 'conectado' ? 'Conectado' : 'Reconectando…')}
    </span>
  );
}
