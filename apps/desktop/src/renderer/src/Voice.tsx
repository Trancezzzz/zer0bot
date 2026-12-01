import { useEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, Volume2, VolumeX } from 'lucide-react';
import { api } from './api';
import { cleanError } from './ChatPane';
import { t } from './i18n';

const MAX_MS = 5 * 60_000;

/** Click to record, click again to transcribe. Audio only; nothing is kept after transcription. */
export function MicButton({ onText, onError }: { onText: (text: string) => void; onError: (msg: string) => void }) {
  const [state, setState] = useState<'idle' | 'recording' | 'working'>('idle');
  const [secs, setSecs] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    if (state !== 'recording') return;
    const started = Date.now();
    const t = setInterval(() => {
      setSecs(Math.floor((Date.now() - started) / 1000));
      if (Date.now() - started > MAX_MS) rec.current?.stop();
    }, 250);
    return () => clearInterval(t);
  }, [state]);
  useEffect(() => () => rec.current?.stream.getTracks().forEach((t) => t.stop()), []);

  async function start() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return onError('Microphone access was denied. Allow it in your system privacy settings.');
    }
    const r = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setState('working');
      try {
        const blob = new Blob(chunks, { type: r.mimeType || 'audio/webm' });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const { text } = await api.invoke('voice:transcribe', { data: btoa(bin), mimeType: blob.type });
        if (text) onText(text);
      } catch (err) {
        onError(cleanError(err));
      } finally {
        setState('idle');
      }
    };
    rec.current = r;
    r.start();
    setSecs(0);
    setState('recording');
  }

  const label = t(state === 'recording' ? 'voice.stop' : state === 'working' ? 'voice.working' : 'voice.input');
  return (
    <button
      type="button"
      onClick={() => (state === 'recording' ? rec.current?.stop() : state === 'idle' && void start())}
      disabled={state === 'working'}
      aria-label={label}
      aria-pressed={state === 'recording'}
      title={label}
      className={`flex h-8 items-center justify-center gap-1.5 rounded-full px-2 text-xs transition-colors duration-150 ${
        state === 'recording' ? 'bg-red-500/15 text-red-400' : 'text-muted hover:bg-border hover:text-fg'
      }`}
    >
      {state === 'working' ? <Loader2 size={15} className="animate-spin" /> : state === 'recording' ? <Square size={11} fill="currentColor" /> : <Mic size={15} />}
      {state === 'recording' && <span className="tabular-nums" aria-live="off">{`${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`}</span>}
    </button>
  );
}

/** Markdown → something pleasant to hear: no code blocks, links read as their text. */
export const speakable = (md: string) =>
  md
    .replace(/```[\s\S]*?```/g, ' (code omitted) ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_#>|~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Reads a reply aloud with the OS voices (works offline). */
export function ReadAloudButton({ text, className }: { text: string; className: string }) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => () => void (speaking && speechSynthesis.cancel()), [speaking]);
  const toggle = () => {
    if (speaking) {
      speechSynthesis.cancel();
      return setSpeaking(false);
    }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speakable(text));
    u.lang = navigator.language;
    u.onend = u.onerror = () => setSpeaking(false);
    speechSynthesis.speak(u);
    setSpeaking(true);
  };
  return (
    <button type="button" onClick={toggle} aria-label={t(speaking ? 'voice.stopReading' : 'voice.readAloud')} title={t(speaking ? 'voice.stopReading' : 'voice.readAloud')} aria-pressed={speaking} className={className}>
      {speaking ? <VolumeX size={13} /> : <Volume2 size={13} />}
    </button>
  );
}

/** Settings → General: where local image generation lives, and what voice input uses. */
export function MediaSettings() {
  const [url, setUrl] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void api.invoke('settings:get', { key: 'a1111Url' }).then((v) => setUrl(typeof v === 'string' ? v : 'http://127.0.0.1:7860'));
  }, []);
  if (url === null) return null;
  const valid = /^https?:\/\/[^\s]+$/.test(url);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Voice and images</h3>
      <p className="text-xs text-muted">
        Voice input transcribes with your OpenAI or Groq key. Read-aloud uses your computer’s voices. <code>/image</code> uses OpenAI when connected, otherwise a local Automatic1111 server started with <code>--api</code> (always for local-only chats).
      </p>
      <label htmlFor="a1111-url" className="text-xs text-muted">Automatic1111 address</label>
      <input
        id="a1111-url"
        value={url}
        onChange={(e) => {
          setUrl(e.target.value);
          setSaved(false);
        }}
        onBlur={() => valid && void api.invoke('settings:set', { key: 'a1111Url', value: url }).then(() => setSaved(true))}
        aria-invalid={!valid}
        className="w-full max-w-sm rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm outline-none focus:border-accent"
      />
      {saved && <p role="status" className="text-xs text-muted">Saved.</p>}
    </section>
  );
}
