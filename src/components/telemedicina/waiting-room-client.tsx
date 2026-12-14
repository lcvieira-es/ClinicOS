'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Camera, Mic, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function WaitingRoomClient({ sessionId }: { sessionId: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraOk, setCameraOk] = useState<boolean | null>(null);
  const [micOk, setMicOk] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [identity, setIdentity] = useState(false);
  const [consent, setConsent] = useState(false);

  async function testDevices() {
    setError(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setStream(s);
      setCameraOk(s.getVideoTracks().length > 0);
      setMicOk(s.getAudioTracks().length > 0);
      if (videoRef.current) {
        videoRef.current.srcObject = s;
        await videoRef.current.play().catch(() => {});
      }
    } catch (e) {
      setCameraOk(false);
      setMicOk(false);
      setError('Não foi possível acessar câmera/microfone. Verifique as permissões do navegador.');
    }
  }

  function stop() {
    stream?.getTracks().forEach((t) => t.stop());
    setStream(null);
  }

  useEffect(() => {
    return () => { stream?.getTracks().forEach((t) => t.stop()); };
  }, [stream]);

  const ready = cameraOk === true && micOk === true && identity && consent;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-2xl border border-line bg-white p-4">
        <p className="text-sm font-semibold text-navy-900">Teste de câmera e microfone</p>
        <p className="mt-1 text-xs text-ink-500">Teste local no seu navegador. Nenhum dado é enviado sem você entrar na sala.</p>
        <div className="mt-4 overflow-hidden rounded-xl bg-[#0b1220] aspect-video flex items-center justify-center">
          <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
          {!stream ? <span className="absolute text-xs text-white/70">Pré-visualização da câmera</span> : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button type="button" onClick={testDevices}><Camera className="h-4 w-4" />Testar câmera/microfone</Button>
          <Button type="button" variant="secondary" onClick={stop}>Parar teste</Button>
        </div>
        <div className="mt-4 space-y-2 text-xs">
          <p className={cameraOk === true ? 'text-emerald-700' : cameraOk === false ? 'text-red-700' : 'text-ink-500'}>Câmera: {cameraOk === null ? 'não testada' : cameraOk ? 'ok' : 'falha'}</p>
          <p className={micOk === true ? 'text-emerald-700' : micOk === false ? 'text-red-700' : 'text-ink-500'}>Microfone: {micOk === null ? 'não testado' : micOk ? 'ok' : 'falha'}</p>
          {error ? <p className="text-red-700">{error}</p> : null}
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-white p-4">
        <p className="text-sm font-semibold text-navy-900">Antes de entrar</p>
        <div className="mt-4 space-y-3 text-sm text-ink-700">
          <label className="flex items-start gap-2"><input type="checkbox" checked={identity} onChange={(e) => setIdentity(e.target.checked)} className="mt-1" /><span>Confirmo minha identidade e que estou no ambiente adequado para o atendimento.</span></label>
          <label className="flex items-start gap-2"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1" /><span>Concordo com o atendimento por telemedicina e com as orientações da clínica.</span></label>
        </div>
        <div className="mt-5 rounded-xl border border-line bg-surface-50 p-3 text-xs text-ink-600">
          <p className="font-medium text-ink-800">Dicas</p>
          <ul className="mt-1 list-disc pl-4 space-y-1">
            <li>Use fone de ouvido para reduzir eco.</li>
            <li>Prefira conexão Wi-Fi estável.</li>
            <li>Feche outros apps que usem câmera/microfone.</li>
          </ul>
        </div>
        <div className="mt-5 flex items-center gap-3">
          <Link href={ready ? `/app/telemedicina/sessoes/${sessionId}/sala` : '#'} aria-disabled={!ready} className={`inline-flex h-10 items-center rounded-xl px-4 text-sm font-semibold ${ready ? 'bg-navy-900 text-white hover:bg-navy-800' : 'bg-surface-200 text-ink-400 pointer-events-none'}`}>
            Entrar na sala de atendimento
          </Link>
          {!ready ? <span className="text-xs text-ink-400">Conclua os testes e confirmações.</span> : <span className="text-xs text-emerald-700 flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" />Pronto para entrar</span>}
        </div>
      </div>
    </div>
  );
}
