import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AttachmentInput, SandboxActivity, SandboxFile } from '@zer0bot/core';
import type { Tool } from '@zer0bot/tools';

/**
 * One Linux sandbox per bot: a WSL 2 distro on Windows, or a Docker/Podman container elsewhere.
 * Inside, the bot has full root access, the internet and a persistent /workspace. Outside, it
 * can't see this computer's files: WSL drive mounts and Windows interop are switched off, and
 * containers only get their own named volume.
 */
export type SandboxBackend = 'wsl' | 'docker' | 'podman';
export interface SandboxStatus {
  backend: SandboxBackend | null;
  /** Why no backend is usable, with what to install. */
  reason: string | null;
  exists: boolean;
}

const MAX_OUTPUT = 30_000;

interface ExecOptions {
  input?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Who ran it, for the activity log. */
  source?: 'bot' | 'you';
  /** Internal plumbing (file listing, uploads): not logged. */
  quiet?: boolean;
  onData?: (chunk: string) => void;
}
const DEFAULT_TIMEOUT_MS = 120_000;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Runs a program with optional stdin, a timeout and output caps. Never throws for a non-zero exit. */
function run(cmd: string, args: string[], opts: { input?: string; timeoutMs?: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv; onData?: (chunk: string) => void } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, env: { ...process.env, ...opts.env } });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const cap = (s: string, chunk: Buffer) => (s.length < MAX_OUTPUT * 2 ? s + chunk.toString('utf8') : s);
    child.stdout.on('data', (c: Buffer) => {
      stdout = cap(stdout, c);
      opts.onData?.(c.toString('utf8'));
    });
    child.stderr.on('data', (c: Buffer) => {
      stderr = cap(stderr, c);
      opts.onData?.(c.toString('utf8'));
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS);
    const onAbort = () => child.kill();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout, stderr, timedOut });
    });
    if (opts.input !== undefined) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

const ok = async (cmd: string, args: string[], env?: NodeJS.ProcessEnv) => {
  try {
    return (await run(cmd, args, { timeoutMs: 15_000, env })).code === 0;
  } catch {
    return false;
  }
};

/** WSL prints its own messages in UTF-16 unless told otherwise. */
const WSL_ENV = { WSL_UTF8: '1' };
const WSL_CONF = ['[automount]', 'enabled=false', 'mountFsTab=false', '[interop]', 'enabled=false', 'appendWindowsPath=false', '[user]', 'default=root', ''].join('\n');
const IMAGE = 'alpine:latest';

