import { useEffect, useState } from 'react';
import { Ring } from './Ring';

const SUGGESTIONS = [
  'Explain a concept like I’m new to it',
  'Review this code for bugs',
  'Draft a short, friendly email',
  'Plan a weekend side project',
];

export function App() {
  const [draft, setDraft] = useState('');
  const [version, setVersion] = useState('');
  const isMac = navigator.userAgent.includes('Mac');

  useEffect(() => {
    void window.zer0bot.invoke('app:info').then((i) => setVersion(i.version));
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className={`drag flex h-10 shrink-0 items-center ${isMac ? 'pl-20' : 'pl-4'}`}>
        <span className="text-sm font-semibold tracking-tight">
          zer<span className="text-accent">0</span>bot
        </span>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center gap-8 px-6">
        <Ring size={72} />
        <h1 className="text-2xl font-medium">What are we building today?</h1>
        <ul className="grid w-full max-w-xl grid-cols-1 gap-3 sm:grid-cols-2" aria-label="Suggestions">
          {SUGGESTIONS.map((s) => (
            <li key={s}>
              <button
                type="button"
                onClick={() => setDraft(s)}
                className="w-full rounded-xl border border-border bg-surface px-4 py-3 text-left text-sm text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      </main>

      <footer className="mx-auto w-full max-w-2xl px-6 pb-6">
        <label htmlFor="composer" className="sr-only">Message</label>
        <textarea
          id="composer"
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Model chat arrives in Phase 3…"
          className="w-full resize-none rounded-2xl border border-border bg-surface px-4 py-3 text-sm outline-none placeholder:text-muted focus:border-accent"
        />
        <p className="mt-2 text-center text-xs text-muted">zer0bot {version}</p>
      </footer>
    </div>
  );
}
