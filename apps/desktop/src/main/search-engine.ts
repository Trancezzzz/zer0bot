import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import type { Sandboxes } from './sandbox';

/**
 * zer0bot's own web search: SearXNG (open-source meta-search over Google, Bing, Brave, DuckDuckGo…)
 * running in a dedicated box on this computer. No account, no key, no per-query cost; queries go
 * from this PC to the search engines, never through a zer0bot server.
 */
export const SEARCH_PORT = 47719;
export const SEARCH_URL = `http://127.0.0.1:${SEARCH_PORT}`;
const BOX = 'searchengine'; // sandbox id → WSL distro "zer0bot-searchengine"
const CONTAINER = 'zer0bot-searxng';

export type SearchEngineState = 'absent' | 'installing' | 'starting' | 'ready' | 'error' | 'unavailable';
export interface SearchEngineStatus {
  state: SearchEngineState;
  message: string | null;
}

const settingsYml = () =>
  [
    'use_default_settings: true',
    'server:',
    `  secret_key: "${randomBytes(24).toString('hex')}"`,
    '  limiter: false', // only this computer can reach it
    '  image_proxy: false',
    '  bind_address: "0.0.0.0"', // inside the box; the host side is published on 127.0.0.1 only
    '  port: 8080',
    'search:',
    '  formats: [html, json]',
    '  safe_search: 0',
    '',
  ].join('\n');

/** Idempotent install (first run only); the server itself is started by WSL_RUN. */
const WSL_SETUP = (yml: string) => `set -e
if [ ! -x /opt/sx/bin/python ] || [ ! -f /opt/searxng/requirements.txt ]; then
  apk add -q --no-progress python3 py3-pip git ca-certificates
  rm -rf /opt/searxng /opt/sx
  git clone -q --depth 1 https://github.com/searxng/searxng.git /opt/searxng
  python3 -m venv /opt/sx
  /opt/sx/bin/pip -q install --disable-pip-version-check -r /opt/searxng/requirements.txt
fi
mkdir -p /etc/searxng
[ -f /etc/searxng/settings.yml ] || cat > /etc/searxng/settings.yml <<'YML'
${yml}YML
sed -i 's/^  port: .*/  port: ${SEARCH_PORT}/; s/^  bind_address: .*/  bind_address: "127.0.0.1"/' /etc/searxng/settings.yml
echo installed`;

/**
 * Runs in the foreground of a wsl.exe that zer0bot owns, so it lives exactly as long as the app.
 * (WSL ends background jobs as soon as the wsl.exe that started them exits.)
 */
const WSL_RUN = 'cd /opt/searxng && SEARXNG_SETTINGS_PATH=/etc/searxng/settings.yml exec /opt/sx/bin/python -m searx.webapp >/var/log/searxng.log 2>&1';

function docker(cli: string, args: string[], input?: string): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const c = spawn(cli, args, { windowsHide: true });
    let out = '';
    c.stdout.on('data', (d: Buffer) => (out += d.toString()));
    c.stderr.on('data', (d: Buffer) => (out += d.toString()));
    c.on('error', () => resolve({ code: -1, out: 'not found' }));
    c.on('close', (code) => resolve({ code, out }));
    c.stdin.end(input ?? '');
  });
}

async function healthy(timeoutMs: number): Promise<boolean> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const r = await fetch(`${SEARCH_URL}/healthz`, { signal: AbortSignal.timeout(2000) });
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  return false;
}

export function createSearchEngine(sandboxes: Sandboxes, onStatus: (s: SearchEngineStatus) => void) {
  let status: SearchEngineStatus = { state: 'absent', message: null };
  let pending: Promise<void> | null = null;
  let server: ChildProcess | null = null;
  const set = (s: SearchEngineStatus) => {
    status = s;
    onStatus(s);
  };

  async function startWsl() {
    // First run downloads and installs (~1–2 minutes); later runs only check it's in place.
    const r = await sandboxes.exec(BOX, WSL_SETUP(settingsYml()), { quiet: true, timeoutMs: 900_000 });
    if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').slice(-3).join(' ') || 'Install failed');
    if (server && server.exitCode === null) return;
    server = await sandboxes.daemon(BOX, WSL_RUN);
    server.on('exit', () => (server = null));
  }

  // Docker/Podman: the official image, published on 127.0.0.1 only.
  // shortcut: not exercised on this Windows/WSL machine yet; test on macOS/Linux with Docker before relying on it.
  async function startContainer(cli: 'docker' | 'podman') {
    const inspect = await docker(cli, ['inspect', '-f', '{{.State.Running}}', CONTAINER]);
    if (inspect.code === 0) {
      if (inspect.out.trim() !== 'true') await docker(cli, ['start', CONTAINER]);
      return;
    }
    const run = await docker(cli, ['run', '-d', '--name', CONTAINER, '-p', `127.0.0.1:${SEARCH_PORT}:8080`, 'docker.io/searxng/searxng:latest']);
    if (run.code !== 0) throw new Error(run.out.trim() || 'Could not start the search container');
    // Enable JSON output and drop the public-instance limiter, then restart with that config.
    await docker(cli, ['exec', '-i', CONTAINER, 'sh', '-c', 'cat > /etc/searxng/settings.yml'], settingsYml());
    await docker(cli, ['restart', CONTAINER]);
  }

  /**
   * Makes sure the engine is installed and running. Safe to call often (concurrent calls share one
   * run). Once ready it returns at once; `restart` is for when a search just failed to reach it.
   */
  function ensure(restart = false): Promise<void> {
    if (status.state === 'ready') {
      if (!restart) return Promise.resolve();
      status = { state: 'starting', message: null };
    }
    return (pending ??= (async () => {
      try {
        if (await healthy(1000)) return set({ state: 'ready', message: null });
        const backend = (await sandboxes.status(BOX)).backend;
        if (!backend) return set({ state: 'unavailable', message: 'Needs WSL (Windows) or Docker/Podman to run the private search engine.' });
        set({ state: status.state === 'absent' || status.state === 'error' ? 'installing' : 'starting', message: null });
        if (backend === 'wsl') await startWsl();
        else await startContainer(backend);
        if (!(await healthy(60_000))) {
          // Say why: the engine's own last log lines (also shown in Settings → Tools).
          const tail = backend === 'wsl' ? (await sandboxes.exec(BOX, 'tail -n 4 /var/log/searxng.log; pgrep -af "[s]earx" || echo "(not running)"', { quiet: true }).catch(() => null))?.stdout : null;
          throw new Error(`The search engine did not start in time.${tail ? ` ${tail.trim().replace(/\s+/g, ' ').slice(-400)}` : ''}`);
        }
        set({ state: 'ready', message: null });
      } catch (err) {
        set({ state: 'error', message: err instanceof Error ? err.message : String(err) });
        throw err;
      } finally {
        pending = null;
      }
    })());
  }

  return {
    status: () => status,
    ensure,
    /** Stops the server process zer0bot started (on quit). */
    stop() {
      server?.kill();
      server = null;
    },
    /** Deletes the engine and its box (Settings → Tools → Reinstall). */
    async remove() {
      const backend = (await sandboxes.status(BOX)).backend;
      this.stop();
      if (backend === 'docker' || backend === 'podman') await docker(backend, ['rm', '-f', CONTAINER]);
      else await sandboxes.remove(BOX);
      set({ state: 'absent', message: null });
    },
  };
}

export type SearchEngine = ReturnType<typeof createSearchEngine>;
