import { BrowserWindow, session } from 'electron';
import type { Tool } from '@zer0bot/tools';

const PARTITION = 'zer0bot-code-runner';
const TIMEOUT_MS = 10_000;
let sessionReady = false;

/** A session where every network request is cancelled and every permission denied. */
function lockedSession() {
  const ses = session.fromPartition(PARTITION, { cache: false });
  if (!sessionReady) {
    ses.webRequest.onBeforeRequest((details, cb) => cb({ cancel: !details.url.startsWith('about:') && !details.url.startsWith('data:') }));
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    sessionReady = true;
  }
  return ses;
}

/**
 * Runs untrusted JavaScript in a throwaway, sandboxed Chromium renderer: no Node, no network,
 * no permissions, no preload. A hard timeout destroys the renderer, so infinite loops can't hang us.
 */
export async function runJavaScript(code: string, timeoutMs = TIMEOUT_MS): Promise<{ ok: boolean; output: string }> {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: true, session: lockedSession(), spellcheck: false, disableBlinkFeatures: 'Auxclick' },
  });
  try {
    await win.loadURL('about:blank');
    const wrapped = `(async () => {
      const out = [];
      const fmt = (a) => a.map((x) => (typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(' ');
      console.log = (...a) => out.push(fmt(a));
      console.info = console.log;
      console.warn = (...a) => out.push('[warn] ' + fmt(a));
      console.error = (...a) => out.push('[error] ' + fmt(a));
      try {
        const result = await (async () => {\n${code}\n})();
        if (result !== undefined) out.push('=> ' + fmt([result]));
        return { ok: true, output: out.join('\\n') };
      } catch (e) {
        out.push('[exception] ' + (e && e.stack ? e.stack : String(e)));
        return { ok: false, output: out.join('\\n') };
      }
    })()`;
    const timeout = new Promise<{ ok: boolean; output: string }>((resolve) =>
      setTimeout(() => resolve({ ok: false, output: `Stopped after ${timeoutMs / 1000}s (time limit).` }), timeoutMs),
    );
    const res = await Promise.race([win.webContents.executeJavaScript(wrapped, true) as Promise<{ ok: boolean; output: string }>, timeout]);
    return { ok: res.ok, output: res.output.slice(0, 20_000) || '(no output)' };
  } finally {
    win.destroy(); // also kills a runaway loop
  }
}

export const codeRunner: Tool<{ code: string }> = {
  name: 'code_runner',
  title: 'Run JavaScript',
  risk: 'execute',
  description:
    'Run JavaScript in an isolated sandbox (no files, no network, 10 s limit). Use console.log() to print, or `return` a value. Good for calculations, data wrangling and checking code.',
  parameters: { type: 'object', properties: { code: { type: 'string', description: 'JavaScript to run (async/await allowed)' } }, required: ['code'] },
  async run({ code }) {
    const r = await runJavaScript(String(code));
    return { content: r.output, isError: !r.ok };
  },
};
