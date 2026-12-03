import { execFile } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { promisify } from 'node:util';

/**
 * Puts a `zer0` command on the user's PATH that runs the bundled CLI with this app's own
 * executable in Node mode (like VS Code's `code`), so no separate Node.js install is needed.
 */
export interface CliInstall {
  /** Where the launcher lives (it exists when installed). */
  launcher: string;
  installed: boolean;
  /** The launcher's folder is on PATH (a new terminal may be needed to see it). */
  onPath: boolean;
  /** Another `zer0` that a new terminal would run instead (e.g. an old npm package). */
  shadowedBy: string | null;
}

/**
 * Node.js first: the interactive app needs console keyboard input, which this windowed app's runtime
 * lacks on Windows. Without Node, zer0bot's runtime still runs one-off tasks. ZER0BOT_EXE tells zer0
 * where zer0bot is, for its local-model helper.
 * The Node line leaves batch mode before zer0 starts (goto to a missing label ends the script, and the
 * rest of the line still runs), so Ctrl+C never brings up cmd's "Terminate batch job (Y/N)?".
 * The fallback keeps setlocal so ELECTRON_RUN_AS_NODE stays out of the user's own shell.
 */
export const windowsLauncher = (exe: string, script: string) =>
  [
    '@echo off',
    'where node >nul 2>nul || goto app',
    `set "ZER0BOT_EXE=${exe}" & goto #_zer0_# 2>nul || node "${script}" %*`,
    ':app',
    'setlocal',
    `set "ZER0BOT_EXE=${exe}"`,
    'set ELECTRON_RUN_AS_NODE=1',
    `"${exe}" "${script}" %*`,
    'exit /b %ERRORLEVEL%',
    '',
  ].join('\r\n');

export const unixLauncher = (exe: string, script: string) => {
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  return `#!/bin/sh\nexport ZER0BOT_EXE=${q(exe)}\nif command -v node >/dev/null 2>&1; then exec node ${q(script)} "$@"; fi\nELECTRON_RUN_AS_NODE=1 exec ${q(exe)} ${q(script)} "$@"\n`;
};

export function cliPaths(platform = process.platform, env = process.env) {
  const dir = platform === 'win32' ? join(env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), 'zer0bot', 'bin') : join(homedir(), '.local', 'bin');
  // The copy of zer0 the command runs (also where install.ps1 / install.sh and `zer0 update` put it).
  const script = platform === 'win32' ? join(dir, 'zer0.mjs') : join(env['XDG_DATA_HOME'] || join(homedir(), '.local', 'share'), 'zer0', 'zer0.mjs');
  return { dir, launcher: join(dir, platform === 'win32' ? 'zer0.cmd' : 'zer0'), script };
}

/** The version stamped on a zer0.mjs build's first lines ("// zer0 1.2.3"), or null (older builds). */
export function cliVersion(file: string): string | null {
  try {
    return /^\/\/ zer0 (\d+\.\d+\.\d+)/m.exec(readFileSync(file, 'utf8').slice(0, 300))?.[1] ?? null;
  } catch {
    return null;
  }
}
const newer = (a: string | null, b: string | null) => {
  if (!a) return false;
  if (!b) return true;
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if (x![i] !== y![i]) return x![i]! > y![i]!;
  return false;
};

/**
 * The `zer0` command runs one user-owned copy, which `zer0 update` can replace. The app's bundled copy
 * replaces it only when newer, so an app that hasn't updated yet never downgrades zer0. Returns the copy.
 */
export function syncCliCopy(bundled: string, copy = cliPaths().script): string {
  if (!existsSync(bundled)) return copy;
  if (!existsSync(copy) || newer(cliVersion(bundled), cliVersion(copy))) {
    mkdirSync(dirname(copy), { recursive: true });
    copyFileSync(bundled, copy);
  }
  return copy;
}

const pathHas = (pathVar: string | undefined, dir: string) => (pathVar ?? '').split(delimiter).some((p) => p.replace(/[\\/]+$/, '').toLowerCase() === dir.toLowerCase());

