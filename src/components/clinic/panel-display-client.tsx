'use client';

import { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDirectionIcon } from '@/components/clinic/arrow-direction-picker';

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
  callKey: string;
  language?: string;
  instructions?: string;
  spokenNumber?: string;
  arrowDirection?: string | null;
  videoSource: string;
  videoUrl: string | null;
  videoFileName: string | null;
  bgImageName?: string | null;
  bgImageHasContent?: boolean;
  theme?: Record<string, string>;
  panelId: string;
  spotlightSeconds: number;
  serverTime: string;
}


function toEmbedUrl(raw: string): string {
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www./, '').replace(/^m./, '');
    if (host === 'youtu.be') {
      const id = u.pathname.split('/').filter(Boolean)[0];
      if (id) return `https://www.youtube.com/embed/${id}`;
    }
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (u.pathname.startsWith('/embed/')) return raw;
      const shorts = u.pathname.match(/^\/shorts\/([^/?#]+)/);
      if (shorts?.[1]) return `https://www.youtube.com/embed/${shorts[1]}`;
      const v = u.searchParams.get('v');
      if (v) return `https://www.youtube.com/embed/${v}`;
    }
  } catch {
    // mantém URL original
  }
  return raw;
}
export function PainelDisplay({ token }: { token: string }) {
  const [data, setData] = useState<Snapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [volume, setVolume] = useState(0.8);
  const [spotlight, setSpotlight] = useState(false);
  const [spotlightCall, setSpotlightCall] = useState<{ key: string; seconds: number } | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastAnnounced = useRef<string>('');
  const audioCtx = useRef<AudioContext | null>(null);
  const queue = useRef<string[]>([]);
  const speaking = useRef(false);

  const alertBeep = useCallback(() => {
    try {
      const ctx = audioCtx.current ?? new AudioContext();
      audioCtx.current = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      osc.frequency.setValueAtTime(1175, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(volume, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
    } catch { /* áudio indisponível */ }
  }, [volume]);

  const pickVoice = useCallback((lang: string, voiceName: string | null) => {
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return undefined;
    if (voiceName) {
      const exact = voices.find((v) => v.name === voiceName);
      if (exact) return exact;
    }
    const norm = (v: string) => v.toLowerCase().replace('_', '-');
    const target = norm(lang);
    const prefix = target.split('-')[0];
    const sameLang = voices.filter((v) => norm(v.lang) === target);
    const samePrefix = voices.filter((v) => norm(v.lang).startsWith(prefix));
    const pool = sameLang.length ? sameLang : samePrefix.length ? samePrefix : voices;
    const isNatural = (n: string) => /natural|neural|online|google|premium|enhanced/i.test(n);
    const isFemale = (n: string) => /female|femin|francisca|thalita|maria|luciana|vit[oó]ria|helo[ií]sa|camila|let[ií]cia|fernanda|ana|helena|juliana|yara|luana|gabriela/i.test(n);
    const isMale = (n: string) => /(?<!fe)\bmale\b|mascul|daniel|ant[oô]nio|ricardo|jo[aã]o|pedro|miguel/i.test(n);
    const score = (v: SpeechSynthesisVoice) => {
      let points = 0;
      const name = v.name;
      if (sameLang.includes(v)) points += 10;
      if (isNatural(name)) points += 6;
      if (isFemale(name)) points += 5;
      if (isMale(name)) points -= 4;
      if (norm(v.lang) === target) points += 2;
      return points;
    };
    return [...pool].sort((a, b) => score(b) - score(a))[0];
  }, []);

  const speak = useCallback((text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const run = () => {
      if (speaking.current) return;
      const next = queue.current.shift();
      if (!next) return;
      speaking.current = true;
      const utterance = new SpeechSynthesisUtterance(next);
      const lang = data?.language || 'pt-BR';
      utterance.lang = lang;
      utterance.rate = data?.rate ?? 1;
      utterance.volume = volume;
      const chosen = pickVoice(lang, data?.voiceName ?? null);
      if (chosen) utterance.voice = chosen;
      utterance.onend = () => { speaking.current = false; run(); };
      utterance.onerror = () => { speaking.current = false; run(); };
      window.speechSynthesis.speak(utterance);
    };
    queue.current.push(text);
    run();
  }, [data?.rate, data?.voiceName, data?.language, volume, pickVoice]);

  const announce = useCallback((snapshot: Snapshot) => {
    if (!snapshot.ticket || !snapshot.patient) return;
    const key = `${snapshot.ticket}|${snapshot.patient}|${snapshot.callKey ?? ''}`;
    if (key === lastAnnounced.current) return;
    lastAnnounced.current = key;

    const spokenNumber = snapshot.spokenNumber || snapshot.ticket.split('').join(' ');
    const instructions = snapshot.instructions
      || (snapshot.room ? `Dirija-se ao consultório ${snapshot.room}.` : '');
    const text = `Atenção! Senha ${spokenNumber}. ${snapshot.patient}. ${instructions}`;

    // Dispara o destaque visual; o timer vive em um useEffect separado para não
    // ser cancelado pelo ciclo do EventSource (que re-executa a cada snapshot).
    setSpotlightCall({
      key,
      seconds: Math.min(Math.max(snapshot.spotlightSeconds ?? 21, 3), 120),
    });

    if (audioReady && soundOn) alertBeep();
    const audioTimer = setTimeout(() => {
      if (!audioReady || !soundOn) return;
      for (let i = 0; i < Math.min(snapshot.repeatCount, 5); i++) speak(text);
    }, Math.min(snapshot.alertDelayMs, 10000));
    return () => clearTimeout(audioTimer);
  }, [alertBeep, audioReady, soundOn, speak]);

  // Controle isolado do destaque: só muda quando uma NOVA chamada chega.
  useEffect(() => {
    if (!spotlightCall) return;
    const video = videoRef.current;
    if (video) { video.pause(); video.muted = true; }
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        '{"event":"command","func":"pauseVideo","args":""}', '*',
      );
      iframeRef.current.contentWindow.postMessage(
        '{"event":"command","func":"mute","args":""}', '*',
      );
    }
    setSpotlight(true);
    const timer = setTimeout(() => {
      setSpotlight(false);
      const v = videoRef.current;
      if (v) { v.muted = false; void v.play().catch(() => {}); }
      if (iframeRef.current?.contentWindow) {
        iframeRef.current.contentWindow.postMessage(
          '{"event":"command","func":"unMute","args":""}', '*',
        );
        iframeRef.current.contentWindow.postMessage(
          '{"event":"command","func":"playVideo","args":""}', '*',
        );
      }
    }, spotlightCall.seconds * 1000);
    return () => clearTimeout(timer);
  }, [spotlightCall]);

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
        cleanup = announce(snap);
      } catch { /* ignora */ }
    });
    source.addEventListener('error', (event) => {
      const msg = (event as MessageEvent).data;
      if (msg?.includes('expirado')) setConnected(false);
    });
    source.onerror = () => setConnected(false);
    return () => { source.close(); cleanup?.(); };
  }, [token, announce]);

  const activateAudio = () => {
    try {
      audioCtx.current = new AudioContext();
      void audioCtx.current.resume();
      if ('speechSynthesis' in window) {
        const u = new SpeechSynthesisUtterance('Áudio ativado.');
        u.lang = 'pt-BR'; u.volume = 0.01;
        window.speechSynthesis.speak(u);
      }
      setAudioReady(true);
    } catch { setAudioReady(true); }
  };

  const displayName = data?.patient
    ? (data.format === 'short' ? data.patient.split(' ').slice(0, 2).join(' ') : data.patient)
    : '';

  const theme = data?.theme ?? {};
  const fontFamily = theme.fontFamily || undefined;
  const bgImage = data?.bgImageHasContent && data.panelId ? `/api/chamador/bg/${data.panelId}?token=${encodeURIComponent(token)}` : null;
  const rootStyle = {
    ...(fontFamily ? { fontFamily } : {}),
    ...(theme.bgColor ? { backgroundColor: theme.bgColor } : {}),
    ...(bgImage ? { backgroundImage: `url(${bgImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {}),
  } as React.CSSProperties;
  const headerStyle = theme.headerTextColor ? { color: theme.headerTextColor } : undefined;
  const clockStyle = theme.clockColor ? { color: theme.clockColor } : undefined;
  const titleStyle = theme.panelTitleColor ? { color: theme.panelTitleColor } : undefined;
  const lineStyle = theme.panelLineColor ? { backgroundColor: theme.panelLineColor } : undefined;
  const cardStyle = (theme.cardBgColor || theme.cardTextColor) ? { backgroundColor: theme.cardBgColor || undefined, color: theme.cardTextColor || undefined } : undefined;
  const historyCardStyle = (theme.historyCardBgColor || theme.historyCardTextColor) ? { backgroundColor: theme.historyCardBgColor || undefined, color: theme.historyCardTextColor || undefined } : undefined;

  return (
    <div className="flex min-h-screen flex-col bg-navy-950 text-white" style={rootStyle}>
      <header className="grid grid-cols-3 items-center gap-4 py-5 pl-8 pr-[25px]">
        <div className="flex items-center gap-3 justify-self-start">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-mint-400 text-navy-950">
            <span className="text-xl font-bold">C</span>
          </div>
          <p className="text-[26px] font-bold tracking-tight" style={headerStyle}>ClinicOS</p>
        </div>
        <div className="flex items-center gap-3 justify-self-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/10 text-mint-400">
            <span className="text-xl font-bold">C</span>
          </div>
          <div>
            <p className="text-[26px] font-bold tracking-tight" style={headerStyle}>{data?.clinic ?? 'ClinicOS'}</p>
            <p className="text-[15px] text-white/50" style={headerStyle ? { ...headerStyle, opacity: 0.7 } : undefined}>{data?.panel ?? 'Painel de chamadas'}</p>
          </div>
        </div>
        <div className="flex items-center gap-4 justify-self-end">
          <Badge status={connected ? 'conectado' : 'desconectado'} />
          <div className="text-right">
            <p className="font-mono text-[26px] font-bold" style={clockStyle}>{data?.serverTime ? data.serverTime.replace(/(\d{2}:\d{2}):\d{2}(?:\s*)?$/, '$1').trim() : '--/--/---- --:--'}</p>
            <p className="text-[16px] text-white/50">A Evolução inteligente na gestão de clínicas.</p>
          </div>
        </div>
      </header>

      {!audioReady ? (
        <div className="mx-auto mt-6 w-[min(720px,90vw)] rounded-2xl border border-mint-400/30 bg-mint-400/10 p-4 text-center">
          <p className="text-[16px] text-white/80">Ative o áudio para ouvir os anúncios das chamadas.</p>
          <button
            type="button"
            onClick={activateAudio}
            className="mt-3 rounded-xl bg-mint-400 px-6 py-2.5 text-[16px] font-bold text-navy-950 hover:bg-mint-300"
          >
            Ativar áudio
          </button>
        </div>
      ) : null}

      <main className="flex flex-1 flex-col lg:flex-row lg:min-h-0">
        <section className="relative flex min-h-[38vh] w-full flex-col items-center justify-center overflow-hidden border-b border-white/10 p-4 lg:mt-4 lg:ml-[5px] lg:h-[80.5vh] lg:min-h-0 lg:w-[calc(63%-20px)] lg:self-start lg:border-b-0 lg:p-6">
          {data?.videoSource === 'link' && data.videoUrl ? (() => {
            const embed = toEmbedUrl(data.videoUrl);
            const src = embed.includes('?') ? `${embed}&enablejsapi=1` : `${embed}?enablejsapi=1`;
            return (
              <iframe
                src={src}
                title="Vídeo institucional"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                ref={iframeRef}
                referrerPolicy="strict-origin-when-cross-origin"
                className="h-full min-h-[240px] w-full rounded-[25px] border-0 lg:h-full lg:min-h-0"
              />
            );
          })() : data?.videoSource === 'arquivo' && data.videoFileName && data.panelId ? (
            <VideoFile ref={videoRef} panelId={data.panelId} token={token} fileName={data.videoFileName} />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center rounded-[25px] border border-dashed border-white/10 bg-white/[0.02] text-center">
              <p className="text-[clamp(18px,2vw,30px)] font-semibold text-white/60">Vídeo institucional</p>
              <p className="mt-2 text-[14px] text-white/35">Configure o vídeo na tela de painéis do Chamador.</p>
            </div>
          )}
        </section>

        <aside className="flex w-full flex-col gap-3 p-4 lg:w-[37%] lg:pb-6 lg:pl-0 lg:pr-[15px] lg:pt-[35px]">
          <div className="flex items-center gap-[25px]">
            <p className="shrink-0 text-[clamp(18px,1.6vw,28px)] font-bold uppercase tracking-[0.12em] text-white/90" style={titleStyle}>Chamadas</p>
            <span className="h-[3px] flex-1 bg-mint-400/50" style={lineStyle} aria-hidden />
          </div>

          {data?.ticket ? (
            <div className="shrink-0 rounded-[21px] bg-mint-400 p-4 text-navy-900 shadow-[0_8px_30px_-10px_rgba(15,252,190,0.8)]" style={cardStyle}>
              <p className="text-[clamp(24px,1.1vw,20px)] font-bold uppercase tracking-widest">Senha atual</p>
              <p className="mt-1 font-mono text-[clamp(40px,5vw,90px)] font-black leading-none tracking-tight">{data.ticket}</p>
              <p className="mt-2 truncate text-[clamp(42px,1.8vw,32px)] font-bold">{displayName}</p>
              {data.room ? <p className="mt-1 text-[clamp(32px,1.1vw,20px)]">{data.room}</p> : null}
            </div>
          ) : (
            <div className="shrink-0 rounded-[21px] border border-white/10 bg-white/[0.04] p-4 text-center text-white/50" style={cardStyle}>
              Aguardando próxima chamada
            </div>
          )}

          {data?.history && data.history.length > 0 ? (
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
              <div className="-mr-[15px] flex items-center gap-[25px]">
              <p className="shrink-0 text-[clamp(18px,1vw,18px)] uppercase tracking-widest text-white/90" style={titleStyle}>Últimas chamadas</p>
              <span className="h-[3px] flex-1 bg-mint-400/50" style={lineStyle} aria-hidden />
            </div>
              <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
                {data.history.slice(0, 4).map((c, i) => (
                  <div key={i} className="flex min-h-[9px] flex-col justify-center rounded-[17px] bg-navy-900 px-4 py-1 text-white ring-1 ring-white/10" style={historyCardStyle}>
                    <p className="truncate font-mono text-[clamp(40px,1.4vw,26px)] font-bold text-white">{c.ticket}</p>
                    <p className="truncate text-[clamp(42px,1vw,18px)] text-white/80">{c.patient}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </main>

      {spotlight && data?.ticket ? (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-navy-950 px-6 text-center" role="status" aria-live="assertive">
          <p className="text-[clamp(28px,4vw,64px)] font-bold uppercase tracking-[0.18em] text-mint-400">Senha atual</p>
          <p className="mt-4 font-mono text-[clamp(120px,26vw,380px)] font-black leading-none tracking-tight text-white">{data.ticket}</p>
          <p className="mt-6 text-[clamp(40px,7vw,120px)] font-bold text-white">{displayName}</p>
          {data.ticket && data.arrowDirection ? (
            <div className="mt-4 flex items-center justify-center">
              <div className="rounded-full border border-mint-400/40 bg-mint-400/10 p-4 animate-pulse">
                <ArrowDirectionIcon
                  direction={data.arrowDirection}
                  className="h-[clamp(48px,6vw,96px)] w-[clamp(48px,6vw,96px)] text-mint-400"
                />
              </div>
            </div>
          ) : null}
          {data.instructions || data.room ? (
            <p className="mt-4 text-[clamp(22px,3vw,48px)] text-white/70">
              {data.instructions || <>Unidade <strong className="text-mint-400">{data.room}</strong></>}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

const VideoFile = forwardRef<HTMLVideoElement, { panelId: string; token: string; fileName: string }>(
  function VideoFile({ panelId, token, fileName }, ref) {
  const src = `/api/chamador/video/${panelId}?token=${encodeURIComponent(token)}`;
  return (
    <video
      ref={ref}
      key={src}
      src={src}
      title={fileName}
      controls
      autoPlay
      muted
      loop
      playsInline
      className="h-full min-h-[240px] w-full rounded-[25px] border-0 object-contain lg:h-full lg:min-h-0"
    />
  );
  },
);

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