/** `onActivity` sees every logged command as it starts, streams and finishes (for the live Computer panel). */
export function createSandboxes(dir: string, onActivity: (botId: string, entry: SandboxActivity) => void = () => {}) {
  mkdirSync(dir, { recursive: true });
  let detected: Promise<SandboxStatus['backend']> | null = null;
  /** Containers started this session, stopped again on quit (WSL distros stop by themselves when idle). */
  const started = new Set<string>();
  const logFile = (botId: string) => join(dir, `${nameOf(botId)}.activity.jsonl`);

  const nameOf = (botId: string) => `zer0bot-${botId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toLowerCase()}`;

  async function detect(): Promise<SandboxStatus['backend']> {
    if (process.platform === 'win32' && (await ok('wsl.exe', ['--status'], WSL_ENV))) return 'wsl';
    if (await ok('docker', ['version', '--format', '{{.Server.Version}}'])) return 'docker';
    if (await ok('podman', ['version'])) return 'podman';
    return null;
  }
  const backend = () => (detected ??= detect());

  const noBackendReason = () =>
    process.platform === 'win32'
      ? 'Turn on WSL (run "wsl --install" in an admin terminal, then restart), or install Docker Desktop.'
      : process.platform === 'darwin'
        ? 'Install Docker Desktop or Podman Desktop, and start it.'
        : 'Install Docker or Podman.';

  // --- WSL -------------------------------------------------------------------------------

  async function wslDistros(): Promise<string[]> {
    const r = await run('wsl.exe', ['-l', '-q'], { env: WSL_ENV, timeoutMs: 15_000 });
    return r.stdout.split(/\r?\n/).map((s) => s.replace(/\0/g, '').trim()).filter(Boolean);
  }

  /** Alpine's official minimal root filesystem, verified against the release feed's SHA-256. */
  async function alpineRootfs(): Promise<string> {
    const arch = process.arch === 'arm64' ? 'aarch64' : 'x86_64';
    const base = `https://dl-cdn.alpinelinux.org/alpine/latest-stable/releases/${arch}`;
    const feed = await (await fetch(`${base}/latest-releases.yaml`, { signal: AbortSignal.timeout(30_000) })).text();
    const block = feed.split(/\n-\s*\n|\n-\n/).find((b) => /flavor:\s*alpine-minirootfs/.test(b)) ?? '';
    const file = /file:\s*(\S+)/.exec(block)?.[1];
    const sha = /sha256:\s*([0-9a-f]{64})/.exec(block)?.[1];
    if (!file || !sha) throw new Error('Couldn’t find the Alpine Linux image to download.');
    const path = join(dir, file);
    if (existsSync(path) && createHash('sha256').update(readFileSync(path)).digest('hex') === sha) return path;
    const res = await fetch(`${base}/${file}`, { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Error(`Downloading Alpine Linux failed: HTTP ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== sha) throw new Error('The Alpine Linux download failed its checksum; try again.');
    writeFileSync(path, bytes);
    return path;
  }

  async function wslEnsure(name: string) {
    if ((await wslDistros()).includes(name)) return;
    const tar = await alpineRootfs();
    const home = join(dir, name);
    mkdirSync(home, { recursive: true });
    const imp = await run('wsl.exe', ['--import', name, home, tar, '--version', '2'], { env: WSL_ENV, timeoutMs: 300_000 });
    if (imp.code !== 0) throw new Error(`Creating the Linux sandbox failed: ${(imp.stderr || imp.stdout).trim()}`);
    // Lock it down before first real use: no Windows drives, no Windows programs.
    const setup = await run('wsl.exe', ['-d', name, '-u', 'root', '--exec', 'sh', '-c', 'mkdir -p /workspace && cat > /etc/wsl.conf'], { env: WSL_ENV, input: WSL_CONF });
    if (setup.code !== 0) throw new Error(`Setting up the sandbox failed: ${setup.stderr.trim()}`);
    await run('wsl.exe', ['--terminate', name], { env: WSL_ENV });
  }

  // --- Docker / Podman -------------------------------------------------------------------

  async function containerEnsure(cli: 'docker' | 'podman', name: string) {
    const state = await run(cli, ['inspect', '-f', '{{.State.Running}}', name], { timeoutMs: 15_000 });
    if (state.code === 0) {
      if (state.stdout.trim() !== 'true') await run(cli, ['start', name]);
      started.add(name);
      return;
    }
    // No restart policy: a box only runs while zer0bot uses it (stopped on quit, started on demand).
    const r = await run(cli, ['run', '-d', '--name', name, '--hostname', name, '-v', `${name}:/workspace`, '-w', '/workspace', IMAGE, 'sleep', 'infinity'], { timeoutMs: 300_000 });
    if (r.code !== 0) throw new Error(`Creating the sandbox container failed: ${r.stderr.trim()}`);
    started.add(name);
  }

  // --- Public API ------------------------------------------------------------------------

  async function ensure(botId: string): Promise<SandboxBackend> {
    const b = await backend();
    if (!b) throw new Error(`No Linux sandbox is available. ${noBackendReason()}`);
    const name = nameOf(botId);
    if (b === 'wsl') await wslEnsure(name);
    else await containerEnsure(b, name);
    return b;
  }

  async function rawExec(botId: string, command: string, opts: ExecOptions = {}): Promise<RunResult> {
    const b = await ensure(botId);
    const name = nameOf(botId);
    return b === 'wsl'
      // --exec: run sh directly. Plain `--` adds an extra shell that expands $vars and quotes a second time.
      ? run('wsl.exe', ['-d', name, '-u', 'root', '--cd', '/workspace', '--exec', 'sh', '-lc', command], { ...opts, env: WSL_ENV })
      : run(b, ['exec', '-i', '-w', '/workspace', name, 'sh', '-lc', command], opts);
  }

  /**
   * Runs a shell command in the bot's sandbox (as root, in /workspace). Unless `quiet`, it's recorded
   * in the bot's activity log and streamed live, labelled with who ran it.
   */
  async function exec(botId: string, command: string, opts: ExecOptions = {}): Promise<RunResult> {
    if (opts.quiet) return rawExec(botId, command, opts);
    const entry: SandboxActivity = { id: crypto.randomUUID(), at: Date.now(), source: opts.source ?? 'bot', command, output: '', code: null, running: true };
    onActivity(botId, { ...entry });
    let last = 0;
    try {
      const r = await rawExec(botId, command, {
        ...opts,
        onData: (chunk) => {
          entry.output = (entry.output + chunk).slice(-8000);
          if (Date.now() - last > 250) {
            last = Date.now();
            onActivity(botId, { ...entry });
          }
        },
      });
      Object.assign(entry, { output: (r.stdout + r.stderr).slice(-8000) + (r.timedOut ? '\n[timed out]' : ''), code: r.code, running: false, ms: Date.now() - entry.at });
      return r;
    } catch (err) {
      Object.assign(entry, { output: err instanceof Error ? err.message : String(err), code: null, running: false, ms: Date.now() - entry.at });
      throw err;
    } finally {
      onActivity(botId, { ...entry });
      try {
        appendFileSync(logFile(botId), JSON.stringify(entry) + '\n');
      } catch {
        /* the log is a convenience; never fail a command over it */
      }
    }
  }

  return {
    async status(botId: string): Promise<SandboxStatus> {
      const b = await backend();
      if (!b) return { backend: null, reason: noBackendReason(), exists: false };
      const name = nameOf(botId);
      const exists = b === 'wsl' ? (await wslDistros()).includes(name) : (await run(b, ['inspect', name], { timeoutMs: 15_000 })).code === 0;
      return { backend: b, reason: null, exists };
    },
    ensure,
    exec,
    /** Whether any sandbox engine (WSL, Docker, Podman) is usable on this computer. */
    available: async () => (await backend()) !== null,
    /** The bot's activity log, newest last (the most recent 300 entries). */
    activity(botId: string): SandboxActivity[] {
      const f = logFile(botId);
      if (!existsSync(f)) return [];
      const lines = readFileSync(f, 'utf8').trim().split('\n').filter(Boolean);
      if (lines.length > 600) writeFileSync(f, lines.slice(-300).join('\n') + '\n');
      return lines.slice(-300).flatMap((l) => {
        try {
          return [JSON.parse(l) as SandboxActivity];
        } catch {
          return [];
        }
      });
    },
    /** Lists a folder (relative paths are inside /workspace). */
    async list(botId: string, path: string): Promise<SandboxFile[]> {
      const r = await rawExec(botId, `cd -- ${quote(path || '/workspace')} && for f in .[!.]* *; do [ -e "$f" ] && stat -c '%F|%s|%Y|%n' -- "$f"; done; true`, { timeoutMs: 30_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim() || 'Could not list that folder.');
      return r.stdout
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          const [type = '', size = '0', mtime = '0', ...rest] = l.split('|');
          return { name: rest.join('|'), dir: type === 'directory', size: Number(size), modified: Number(mtime) * 1000 };
        })
        .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    },
    /** File bytes (for "Save to this computer"). */
    async readFile(botId: string, path: string): Promise<Buffer> {
      const r = await rawExec(botId, `base64 -- ${quote(path)}`, { timeoutMs: 120_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim() || 'Could not read that file.');
      return Buffer.from(r.stdout.replace(/\s+/g, ''), 'base64');
    },
    /** Puts bytes from this computer into the sandbox (for uploads). */
    async writeFile(botId: string, path: string, bytes: Buffer): Promise<void> {
      const r = await rawExec(botId, `mkdir -p "$(dirname ${quote(path)})" && base64 -d > ${quote(path)}`, { input: bytes.toString('base64'), timeoutMs: 120_000 });
      if (r.code !== 0) throw new Error(r.stderr.trim() || 'Could not save the file into the sandbox.');
    },
    /** Stops containers started this session (called on quit). */
    async stopAll(): Promise<void> {
      const b = await backend();
      if (b === 'docker' || b === 'podman') await Promise.all([...started].map((n) => run(b, ['stop', '-t', '2', n], { timeoutMs: 20_000 }).catch(() => null)));
    },
    /** Deletes the sandbox and everything in it. */
    async remove(botId: string): Promise<void> {
      const b = await backend();
      if (!b) return;
      const name = nameOf(botId);
      if (b === 'wsl') {
        if ((await wslDistros()).includes(name)) {
          const r = await run('wsl.exe', ['--unregister', name], { env: WSL_ENV, timeoutMs: 120_000 });
          if (r.code !== 0) throw new Error(`Deleting the sandbox failed: ${(r.stderr || r.stdout).trim()}`);
        }
        rmSync(join(dir, name), { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
        rmSync(logFile(botId), { force: true });
      } else {
        rmSync(logFile(botId), { force: true });
        await run(b, ['rm', '-f', name], { timeoutMs: 60_000 });
        await run(b, ['volume', 'rm', '-f', name], { timeoutMs: 60_000 });
      }
    },
    tools: (botId: string, autoApprove: boolean): Tool[] => sandboxTools(botId, autoApprove, exec),
    /**
     * Starts a long-running command in the box and returns its process. It runs in the foreground of a
     * wsl.exe/docker exec zer0bot owns, because WSL ends background jobs once their wsl.exe exits.
     */
    async daemon(botId: string, command: string): Promise<ChildProcess> {
      const b = await ensure(botId);
      const name = nameOf(botId);
      return b === 'wsl'
        ? spawn('wsl.exe', ['-d', name, '-u', 'root', '--exec', 'sh', '-c', command], { windowsHide: true, env: { ...process.env, ...WSL_ENV }, stdio: 'ignore' })
        : spawn(b, ['exec', name, 'sh', '-c', command], { windowsHide: true, stdio: 'ignore' });
    },
  };
}

export type Sandboxes = ReturnType<typeof createSandboxes>;

/** A file name safe to use inside /workspace/uploads (no folders, no hidden files). */
export const uploadName = (name: string) => name.split(/[\\/]/).pop()!.replace(/^\.+/, '').replace(/[^\w.\- ()]+/g, '_') || 'file';

/**
 * Copies a message's attachments into the bot's /workspace/uploads so its code can work on them.
 * Images go in as their bytes; documents as the text zer0bot extracted (binary formats get .txt added).
 * Returns the paths written; failures are skipped so a send never fails over a copy.
 */
export async function copyUploads(boxes: Pick<Sandboxes, 'writeFile'>, botId: string, files: AttachmentInput[]): Promise<string[]> {
  const out: string[] = [];
  for (const f of files) {
    const textual = f.type === 'file' && (/^text\/|json|xml|yaml|csv|javascript|typescript/.test(f.mimeType) || /\.(txt|md|csv|tsv|json|ya?ml|xml|html?|[cm]?[jt]sx?|py|rb|go|rs|java|c|cpp|h|cs|php|sh|sql|toml|ini|log)$/i.test(f.name));
    const path = `/workspace/uploads/${uploadName(f.name)}${f.type === 'file' && !textual ? '.txt' : ''}`;
    try {
      await boxes.writeFile(botId, path, f.type === 'image' ? Buffer.from(f.data, 'base64') : Buffer.from(f.text, 'utf8'));
      out.push(path);
    } catch {
      /* the box may still be starting; the model still has the attachment in the message */
    }
  }
  return out;
}

const clip = (s: string) => (s.length > MAX_OUTPUT ? `${s.slice(0, MAX_OUTPUT)}\n[output truncated]` : s);
const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** The tools a bot gets for its own sandbox. With full access on, they run without asking. */
export function sandboxTools(botId: string, autoApprove: boolean, exec: Sandboxes['exec']): Tool[] {
  const risk = autoApprove ? 'none' : 'execute';
  const fail = (err: unknown) => ({ content: err instanceof Error ? err.message : String(err), isError: true });
  const runTool: Tool<{ command: string; timeout_seconds?: number }> = {
    name: 'sandbox_run',
    title: 'Run in Linux sandbox',
    risk,
    description:
      'Run a shell command in your own Linux sandbox (Alpine Linux, root, internet access, persistent /workspace). Install packages with "apk add" (e.g. python3, nodejs, git, curl). This computer’s files are not visible here.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command (sh). Chain with && or ;' },
        timeout_seconds: { type: 'number', description: 'Defaults to 120, max 900.' },
      },
      required: ['command'],
    },
    async run({ command, timeout_seconds }, ctx) {
      try {
        const timeoutMs = Math.min(900, Math.max(1, Number(timeout_seconds) || 120)) * 1000;
        const r = await exec(botId, String(command), { timeoutMs, signal: ctx.signal });
        const body = [r.stdout && `stdout:\n${r.stdout.trimEnd()}`, r.stderr && `stderr:\n${r.stderr.trimEnd()}`].filter(Boolean).join('\n\n') || '(no output)';
        return { content: clip(`${r.timedOut ? `Timed out after ${timeoutMs / 1000}s.\n` : ''}exit code ${r.code ?? 'killed'}\n\n${body}`), isError: r.timedOut || r.code !== 0 };
      } catch (err) {
        return fail(err);
      }
    },
  };
  const writeTool: Tool<{ path: string; content: string }> = {
    name: 'sandbox_write_file',
    title: 'Write a file in the sandbox',
    risk,
    description: 'Create or overwrite a text file in your Linux sandbox. Relative paths are inside /workspace; folders are created as needed.',
    parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
    async run({ path, content }, ctx) {
      try {
        const p = String(path);
        const r = await exec(botId, `mkdir -p "$(dirname ${quote(p)})" && cat > ${quote(p)} && wc -c < ${quote(p)}`, { input: String(content), signal: ctx.signal });
        return r.code === 0 ? { content: `Wrote ${r.stdout.trim()} bytes to ${p}` } : { content: r.stderr.trim() || 'Write failed', isError: true };
      } catch (err) {
        return fail(err);
      }
    },
  };
  const readTool: Tool<{ path: string }> = {
    name: 'sandbox_read_file',
    title: 'Read a file in the sandbox',
    risk: 'none', // reading your own sandbox never touches this computer
    description: 'Read a text file from your Linux sandbox (relative paths are inside /workspace).',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    async run({ path }, ctx) {
      try {
        const r = await exec(botId, `cat -- ${quote(String(path))}`, { signal: ctx.signal });
        return r.code === 0 ? { content: clip(r.stdout) || '(empty file)' } : { content: r.stderr.trim() || 'Read failed', isError: true };
      } catch (err) {
        return fail(err);
      }
    },
  };
  const shareTool: Tool<{ path: string }> = {
    name: 'sandbox_share_file',
    title: 'Share a file from the sandbox',
    risk: 'none', // the user decides whether to save it; nothing leaves the box until then
    description:
      'Hand a finished file from your Linux sandbox to the user (a report, chart, CSV, archive…). It appears in the chat with a Save button. Relative paths are inside /workspace.',
    parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    async run({ path }, ctx) {
      try {
        const p = String(path);
        const r = await exec(botId, `test -f ${quote(p)} && wc -c < ${quote(p)}`, { signal: ctx.signal, quiet: true });
        if (r.code !== 0) return { content: `No file at ${p}.`, isError: true };
        return { content: `Shared ${p} (${r.stdout.trim()} bytes). The user can save it from the chat.` };
      } catch (err) {
        return fail(err);
      }
    },
  };
  return [runTool as Tool, writeTool as Tool, readTool as Tool, shareTool as Tool];
}
