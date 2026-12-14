'use client';

import { useEffect, useState } from 'react';
import '@livekit/components-styles';
import { LiveKitRoom, VideoConference, RoomAudioRenderer } from '@livekit/components-react';

type TokenResponse = { token: string; url: string; roomName: string; identity: string; name: string; role: string };

export default function TelemedicineRoomClient({ sessionId }: { sessionId: string }) {
  const [data, setData] = useState<TokenResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch('/api/telemedicina/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Falha ao obter acesso à sala.');
        if (mounted) setData(json);
      } catch (e) {
        if (mounted) setError(e instanceof Error ? e.message : 'Erro ao conectar.');
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [sessionId]);

  if (loading) return <div className="rounded-xl border border-line bg-white p-6 text-sm text-ink-600">Preparando sala segura...</div>;
  if (error || !data) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">
        <p className="font-semibold">Não foi possível entrar na sala de vídeo.</p>
        <p className="mt-1">{error ?? 'Configuração indisponível.'}</p>
        <p className="mt-2 text-xs">Verifique se o LiveKit está configurado (LIVEKIT_URL/KEY/SECRET) e se você tem permissão.</p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-[#0b1220]" style={{ minHeight: 560 }}>
      <LiveKitRoom
        serverUrl={data.url}
        token={data.token}
        connect={true}
        video={true}
        audio={true}
        data-lk-theme="default"
        style={{ height: '72vh' }}
      >
        <RoomAudioRenderer />
        <VideoConference />
      </LiveKitRoom>
    </div>
  );
}
