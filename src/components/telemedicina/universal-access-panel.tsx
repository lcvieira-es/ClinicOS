'use client';

import { useEffect, useState } from 'react';
import { Languages, Mic, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';

type Caption = { id: string; speaker_label: string | null; original_text: string; translated_text: string | null; source_language: string | null; target_language: string | null; created_at: string };

export default function UniversalAccessPanel({ sessionId }: { sessionId: string }) {
  const [items, setItems] = useState<Caption[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);

  async function load() {
    const res = await fetch(`/api/telemedicina/captions?sessionId=${encodeURIComponent(sessionId)}`);
    const json = await res.json().catch(() => ({}));
    if (res.ok) setItems(json.items ?? []);
  }

  useEffect(() => { load().catch(() => {}); }, [sessionId]);

  async function save(originalText: string) {
    setError(null);
    const res = await fetch('/api/telemedicina/captions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, originalText, sourceLanguage: 'pt-BR' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) { setError(json?.error || 'Falha ao salvar.'); return; }
    setText('');
    await load();
  }

  function startSpeech() {
    const w = window as any;
    const SR = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!SR) { setError('Reconhecimento de voz do navegador não disponível neste dispositivo.'); return; }
    const rec = new SR();
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e: any) => {
      const t = e?.results?.[0]?.[0]?.transcript;
      if (t) save(String(t));
    };
    rec.onerror = () => { setListening(false); setError('Não foi possível capturar a fala.'); };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-navy-900 flex items-center gap-2"><Languages className="h-4 w-4 text-mint" />Universal Access (base)</p>
          <p className="mt-1 text-[11px] text-ink-500">Legendas/transcrição assistiva. Não substitui intérprete humano nem decisão clínica. Tradução automática real depende de provedor configurado (fase seguinte).</p>
        </div>
      </div>

      <div className="mt-3 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Digite uma mensagem/legenda..." className="flex-1 rounded-xl border border-line px-3 py-2 text-sm" />
        <Button type="button" variant="secondary" onClick={() => text.trim() && save(text.trim())}><Send className="h-4 w-4" /></Button>
        <Button type="button" variant={listening ? 'danger' : 'secondary'} onClick={startSpeech}><Mic className="h-4 w-4" />{listening ? 'Ouvindo...' : 'Falar'}</Button>
      </div>
      {error ? <p className="mt-2 text-xs text-red-700">{error}</p> : null}

      <div className="mt-4 max-h-64 overflow-auto space-y-2">
        {items.length === 0 ? <p className="text-xs text-ink-400">Nenhuma legenda registrada.</p> : items.map((c) => (
          <div key={c.id} className="rounded-xl bg-surface-50 px-3 py-2">
            <p className="text-[11px] text-ink-400">{c.speaker_label ?? 'Participante'} {c.source_language ? `(${c.source_language})` : ''}</p>
            <p className="text-sm text-ink-800">{c.original_text}</p>
            {c.translated_text ? <p className="mt-1 text-sm text-navy-900"><span className="text-[11px] text-ink-400">Tradução:</span> {c.translated_text}</p> : null}
          </div>
        ))}
      </div>
    </div>
  );
}
