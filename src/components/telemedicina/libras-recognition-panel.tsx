'use client';

import { useRef, useState } from 'react';
import { Camera, Hand } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function LibrasRecognitionPanel({ sessionId }: { sessionId: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [active, setActive] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);

  async function start() {
    setMsg(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      setStream(s);
      if (videoRef.current) { videoRef.current.srcObject = s; await videoRef.current.play().catch(() => {}); }
      setActive(true);
    } catch {
      setMsg('Não foi possível acessar a câmera.');
    }
  }
  function stop() {
    stream?.getTracks().forEach(t => t.stop());
    setStream(null); setActive(false);
  }
  async function registerSample() {
    const res = await fetch('/api/telemedicina/libras-recognition', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ sessionId, note: 'captura_manual_solicitada' }) });
    const json = await res.json().catch(() => ({}));
    setMsg(json?.message || json?.error || 'Registro concluído.');
  }

  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <p className="text-sm font-semibold text-navy-900 flex items-center gap-2"><Camera className="h-4 w-4 text-mint" />Reconhecimento de Libras (Fase 6 - base)</p>
      <p className="mt-1 text-[11px] text-ink-500">Captura de câmera preparada para futura pipeline de visão computacional. <strong>Não há interpretação automática ativa.</strong></p>
      <div className="mt-3 overflow-hidden rounded-xl bg-[#0b1220] aspect-video">
        <video ref={videoRef} muted playsInline className="h-full w-full object-cover" />
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={start} disabled={active}><Camera className="h-4 w-4" />Ativar câmera</Button>
        <Button type="button" variant="secondary" onClick={stop} disabled={!active}>Parar</Button>
        <Button type="button" onClick={registerSample}><Hand className="h-4 w-4" />Registrar captura (sem interpretação)</Button>
      </div>
      {msg ? <p className="mt-2 text-xs text-ink-600">{msg}</p> : null}
      <p className="mt-2 text-[11px] text-amber-800">Resultado não clínico: o sistema não confirma significado de sinais. Exige modelo homologado + validação humana.</p>
    </div>
  );
}
