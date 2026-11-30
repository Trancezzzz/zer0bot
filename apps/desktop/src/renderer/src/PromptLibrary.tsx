import { useMemo, useState } from 'react';
import { BookOpen, Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import { fillPrompt, promptVariables, type SavedPrompt } from '@zer0bot/core';
import { api } from './api';
import { Dialog, Field, inputClass } from './Dialog';
import { fuzzyScore } from './ModelPicker';

/** Saved prompts: search, tags, favourites, edit. Choosing one fills its {{variables}} first. */
export function PromptLibrary({ prompts, onChanged, onUse, onClose }: { prompts: SavedPrompt[]; onChanged: () => void; onUse: (text: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [editing, setEditing] = useState<SavedPrompt | 'new' | null>(null);
  const [filling, setFilling] = useState<SavedPrompt | null>(null);

  const tags = useMemo(() => [...new Set(prompts.flatMap((p) => p.tags))].sort(), [prompts]);
  const shown = prompts
    .filter((p) => !tag || p.tags.includes(tag))
    .map((p) => ({ p, s: fuzzyScore(query, `${p.name} ${p.tags.join(' ')} ${p.body.slice(0, 200)}`) }))
    .filter((x) => x.s !== null)
    .sort((a, b) => Number(b.p.favorite) - Number(a.p.favorite) || (b.s ?? 0) - (a.s ?? 0))
    .map((x) => x.p);

  const use = (p: SavedPrompt) => (promptVariables(p.body).length ? setFilling(p) : onUse(p.body));

  if (filling) return <PromptFill prompt={filling} onBack={() => setFilling(null)} onUse={onUse} onClose={onClose} />;
  if (editing) return <PromptEditor prompt={editing === 'new' ? null : editing} onDone={() => (setEditing(null), onChanged())} onClose={onClose} />;

  return (
    <Dialog title="Prompt library" onClose={onClose} wide>
      <div className="flex flex-col gap-3">
        <div className="flex gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-xl border border-border bg-surface-2 px-3">
            <Search size={14} className="text-muted" aria-hidden="true" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search prompts" aria-label="Search prompts" className="w-full bg-transparent py-2 text-sm outline-none placeholder:text-muted" />
          </div>
          <button type="button" onClick={() => setEditing('new')} className="z-press flex items-center gap-1.5 rounded-xl bg-fg px-3 text-sm font-semibold text-bg">
            <Plus size={14} aria-hidden="true" /> New
          </button>
        </div>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by tag">
            {tags.map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={tag === t}
                onClick={() => setTag(tag === t ? null : t)}
                className={`rounded-full border px-2.5 py-0.5 text-xs ${tag === t ? 'border-accent text-accent' : 'border-border text-muted hover:text-fg'}`}
              >
                #{t}
              </button>
            ))}
          </div>
        )}
        <ul className="flex flex-col gap-1.5">
          {shown.map((p) => (
            <li key={p.id} className="group flex items-start gap-3 rounded-2xl border border-border bg-surface-2/50 p-3 transition-colors duration-150 hover:border-muted/60">
              <button type="button" onClick={() => use(p)} className="min-w-0 flex-1 text-left">
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {p.favorite && <Star size={12} className="text-accent" fill="currentColor" aria-label="Favourite" />}
                  {p.name}
                  {promptVariables(p.body).map((v) => (
                    <span key={v} className="rounded-md bg-accent/10 px-1.5 font-mono text-[0.625rem] font-normal text-accent">
                      {v}
                    </span>
                  ))}
                </span>
                <span className="mt-0.5 line-clamp-2 block text-xs text-muted">{p.body}</span>
              </button>
              <span className="flex shrink-0 gap-0.5 text-muted opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                <button type="button" aria-label={p.favorite ? 'Unfavourite' : 'Favourite'} onClick={() => void api.invoke('prompts:update', { id: p.id, favorite: !p.favorite }).then(onChanged)} className="rounded p-1 hover:text-accent">
                  <Star size={13} />
                </button>
                <button type="button" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)} className="rounded p-1 hover:text-fg">
                  <Pencil size={13} />
                </button>
                <button type="button" aria-label={`Delete ${p.name}`} onClick={() => void api.invoke('prompts:delete', { id: p.id }).then(onChanged)} className="rounded p-1 hover:text-red-400">
                  <Trash2 size={13} />
                </button>
              </span>
            </li>
          ))}
          {shown.length === 0 && (
            <li className="flex flex-col items-center gap-2 py-8 text-sm text-muted">
              <BookOpen size={20} aria-hidden="true" /> No prompts match.
            </li>
          )}
        </ul>
        <p className="text-xs text-muted">Tip: type <kbd className="rounded bg-surface-2 px-1 font-mono">/prompt</kbd> in the message box to insert one without opening this.</p>
      </div>
    </Dialog>
  );
}

