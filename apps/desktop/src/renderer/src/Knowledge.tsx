import { useEffect, useState } from 'react';
import { BookMarked, Download, Eye, FileText, Folder, FolderPlus, Loader2, RefreshCw, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import type { EmbeddingChoice, KnowledgeSourceSummary } from '@zer0bot/core';
import { api, useEvent } from './api';

/** Files and folders a bot can draw on; answers cite them. */
export function KnowledgePanel({ botId, project }: { botId: string; project?: boolean }) {
  const [sources, setSources] = useState<KnowledgeSourceSummary[]>([]);
  const [embedding, setEmbedding] = useState<EmbeddingChoice | null>(null);
  const [watch, setWatch] = useState(true);
  const load = () => void api.invoke('knowledge:list', { botId }).then(setSources);
  useEffect(() => {
    load();
    void api.invoke('knowledge:embedding').then(setEmbedding);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when the bot changes
  }, [botId]);
  useEvent('knowledge:changed', (p) => p.botId === botId && load());
  useEvent('engine:changed', () => void api.invoke('knowledge:embedding').then(setEmbedding));

  const busy = sources.some((s) => s.status === 'indexing' || s.status === 'queued');
  return (
    <section className="flex flex-col gap-2" aria-label="Knowledge">
      <div className="flex items-center gap-2">
        <BookMarked size={14} className="text-accent" aria-hidden="true" />
        <h3 className="text-xs font-medium text-muted">Knowledge</h3>
        {busy && <Loader2 size={12} className="animate-spin text-muted" aria-label="Indexing" />}
      </div>
      <p className="text-xs text-muted">
        {project ? 'Files and folders every chat in this project can draw on, whichever bot answers.' : 'Files and folders this bot reads before answering.'} Answers cite the file and page. Everything is indexed on this computer.
      </p>

      {embedding && !embedding.current && (
        <div className="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/5 px-3 py-2 text-xs">
          <Sparkles size={13} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="flex-1">Keyword search only. Add the 84 MB local embedding model to also match by meaning.</span>
          <button
            type="button"
            onClick={() => void api.invoke('engine:download', { catalogId: 'nomic-embed-text-v1.5' })}
            className="z-press flex shrink-0 items-center gap-1 rounded-full bg-fg px-2.5 py-1 font-semibold text-bg"
          >
            <Download size={11} aria-hidden="true" /> Download
          </button>
        </div>
      )}

      {sources.map((s) => (
        <div key={s.id} className="flex flex-col gap-1 rounded-xl border border-border bg-surface-2/50 px-3 py-2">
          <div className="flex items-center gap-2 text-sm">
            {s.kind === 'folder' ? <Folder size={14} className="shrink-0 text-muted" aria-hidden="true" /> : <FileText size={14} className="shrink-0 text-muted" aria-hidden="true" />}
            <span className="min-w-0 flex-1 truncate" title={s.synced ? `${s.path} (on another device)` : s.path}>
              {s.name}
            </span>
            {s.synced && (
              <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-0.5 text-[0.625rem] text-muted" title="Synced from another device. Edit or remove the files there; removing it here only affects this device.">
                From another device
              </span>
            )}
            {s.watched && <Eye size={12} className="text-muted" aria-label="Watched for changes" />}
            <button type="button" aria-label={`Re-index ${s.name}`} title="Re-index" onClick={() => void api.invoke('knowledge:reindex', { sourceId: s.id })} className="rounded p-0.5 text-muted hover:text-fg">
              <RefreshCw size={12} />
            </button>
            <button type="button" aria-label={`Remove ${s.name}`} title="Remove" onClick={() => void api.invoke('knowledge:remove', { sourceId: s.id })} className="rounded p-0.5 text-muted hover:text-red-400">
              <Trash2 size={12} />
            </button>
          </div>
          <p className="text-[0.6875rem] text-muted" aria-live="polite">
            {s.status === 'indexing' || s.status === 'queued'
              ? s.progress
                ? `Indexing ${s.progress.done}/${s.progress.total} files…`
                : 'Queued…'
              : s.status === 'error'
                ? s.error
                : `${s.files} file${s.files === 1 ? '' : 's'} · ${s.chunks} passages · ${s.semantic ? 'meaning + keyword search' : 'keyword search'}`}
          </p>
          {s.progress && (
            <div className="h-1 overflow-hidden rounded-full bg-border" role="progressbar" aria-valuenow={s.progress.done} aria-valuemax={s.progress.total} aria-label={`Indexing ${s.name}`}>
              <div className="z-progress h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(s.progress.done / Math.max(1, s.progress.total)) * 100}%` }} />
            </div>
          )}
          {s.stale && (
            <button type="button" onClick={() => void api.invoke('knowledge:reindex', { sourceId: s.id })} className="w-fit text-[0.6875rem] text-accent hover:underline">
              Search model changed: re-index for best results
            </button>
          )}
          {s.failedFiles.length > 0 && (
            <details className="text-[0.6875rem] text-amber-400">
              <summary className="flex cursor-pointer items-center gap-1">
                <TriangleAlert size={11} aria-hidden="true" /> {s.failedFiles.length} file{s.failedFiles.length === 1 ? '' : 's'} couldn’t be read
              </summary>
              <ul className="mt-1 flex flex-col gap-0.5 text-muted">
                {s.failedFiles.slice(0, 20).map((f) => (
                  <li key={f.path} className="truncate" title={f.error}>
                    {f.path}: {f.error}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ))}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void api.invoke('knowledge:addFiles', { botId })} className="flex items-center gap-1.5 rounded-xl border border-dashed border-border px-3 py-1.5 text-xs text-muted hover:text-fg">
          <FileText size={13} aria-hidden="true" /> Add files…
        </button>
        <button type="button" onClick={() => void api.invoke('knowledge:addFolder', { botId, watched: watch })} className="flex items-center gap-1.5 rounded-xl border border-dashed border-border px-3 py-1.5 text-xs text-muted hover:text-fg">
          <FolderPlus size={13} aria-hidden="true" /> Add folder…
        </button>
        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input type="checkbox" checked={watch} onChange={(e) => setWatch(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--z-accent)]" />
          Keep folders in sync
        </label>
      </div>
    </section>
  );
}

/** Settings → Tools: which model turns files into searchable vectors. */
export function EmbeddingSettings() {
  const [choice, setChoice] = useState<EmbeddingChoice | null>(null);
  const load = () => void api.invoke('knowledge:embedding').then(setChoice);
  useEffect(load, []);
  useEvent('engine:changed', load);
  if (!choice) return null;
  const selected = choice.options.find((o) => o.ref === choice.current);
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Knowledge search</h3>
      <p className="text-xs text-muted">The model that indexes bots’ files for meaning-based search. Local options keep your files on this computer.</p>
      <select
        aria-label="Embedding model"
        value={choice.current ?? ''}
        onChange={(e) => void api.invoke('knowledge:setEmbedding', { ref: e.target.value || null }).then(load)}
        className="w-full rounded-xl border border-border bg-surface-2 px-3 py-2 text-sm outline-none focus:border-accent"
      >
        <option value="">{choice.options.length ? 'Automatic (local model if installed)' : 'Keyword search only'}</option>
        {choice.options.map((o) => (
          <option key={o.ref} value={o.ref}>
            {o.label}
          </option>
        ))}
      </select>
      {selected && !selected.local && (
        <p className="flex items-center gap-1.5 text-xs text-amber-400">
          <TriangleAlert size={12} aria-hidden="true" /> File excerpts will be sent to this provider for indexing. Local-only chats still use keyword search.
        </p>
      )}
      {!choice.options.length && (
        <button type="button" onClick={() => void api.invoke('engine:download', { catalogId: 'nomic-embed-text-v1.5' })} className="flex w-fit items-center gap-1.5 text-xs text-accent hover:underline">
          <Download size={12} aria-hidden="true" /> Download the local embedding model (84 MB)
        </button>
      )}
    </section>
  );
}
