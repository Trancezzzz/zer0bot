import { useEffect, useState } from 'react';
import { Loader2, LocateFixed, MapPin, X } from 'lucide-react';
import type { UserLocation } from '@zer0bot/core';
import { api } from './api';
import { cleanError } from './ChatPane';
import { inputClass } from './Dialog';

/** Settings → General: where you are, so "the weather" and "what time is it" mean yours. */
export function LocationSettings() {
  const [place, setPlace] = useState<UserLocation | null | undefined>(undefined);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => void api.invoke('location:get').then(setPlace), []);

  const run = async (fn: () => Promise<UserLocation | null | void>) => {
    setBusy(true);
    setError(null);
    try {
      const p = await fn();
      setPlace(p ?? null);
      setQuery('');
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(false);
    }
  };

  if (place === undefined) return null;
  return (
    <section aria-labelledby="loc-title" className="flex flex-col gap-2">
      <h3 id="loc-title" className="text-sm font-semibold">Your location</h3>
      {place ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <MapPin size={15} className="text-accent" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            {place.name} <span className="text-muted">({place.timezone})</span>
          </span>
          {place.auto && (
            <span className="shrink-0 rounded-full bg-accent/15 px-2 py-0.5 text-[0.6875rem] text-accent" title="Detected from your internet connection and kept up to date. Type a city to set it yourself.">
              Automatic
            </span>
          )}
          <select
            aria-label="Units"
            value={place.units ?? 'metric'}
            onChange={(e) => {
              const units = e.target.value as 'metric' | 'imperial';
              void api.invoke('location:setUnits', { units }).then(() => setPlace({ ...place, units }));
            }}
            className={`${inputClass} w-auto`}
          >
            <option value="metric">°C, km/h</option>
            <option value="imperial">°F, mph</option>
          </select>
          <button type="button" onClick={() => void run(() => api.invoke('location:clear'))} aria-label="Forget my location" title="Forget my location" className="flex min-h-[24px] min-w-[24px] items-center justify-center rounded-full text-muted hover:text-fg">
            <X size={14} />
          </button>
        </div>
      ) : null}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (query.trim()) void run(() => api.invoke('location:find', { query }));
        }}
      >
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={place ? 'Change city…' : 'Your city, e.g. Manchester, UK'} aria-label="City" className={inputClass} />
        <button type="submit" disabled={busy || !query.trim()} className="shrink-0 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm hover:border-accent disabled:opacity-50">
          Set
        </button>
        <button
          type="button"
          disabled={busy || !!place?.auto}
          onClick={() => void run(() => api.invoke('location:detect'))}
          title={place?.auto ? 'Detected automatically' : 'Detect it automatically from your internet connection and keep it up to date'}
          className="flex shrink-0 items-center gap-1.5 rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm hover:border-accent disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <LocateFixed size={14} aria-hidden="true" />} Auto-detect
        </button>
      </form>
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </section>
  );
}