function PromptEditor({ prompt, onDone, onClose }: { prompt: SavedPrompt | null; onDone: () => void; onClose: () => void }) {
  const [name, setName] = useState(prompt?.name ?? '');
  const [body, setBody] = useState(prompt?.body ?? '');
  const [tags, setTags] = useState(prompt?.tags.join(', ') ?? '');
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = { name, body, tags: tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean) };
    if (prompt) await api.invoke('prompts:update', { id: prompt.id, ...input });
    else await api.invoke('prompts:create', input);
    onDone();
  };
  const vars = promptVariables(body);
  return (
    <Dialog title={prompt ? `Edit ${prompt.name}` : 'New prompt'} onClose={onClose} wide>
      <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3">
        <Field label="Name" htmlFor="prompt-name">
          <input id="prompt-name" required value={name} onChange={(e) => setName(e.target.value)} className={inputClass} autoFocus />
        </Field>
        <Field label="Prompt" htmlFor="prompt-body" hint="Use {{variables}} for parts you fill in each time.">
          <textarea id="prompt-body" required rows={8} value={body} onChange={(e) => setBody(e.target.value)} className={`${inputClass} resize-y font-mono text-[0.8125rem]`} />
        </Field>
        {vars.length > 0 && <p className="text-xs text-muted">Variables: {vars.map((v) => `{{${v}}}`).join(', ')}</p>}
        <Field label="Tags" htmlFor="prompt-tags" hint="Comma-separated.">
          <input id="prompt-tags" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="writing, work" className={inputClass} />
        </Field>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onDone} className="rounded-full px-4 py-2 text-sm text-muted hover:text-fg">Cancel</button>
          <button type="submit" className="z-press rounded-full bg-fg px-4 py-2 text-sm font-semibold text-bg">Save</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Fill-in form for a prompt's {{variables}}, with a live preview. */
export function PromptFill({ prompt, onUse, onClose, onBack }: { prompt: SavedPrompt; onUse: (text: string) => void; onClose: () => void; onBack?: () => void }) {
  const vars = promptVariables(prompt.body);
  const [values, setValues] = useState<Record<string, string>>({});
  const filled = fillPrompt(prompt.body, values);
  return (
    <Dialog title={prompt.name} onClose={onClose}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          onUse(filled);
        }}
      >
        {vars.map((v, i) => (
          <Field key={v} label={v} htmlFor={`var-${i}`}>
            {/text|code|email|notes|content/i.test(v) ? (
              <textarea id={`var-${i}`} rows={4} autoFocus={i === 0} value={values[v] ?? ''} onChange={(e) => setValues({ ...values, [v]: e.target.value })} className={`${inputClass} resize-y`} />
            ) : (
              <input id={`var-${i}`} autoFocus={i === 0} value={values[v] ?? ''} onChange={(e) => setValues({ ...values, [v]: e.target.value })} className={inputClass} />
            )}
          </Field>
        ))}
        <div>
          <p className="mb-1 text-xs font-medium text-muted">Preview</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-surface-2/50 p-3 font-sans text-xs text-muted">{filled}</pre>
        </div>
        <div className="flex justify-end gap-2">
          {onBack && (
            <button type="button" onClick={onBack} className="rounded-full px-4 py-2 text-sm text-muted hover:text-fg">
              Back
            </button>
          )}
          <button type="submit" className="z-press rounded-full bg-accent px-4 py-2 text-sm font-semibold text-on-accent">
            Insert into message
          </button>
        </div>
      </form>
    </Dialog>
  );
}
