import { useEffect, useState } from 'react';
import { Wrench } from 'lucide-react';
import type { ToolsConfig } from '@zer0bot/core';
import { api } from './api';

/** Which tools a bot may use when Tools is on. null = all of them (including ones added later). */
export function ToolAllowlist({ value, onChange }: { value: string[] | null; onChange: (v: string[] | null) => void }) {
  const [tools, setTools] = useState<ToolsConfig['available'] | null>(null);
  useEffect(() => {
    void api.invoke('tools:config').then((c) => setTools(c.available));
  }, []);
  if (!tools?.length) return null;
  const all = value === null;
  const toggle = (name: string, on: boolean) => {
    const current = value ?? tools.map((t) => t.name);
    const next = on ? [...new Set([...current, name])] : current.filter((n) => n !== name);
    onChange(next.length === tools.length ? null : next);
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 flex items-center gap-2 text-xs font-medium text-muted">
        <Wrench size={13} className="text-accent" aria-hidden="true" /> Tools this bot can use
      </legend>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={all} onChange={(e) => onChange(e.target.checked ? null : tools.map((t) => t.name))} className="h-4 w-4 accent-[var(--z-accent)]" />
        All tools, including ones you add later
      </label>
      {!all && (
        <div className="z-fade-in grid grid-cols-1 gap-1 pl-6 sm:grid-cols-2">
          {tools.map((t) => (
            <label key={t.name} className="flex items-center gap-2 text-sm" title={t.name}>
              <input type="checkbox" checked={value.includes(t.name)} onChange={(e) => toggle(t.name, e.target.checked)} className="h-3.5 w-3.5 accent-[var(--z-accent)]" />
              <span className="truncate">{t.title}</span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
