import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, Mic, Square, Volume2, VolumeX } from 'lucide-react';
import { api } from './api';
import { cleanError } from './ChatPane';
import { t } from './i18n';

const MAX_MS = 5 * 60_000;

async function transcribe(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return (await api.invoke('voice:transcribe', { data: btoa(bin), mimeType: blob.type })).text.trim();
}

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
        const text = await transcribe(new Blob(chunks, { type: r.mimeType || 'audio/webm' }));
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

export type TalkPhase = 'off' | 'listening' | 'hearing' | 'thinking' | 'speaking';

/**
 * Hands-free conversation: listen until you stop talking, send it, read the reply aloud, listen
 * again. Speech is detected from mic loudness, so no audio leaves the computer until a turn ends.
 */
export function useTalkMode(opts: { busy: boolean; lastReply: string; send: (text: string) => void; onError: (msg: string) => void }) {
  const [phase, setPhase] = useState<TalkPhase>('off');
  const o = useRef(opts);
  useLayoutEffect(() => {
    o.current = opts;
  });
  const speaking = useRef<SpeechSynthesisUtterance | null>(null);
  const stopRef = useRef<() => void>(() => {});
  const sentAt = useRef<string | null>(null);

  const listen = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      setPhase('off');
      return o.current.onError('Microphone access was denied. Allow it in your system privacy settings.');
    }
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    analyser.fftSize = 1024;
    audio.createMediaStreamSource(stream).connect(analyser);
    const rec = new MediaRecorder(stream);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const buf = new Float32Array(analyser.fftSize);
    let heard = 0;
    let quietSince = 0;
    let cancelled = false;
    let started = 0; // set on the first tick (Date.now() here trips the React purity lint)
    const cleanup = () => {
      clearInterval(timer);
      stream.getTracks().forEach((t) => t.stop());
      void audio.close();
    };
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(buf);
      const rms = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length);
      const now = Date.now();
      started ||= now;
      if (rms > 0.02) {
        if (!heard) setPhase('hearing');
        heard ||= now;
        quietSince = 0;
      } else if (heard) quietSince ||= now;
      // End of turn: 1.2 s of quiet after at least 0.4 s of speech, or 60 s of talking.
      if ((heard && quietSince && now - quietSince > 1200 && quietSince - heard > 400) || (heard && now - heard > 60_000)) rec.stop();
      else if (!heard && now - started > 120_000) rec.stop(); // nobody spoke: stop listening
    }, 50);
    rec.onstop = async () => {
      cleanup();
      if (cancelled) return;
      if (!heard) return setPhase('off');
      setPhase('thinking');
      try {
        const text = await transcribe(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
        if (!text) return void listen();
        sentAt.current = o.current.lastReply;
        o.current.send(text);
      } catch (err) {
        setPhase('off');
        o.current.onError(cleanError(err));
      }
    };
    stopRef.current = () => {
      cancelled = true;
      if (rec.state !== 'inactive') rec.stop();
      else cleanup();
    };
    rec.start(250);
    setPhase('listening');
  };

  // The reply finished: read it aloud, then listen again.
  useEffect(() => {
    if (phase !== 'thinking' || opts.busy || sentAt.current === null || opts.lastReply === sentAt.current) return;
    sentAt.current = null;
    const u = new SpeechSynthesisUtterance(speakable(opts.lastReply) || 'Done.');
    u.lang = navigator.language;
    // Stopping detaches these first, so only a reply that finished on its own listens again.
    u.onend = u.onerror = () => {
      speaking.current = null;
      setPhase('listening');
      void listen();
    };
    speaking.current = u;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    setPhase('speaking');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- listen reads the latest options via a ref
  }, [phase, opts.busy, opts.lastReply]);

  const hush = () => {
    if (speaking.current) speaking.current.onend = speaking.current.onerror = null;
    speaking.current = null;
    speechSynthesis.cancel();
  };
  useEffect(
    () => () => {
      stopRef.current();
      if (speaking.current) hush(); // don't cut off other read-aloud
    },
    [],
  );

  const toggle = () => {
    if (phase === 'off') return void listen();
    stopRef.current();
    hush();
    sentAt.current = null;
    setPhase('off');
  };
  return { phase, toggle };
}

