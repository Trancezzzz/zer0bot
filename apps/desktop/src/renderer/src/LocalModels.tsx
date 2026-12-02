import { useEffect, useState } from 'react';
import {
  Check, CircleStop, Cpu, Download, FileUp, HardDrive, Loader2, MemoryStick, Pause, Play, Power, Sparkles, Trash2, X, Zap,
} from 'lucide-react';
import type { CatalogEntry, DownloadState, Fit, Hardware, InstalledModel, IpcEvents, LocalStatus, ModelInfo } from '@zer0bot/core';
import { api, useEvent } from './api';
import { cleanError } from './ChatPane';
import { inputClass } from './Dialog';
import { Skeleton } from './Ring';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'recommended', label: 'Best for this computer' },
  { id: 'fast', label: 'Fast' },
  { id: 'coding', label: 'Coding' },
  { id: 'reasoning', label: 'Reasoning' },
  { id: 'uncensored', label: 'Uncensored' },
] as const;

type Catalog = (CatalogEntry & { fit: Fit; installed: boolean })[];

const fmtBytes = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1024 ** 2))} MB`);
const fmtEta = (s: number) => (s < 60 ? `${Math.ceil(s)}s` : s < 3600 ? `${Math.ceil(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

const FIT: Record<Fit, { label: string; className: string; title: string }> = {
  gpu: { label: 'Fast on your GPU', className: 'bg-accent/12 text-accent', title: 'Fits in your graphics memory' },
  cpu: { label: 'Runs on CPU', className: 'bg-surface text-fg', title: 'Fits in free RAM; slower than GPU' },
  tight: { label: 'Tight fit', className: 'bg-amber-400/12 text-amber-400', title: 'Needs most of your RAM; close other apps' },
  'too-big': { label: 'Too big', className: 'bg-red-500/12 text-red-400', title: 'Needs more memory than this computer has' },
};

export function useEngine() {
  const [status, setStatus] = useState<LocalStatus>({ loaded: null, loading: null, loadError: null, downloads: [] });
  const [installed, setInstalled] = useState<InstalledModel[]>([]);
  const refresh = () => void api.invoke('engine:installed').then(setInstalled);
  useEffect(() => {
    void api.invoke('engine:status').then(setStatus);
    refresh();
  }, []);
  useEvent('engine:changed', (s) => {
    setStatus(s);
    if (s.downloads.length === 0 || s.downloads.some((d) => d.status === 'done')) refresh();
  });
  useEvent('data:changed', (p) => p.scope === 'providers' && refresh());
  return { status, installed, refresh };
}

/** Full model manager (Settings → Local models). `compact` shows just the top picks (onboarding). */
export function LocalModels({ compact = false }: { compact?: boolean }) {
  const { status, installed, refresh } = useEngine();
  const [hw, setHw] = useState<Hardware | null>(null);
  const [catalog, setCatalog] = useState<Catalog>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.invoke('engine:hardware').then(setHw);
    void api.invoke('engine:catalog').then(setCatalog);
  }, []);
  useEffect(() => {
    void api.invoke('engine:catalog').then(setCatalog);
  }, [installed.length]);

  const run = (p: Promise<unknown>) =>
    void p.then(
      () => setError(null),
      (err: unknown) => setError(cleanError(err)),
    );

  const downloads = status.downloads.filter((d) => d.status !== 'done');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['id']>('all');
  const picks = compact
    ? catalog.filter((c) => c.fit !== 'too-big' && !c.tags.includes('uncensored')).sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended) || b.size - a.size).slice(0, 3)
    : catalog.filter((c) => filter === 'all' || (filter === 'recommended' ? c.fit === 'gpu' || (!!c.recommended && c.fit !== 'too-big') : c.tags.includes(filter)));

  return (
    <div className="flex flex-col gap-5">
      {hw ? (
        <HardwareCard hw={hw} />
      ) : (
        <div className="grid gap-2 sm:grid-cols-3" role="status" aria-label="Checking this computer">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[3.75rem] rounded-2xl" />
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="z-pop-in rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
          {error}
        </p>
      )}

      {downloads.length > 0 && (
        <section className="flex flex-col gap-2" aria-label="Downloads">
          {downloads.map((d) => (
            <DownloadRow key={d.id} d={d} onPause={() => run(api.invoke('engine:pause', { id: d.id }))} onResume={() => run(api.invoke('engine:resume', { id: d.id }))} onCancel={() => run(api.invoke('engine:cancel', { id: d.id }))} />
          ))}
        </section>
      )}

      {installed.length > 0 && (
        <section className="flex flex-col gap-2">
          <h4 className="text-xs font-medium uppercase tracking-wide text-muted">On this computer</h4>
          {installed.map((m) => (
            <InstalledRow key={m.id} m={m} status={status} run={run} onDeleted={refresh} />
          ))}
          {status.loadError && <p className="text-xs text-red-400">Couldn’t load: {status.loadError}</p>}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h4 className="text-xs font-medium uppercase tracking-wide text-muted">{compact ? 'Recommended for this computer' : 'Models you can download'}</h4>
        {!compact && (
          <div role="radiogroup" aria-label="Show models" className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                role="radio"
                aria-checked={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full border px-3 py-1 text-xs transition-colors duration-150 ${filter === f.id ? 'border-accent bg-accent/10 text-accent' : 'border-border text-muted hover:text-fg'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          {!catalog.length && [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 rounded-2xl" />)}
          {picks.map((c) => {
            const dl = status.downloads.find((d) => d.id === c.id);
            return (
              <article key={c.id} className="z-fade-up flex flex-col gap-2 rounded-2xl border border-border bg-surface-2/60 p-3.5 transition-colors duration-200 hover:border-muted/50">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <h5 className="flex items-center gap-1.5 text-sm font-semibold">
                      {c.name}
                      {c.recommended && <Sparkles size={13} className="text-accent" aria-label="Recommended" />}
                      {c.tags.includes('uncensored') && (
                        <span title="Refusals removed: it answers almost anything, including things it shouldn’t. Use responsibly." className="rounded-full bg-amber-400/15 px-1.5 py-0.5 text-[0.625rem] font-medium text-amber-300">
                          Uncensored
                        </span>
                      )}
                    </h5>
                    <p className="text-xs text-muted">
                      {c.params} · {fmtBytes(c.size)} · {Math.round(c.contextWindow / 1024)}K context
                    </p>
                  </div>
                  <span title={FIT[c.fit].title} className={`shrink-0 rounded-full px-2 py-0.5 text-[0.625rem] font-medium ${FIT[c.fit].className}`}>
                    {FIT[c.fit].label}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted">{c.description}</p>
                <div className="mt-auto flex justify-end">
                  {c.installed ? (
                    <span className="flex items-center gap-1 text-xs text-accent">
                      <Check size={13} /> Installed
                    </span>
                  ) : dl ? (
                    <span className="text-xs text-muted">{dl.status === 'paused' ? 'Paused' : 'Downloading…'}</span>
                  ) : (
                    <button
                      type="button"
                      disabled={c.fit === 'too-big'}
                      onClick={() => run(api.invoke('engine:download', { catalogId: c.id }))}
                      className="z-press flex items-center gap-1.5 rounded-full bg-fg px-3 py-1.5 text-xs font-semibold text-bg disabled:opacity-30"
                    >
                      <Download size={13} aria-hidden="true" /> Download
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {!compact && (
        <>
          <HuggingFaceForm onSubmit={(repo, file) => run(api.invoke('engine:download', { repo, file }))} />
          <button
            type="button"
            onClick={() => run(api.invoke('engine:import').then(refresh))}
            className="flex w-fit items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-fg"
          >
            <FileUp size={15} aria-hidden="true" /> Import a .gguf file…
          </button>
          <OllamaSection />
        </>
      )}
    </div>
  );
}

function HardwareCard({ hw }: { hw: Hardware }) {
  const items = [
    { Icon: Zap, label: hw.gpu ? `${hw.gpuNames[0] ?? 'GPU'} (${String(hw.gpu).toUpperCase()})` : 'No GPU acceleration', sub: hw.gpu ? `${fmtBytes(hw.vramTotal)} video memory${hw.vramShared ? ` (+${fmtBytes(hw.vramShared)} shared)` : ''}` : 'Models run on the CPU' },
    { Icon: MemoryStick, label: `${fmtBytes(hw.ramTotal)} RAM`, sub: `${fmtBytes(hw.ramFree)} free` },
    { Icon: Cpu, label: `${hw.cpuCores} CPU threads`, sub: 'Used for prompt processing' },
  ];
  return (
    <div className="grid gap-2 sm:grid-cols-3" aria-label="This computer">
      {items.map(({ Icon, label, sub }) => (
        <div key={label} className="flex items-center gap-3 rounded-2xl border border-border bg-surface-2/40 p-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/10 text-accent">
            <Icon size={17} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium" title={label}>
              {label}
            </span>
            <span className="block text-xs text-muted">{sub}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

function DownloadRow({ d, onPause, onResume, onCancel }: { d: DownloadState; onPause: () => void; onResume: () => void; onCancel: () => void }) {
  const pct = d.total ? Math.min(100, (d.received / d.total) * 100) : 0;
  const eta = d.speed > 0 && d.total ? (d.total - d.received) / d.speed : null;
  return (
    <div className="z-pop-in flex flex-col gap-2 rounded-2xl border border-border bg-surface-2/60 p-3">
      <div className="flex items-center gap-2 text-sm">
        <HardDrive size={15} className="text-muted" aria-hidden="true" />
        <span className="flex-1 truncate font-medium">{d.name}</span>
        <span className="text-xs tabular-nums text-muted">
          {d.status === 'verifying'
            ? 'Verifying checksum…'
            : d.status === 'error'
              ? d.error
              : `${fmtBytes(d.received)} / ${fmtBytes(d.total)}${d.status === 'paused' ? ' · paused' : eta ? ` · ${fmtBytes(d.speed)}/s · ${fmtEta(eta)} left` : ''}`}
        </span>
        {d.status === 'downloading' && <IconBtn label="Pause" onClick={onPause} Icon={Pause} />}
        {(d.status === 'paused' || d.status === 'error') && <IconBtn label={d.status === 'error' ? 'Retry' : 'Resume'} onClick={onResume} Icon={Play} />}
        <IconBtn label="Cancel download" onClick={onCancel} Icon={X} />
      </div>
      <div role="progressbar" aria-label={`Downloading ${d.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} className="h-1.5 overflow-hidden rounded-full bg-border">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${d.status === 'error' ? 'bg-red-400' : d.status === 'paused' ? 'bg-muted' : 'z-progress bg-accent'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function InstalledRow({ m, status, run, onDeleted }: { m: InstalledModel; status: LocalStatus; run: (p: Promise<unknown>) => void; onDeleted: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const isLoaded = status.loaded === m.id;
  const isLoading = status.loading === m.id;
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface-2/60 px-3 py-2.5">
      <span className={`h-2 w-2 shrink-0 rounded-full ${isLoaded ? 'bg-accent shadow-[0_0_8px_var(--z-accent)]' : 'bg-border'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{m.name}</span>
        <span className="block text-xs text-muted">
          {fmtBytes(m.size)} · {m.source === 'import' ? 'imported' : m.sha256 ? 'verified download' : 'downloaded'}
          {isLoaded && ' · loaded'}
        </span>
      </span>
      {isLoading ? (
        <Loader2 size={15} className="animate-spin text-muted" aria-label="Loading" />
      ) : isLoaded ? (
        <button type="button" onClick={() => run(api.invoke('engine:unload'))} className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted hover:bg-surface hover:text-fg">
          <CircleStop size={13} aria-hidden="true" /> Unload
        </button>
      ) : (
        <button type="button" onClick={() => run(api.invoke('engine:load', { modelId: m.id }))} className="flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-muted hover:bg-surface hover:text-fg">
          <Power size={13} aria-hidden="true" /> Load
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          if (!confirm) return setConfirm(true);
          run(api.invoke('engine:delete', { modelId: m.id }).then(onDeleted));
        }}
        onBlur={() => setConfirm(false)}
        aria-label={confirm ? `Confirm delete ${m.name}` : `Delete ${m.name}`}
        title={confirm ? 'Click again to delete from disk' : 'Delete'}
        className={`flex items-center gap-1 rounded-full px-2 py-1 text-xs ${confirm ? 'bg-red-500/10 text-red-400' : 'text-muted hover:text-red-400'}`}
      >
        <Trash2 size={13} aria-hidden="true" /> {confirm && 'Delete?'}
      </button>
    </div>
  );
}

function IconBtn({ label, onClick, Icon }: { label: string; onClick: () => void; Icon: typeof X }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className="rounded-full p-1 text-muted hover:bg-surface hover:text-fg">
      <Icon size={13} />
    </button>
  );
}

function HuggingFaceForm({ onSubmit }: { onSubmit: (repo: string, file: string) => void }) {
  const [repo, setRepo] = useState('');
  const [file, setFile] = useState('');
  return (
    <form
      className="flex flex-col gap-2 rounded-2xl border border-dashed border-border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (repo.trim() && file.trim()) onSubmit(repo.trim(), file.trim());
      }}
    >
      <p className="text-sm font-medium">Add any GGUF from Hugging Face</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label className="sr-only" htmlFor="hf-repo">Repository</label>
        <input id="hf-repo" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/repo-GGUF" className={inputClass} />
        <label className="sr-only" htmlFor="hf-file">File</label>
        <input id="hf-file" value={file} onChange={(e) => setFile(e.target.value)} placeholder="model-Q4_K_M.gguf" className={inputClass} />
        <button type="submit" className="z-press rounded-xl bg-fg px-3 text-sm font-semibold text-bg">Download</button>
      </div>
      <p className="text-xs text-muted">The file’s SHA-256 is checked against Hugging Face before it’s used.</p>
    </form>
  );
}

function OllamaSection() {
  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [name, setName] = useState('');
  const [progress, setProgress] = useState<IpcEvents['ollama:progress'] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => void api.invoke('providers:models', { providerId: 'ollama' }).then(setModels, () => setModels(null));
  useEffect(load, []);
  useEvent('ollama:progress', (p) => {
    setProgress(p.done ? null : p);
    if (p.done) {
      if (p.error) setError(p.error);
      load();
    }
  });

  if (models === null) {
    return <p className="text-xs text-muted">Ollama isn’t running. Start it to manage its models here.</p>;
  }
  const pct = progress?.total ? Math.round(((progress.completed ?? 0) / progress.total) * 100) : null;
  return (
    <section className="flex flex-col gap-2">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">Ollama</h4>
      {models.map((m) => (
        <div key={m.id} className="flex items-center gap-3 rounded-xl border border-border px-3 py-2 text-sm">
          <span className="flex-1 truncate">{m.id}</span>
          <button type="button" onClick={() => void api.invoke('ollama:delete', { model: m.id }).then(load)} aria-label={`Delete ${m.id} from Ollama`} className="text-muted hover:text-red-400">
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          if (name.trim()) void api.invoke('ollama:pull', { model: name.trim() }).catch((err: unknown) => setError(cleanError(err)));
        }}
      >
        <label htmlFor="ollama-pull" className="sr-only">Ollama model to pull</label>
        <input id="ollama-pull" value={name} onChange={(e) => setName(e.target.value)} placeholder="llama3.2:3b" className={inputClass} />
        <button type="submit" disabled={!!progress} className="z-press shrink-0 rounded-xl bg-fg px-3 text-sm font-semibold text-bg disabled:opacity-40">
          Pull
        </button>
      </form>
      {progress && (
        <p className="text-xs text-muted" aria-live="polite">
          {progress.model}: {progress.status}
          {pct !== null && ` · ${pct}%`}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
    </section>
  );
}
