import { useEffect, useRef, useState } from 'react';
import { Loader2, Play, Terminal, Trash2 } from 'lucide-react';
import { api } from './api';
import { cleanError } from './ChatPane';
import { inputClass } from './Dialog';

type Status = { backend: 'wsl' | 'docker' | 'podman' | null; reason: string | null; exists: boolean };
const BACKEND = { wsl: 'WSL 2 distro on this PC', docker: 'Docker container', podman: 'Podman container' } as const;

/** Bot editor → Linux sandbox: switch it on, choose full access, see status, and run commands yourself. */
export function SandboxPanel({
  botId,
  value,
  onChange,
}: {
  botId: string | null;
  value: { enabled: boolean; fullAccess: boolean };
  onChange: (v: { enabled: boolean; fullAccess: boolean }) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState<null | 'create' | 'remove' | 'run'>(null);
  const [confirm, setConfirm] = useState(false);
  const [command, setCommand] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const out = useRef<HTMLPreElement>(null);

  const refresh = () => botId && void api.invoke('sandbox:status', { botId }).then(setStatus);
  useEffect(() => {
    if (value.enabled && botId) void api.invoke('sandbox:status', { botId }).then(setStatus);
  }, [value.enabled, botId]);
  // Braces matter: scrollTo() returns a Promise in current Chromium, and React would call it as a cleanup.
  useEffect(() => {
    out.current?.scrollTo({ top: out.current.scrollHeight });
  }, [log]);

  const act = async (kind: 'create' | 'remove' | 'run', fn: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(cleanError(err));
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const runCommand = () =>
    botId &&
    command.trim() &&
    void act('run', async () => {
      const cmd = command.trim();
      setCommand('');
      setLog((l) => [...l, `# ${cmd}`]);
      const r = await api.invoke('sandbox:exec', { botId, command: cmd });
      setLog((l) => [...l, r.output.trimEnd() || '(no output)', ...(r.code ? [`[exit ${r.code}]`] : [])].slice(-200));
    });

  return (
    <fieldset className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <legend className="flex items-center gap-1.5 px-1 text-xs font-medium text-muted">
        <Terminal size={12} aria-hidden="true" /> Linux sandbox
      </legend>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={value.enabled} onChange={(e) => onChange({ ...value, enabled: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--z-accent)]" />
        <span>
          Give this bot its own Linux computer
          <span className="block text-xs text-muted">With Tools on, it can run commands, install packages and keep files in /workspace. It can’t see this computer’s files.</span>
        </span>
      </label>

      {value.enabled && (
        <>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={value.fullAccess} onChange={(e) => onChange({ ...value, fullAccess: e.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--z-accent)]" />
            <span>
              Full access: run commands without asking
              <span className="block text-xs text-muted">Safe to allow because everything stays inside the sandbox. Off: you approve each command.</span>
            </span>
          </label>

          {!botId ? (
            <p className="text-xs text-muted">Create the bot to set up its sandbox.</p>
          ) : !status ? (
            <p className="flex items-center gap-2 text-xs text-muted"><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Checking…</p>
          ) : !status.backend ? (
            <p role="alert" className="text-xs text-amber-400">No sandbox engine found. {status.reason}</p>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span role="status" className={`rounded-full px-2.5 py-1 ${status.exists ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted'}`}>
                  {status.exists ? 'Ready' : 'Not created yet (made on first use)'}
                </span>
                <span className="text-muted">Alpine Linux · {BACKEND[status.backend]}</span>
                <span className="flex-1" />
                {!status.exists && (
                  <button type="button" disabled={busy !== null} onClick={() => void act('create', () => api.invoke('sandbox:create', { botId }))} className="flex items-center gap-1.5 rounded-full border border-border px-3 py-1 hover:border-accent disabled:opacity-50">
                    {busy === 'create' && <Loader2 size={12} className="animate-spin" aria-hidden="true" />} {busy === 'create' ? 'Creating…' : 'Create now'}
                  </button>
                )}
                {status.exists && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onBlur={() => setConfirm(false)}
                    onClick={() =>
                      confirm
                        ? void act('remove', async () => {
                            await api.invoke('sandbox:remove', { botId });
                            setConfirm(false);
                            setLog([]);
                          })
                        : setConfirm(true)
                    }
                    className="flex items-center gap-1.5 rounded-full px-3 py-1 text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    <Trash2 size={12} aria-hidden="true" /> {confirm ? 'Click again: erase the sandbox and /workspace' : 'Delete sandbox'}
                  </button>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                {log.length > 0 && (
                  <pre ref={out} aria-label="Sandbox output" className="max-h-48 overflow-auto rounded-lg bg-bg p-2 font-mono text-xs leading-relaxed text-fg">
                    {log.join('\n')}
                  </pre>
                )}
                {/* Not a <form>: this sits inside the bot editor's form, and nested forms submit the outer one. */}
                <div className="flex gap-1.5">
                  <input
                    aria-label="Sandbox command"
                    value={command}
                    onChange={(e) => setCommand(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter') return;
                      e.preventDefault();
                      runCommand();
                    }}
                    placeholder="Run a command, e.g. apk add python3"
                    className={`${inputClass} font-mono text-xs`}
                  />
                  <button type="button" onClick={runCommand} aria-label="Run command" disabled={busy !== null || !command.trim()} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-fg text-bg disabled:opacity-30">
                    {busy === 'run' ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                  </button>
                </div>
              </div>
            </div>
          )}
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        </>
      )}
    </fieldset>
  );
}
