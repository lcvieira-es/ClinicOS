'use client';
import { useEffect, useState } from 'react';
import '@livekit/components-styles';
import { LiveKitRoom, VideoConference, RoomAudioRenderer } from '@livekit/components-react';

export default function PublicTelemedicineRoomClient({ token }: { token: string }) {
  const [data, setData] = useState<{ token: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch('/api/telemedicina/public-token', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ token }) });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || 'Falha ao entrar na sala.');
        if (mounted) setData(json);
      } catch (e) { if (mounted) setError(e instanceof Error ? e.message : 'Erro'); }
    })();
    return () => { mounted = false; };
  }, [token]);

  if (error) return <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-800">{error}</div>;
  if (!data) return <div className="rounded-xl border border-line bg-white p-6 text-sm text-ink-600">Preparando sala segura...</div>;
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-[#0b1220]" style={{ minHeight: 560 }}>
      <LiveKitRoom serverUrl={data.url} token={data.token} connect={true} video={true} audio={true} data-lk-theme="default" style={{ height: '72vh' }}>
        <RoomAudioRenderer />
        <VideoConference />
      </LiveKitRoom>
    </div>
  );
}
