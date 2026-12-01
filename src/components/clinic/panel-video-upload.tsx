'use client';

import { useState } from 'react';

/** Upload de vídeo institucional por painel, com feedback visual. */
export function PanelVideoUpload({ panelId }: { panelId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [status, setStatus] = useState('');
  const [sending, setSending] = useState(false);

  async function submit() {
    if (!file) { setStatus('Selecione um arquivo de vídeo.'); return; }
    if (!file.type.startsWith('video/')) { setStatus('O arquivo deve ser um vídeo.'); return; }
    setSending(true);
    setStatus('Enviando…');
    try {
      const fd = new FormData();
      fd.set('file', file);
      const res = await fetch(`/api/chamador/video/${panelId}`, { method: 'POST', body: fd });
      const data = await res.json();
      setStatus(res.ok ? `Vídeo enviado: ${data.name}` : (data.error ?? 'Falha no envio.'));
    } catch {
      setStatus('Falha de conexão.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-end gap-2">
      <div className="min-w-[220px] flex-1">
        <label className="text-[13px] font-bold text-ink-600">Arquivo de vídeo (máx. 25 MB)</label>
        <input
          type="file"
          accept="video/*"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          className="mt-1 block w-full text-[13px]"
        />
      </div>
      <button
        type="button"
        onClick={submit}
        disabled={sending}
        className="h-10 rounded-xl bg-navy-900 px-4 text-[13px] font-bold text-white disabled:opacity-50"
      >
        {sending ? 'Enviando…' : 'Enviar vídeo'}
      </button>
      {status ? <p className="w-full text-[13px] text-ink-500">{status}</p> : null}
    </div>
  );
}
