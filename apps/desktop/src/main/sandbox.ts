import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
const DEFAULT_TIMEOUT_MS = 120_000;

interface RunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** Runs a program with optional stdin, a timeout and output caps. Never throws for a non-zero exit. */
function run(cmd: string, args: string[], opts: { input?: string; timeoutMs?: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { windowsHide: true, env: { ...process.env, ...opts.env } });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const cap = (s: string, chunk: Buffer) => (s.length < MAX_OUTPUT * 2 ? s + chunk.toString('utf8') : s);
    child.stdout.on('data', (c: Buffer) => (stdout = cap(stdout, c)));
    child.stderr.on('data', (c: Buffer) => (stderr = cap(stderr, c)));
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

export function createSandboxes(dir: string) {
  mkdirSync(dir, { recursive: true });
  let detected: Promise<SandboxStatus['backend']> | null = null;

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
    const setup = await run('wsl.exe', ['-d', name, '-u', 'root', '--', 'sh', '-c', 'mkdir -p /workspace && cat > /etc/wsl.conf'], { env: WSL_ENV, input: WSL_CONF });
    if (setup.code !== 0) throw new Error(`Setting up the sandbox failed: ${setup.stderr.trim()}`);
    await run('wsl.exe', ['--terminate', name], { env: WSL_ENV });
  }

  // --- Docker / Podman -------------------------------------------------------------------

  async function containerEnsure(cli: 'docker' | 'podman', name: string) {
    const state = await run(cli, ['inspect', '-f', '{{.State.Running}}', name], { timeoutMs: 15_000 });
    if (state.code === 0) {
      if (state.stdout.trim() !== 'true') await run(cli, ['start', name]);
      return;
    }
    const r = await run(cli, ['run', '-d', '--name', name, '--hostname', name, '-v', `${name}:/workspace`, '-w', '/workspace', '--restart', 'unless-stopped', IMAGE, 'sleep', 'infinity'], { timeoutMs: 300_000 });
    if (r.code !== 0) throw new Error(`Creating the sandbox container failed: ${r.stderr.trim()}`);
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

  /** Runs a shell command in the bot's sandbox (as root, in /workspace). */
  async function exec(botId: string, command: string, opts: { input?: string; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<RunResult> {
    const b = await ensure(botId);
    const name = nameOf(botId);
    return b === 'wsl'
      ? run('wsl.exe', ['-d', name, '-u', 'root', '--cd', '/workspace', '--', 'sh', '-lc', command], { ...opts, env: WSL_ENV })
      : run(b, ['exec', '-i', '-w', '/workspace', name, 'sh', '-lc', command], opts);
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
      } else {
        await run(b, ['rm', '-f', name], { timeoutMs: 60_000 });
        await run(b, ['volume', 'rm', '-f', name], { timeoutMs: 60_000 });
      }
    },
    tools: (botId: string, autoApprove: boolean): Tool[] => sandboxTools(botId, autoApprove, exec),
  };
}

export type Sandboxes = ReturnType<typeof createSandboxes>;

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
  return [runTool as Tool, writeTool as Tool, readTool as Tool];
}