export async function cliStatus(): Promise<CliInstall> {
  const { dir, launcher } = cliPaths();
  const first = await firstOnPath();
  return {
    launcher,
    installed: existsSync(launcher),
    onPath: pathHas(process.env['PATH'], dir) || (process.platform === 'win32' && pathHas(await userPathWindows(), dir)),
    shadowedBy: first && existsSync(launcher) && !samePath(first, launcher) ? first : null,
  };
}

const samePath = (a: string, b: string) => a.replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
const run = (cmd: string, args: string[]) =>
  promisify(execFile)(cmd, args, { windowsHide: true }).then(
    (r) => r.stdout.trim(),
    () => '',
  );

/** The user PATH exactly as stored, with %VARIABLES% left unexpanded. */
async function userPathWindows(): Promise<string> {
  return run('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    "(Get-Item 'HKCU:\\Environment').GetValue('Path', '', 'DoNotExpandEnvironmentNames')",
  ]);
}

/** Which `zer0` a new terminal would run (fresh PATH, not this app's possibly stale copy). */
async function firstOnPath(): Promise<string | null> {
  const out =
    process.platform === 'win32'
      ? await run('powershell.exe', [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User'); (Get-Command zer0 -All -ErrorAction SilentlyContinue | Select-Object -First 1).Source",
        ])
      : await run('sh', ['-lc', 'command -v zer0']);
  return out.split(/\r?\n/)[0]?.trim() || null;
}

/** The user PATH with `dir` first (moved there if it was further back), so this zer0 wins. */
export function withDirFirst(userPath: string, dir: string): string {
  const rest = userPath.split(';').filter((p) => p && !samePath(p.replace(/[\\/]+$/, ''), dir));
  return [dir, ...rest].join(';');
}

export async function installCli(exe: string, script: string): Promise<CliInstall> {
  if (!existsSync(script)) throw new Error(`The zer0 CLI isn't bundled with this build (${script}).`);
  const { dir, launcher } = cliPaths();
  mkdirSync(dir, { recursive: true });
  if (process.platform === 'win32') {
    writeFileSync(launcher, windowsLauncher(exe, script));
    // First in the user PATH (not the system one: no admin needed), ahead of e.g. npm's global folder.
    const current = await userPathWindows();
    const next = withDirFirst(current, dir);
    if (next !== current) {
      // Written as REG_EXPAND_SZ so entries like %USERPROFILE%\bin keep working; setting (and
      // clearing) a dummy variable makes Windows tell running programs that the environment changed.
      const ps = [
        `Set-ItemProperty -Path 'HKCU:\\Environment' -Name Path -Type ExpandString -Value '${next.replace(/'/g, "''")}'`,
        "[Environment]::SetEnvironmentVariable('ZER0BOT_PATH_REFRESH', '1', 'User')",
        "[Environment]::SetEnvironmentVariable('ZER0BOT_PATH_REFRESH', $null, 'User')",
      ].join('; ');
      await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
    }
  } else {
    writeFileSync(launcher, unixLauncher(exe, script));
    chmodSync(launcher, 0o755);
  }
  return cliStatus();
}

/**
 * Keeps an installed `zer0` command pointing at this app's bundled copy, so it updates with the app
 * (e.g. after a hand-installed copy, or a move). Only rewrites a launcher that already exists, and
 * never touches PATH. Returns true when it changed the launcher.
 */
export function refreshLauncher(exe: string, script: string, launcher = cliPaths().launcher): boolean {
  if (!existsSync(launcher) || !existsSync(script)) return false;
  const want = process.platform === 'win32' ? windowsLauncher(exe, script) : unixLauncher(exe, script);
  if (readFileSync(launcher, 'utf8') === want) return false;
  writeFileSync(launcher, want);
  if (process.platform !== 'win32') chmodSync(launcher, 0o755);
  return true;
}
