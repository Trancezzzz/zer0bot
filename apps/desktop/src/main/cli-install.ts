import { execFile } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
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
}

/** Windows launcher: setlocal keeps ELECTRON_RUN_AS_NODE out of the user's own shell. */
export const windowsLauncher = (exe: string, script: string) =>
  ['@echo off', 'setlocal', 'set ELECTRON_RUN_AS_NODE=1', `"${exe}" "${script}" %*`, 'exit /b %ERRORLEVEL%', ''].join('\r\n');

export const unixLauncher = (exe: string, script: string) => {
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  return `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ${q(exe)} ${q(script)} "$@"\n`;
};

export function cliPaths(platform = process.platform, env = process.env) {
  const dir = platform === 'win32' ? join(env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local'), 'zer0bot', 'bin') : join(homedir(), '.local', 'bin');
  return { dir, launcher: join(dir, platform === 'win32' ? 'zer0.cmd' : 'zer0') };
}

const pathHas = (pathVar: string | undefined, dir: string) => (pathVar ?? '').split(delimiter).some((p) => p.replace(/[\\/]+$/, '').toLowerCase() === dir.toLowerCase());

export async function cliStatus(): Promise<CliInstall> {
  const { dir, launcher } = cliPaths();
  return { launcher, installed: existsSync(launcher), onPath: pathHas(process.env['PATH'], dir) || (process.platform === 'win32' && pathHas(await userPathWindows(), dir)) };
}

async function userPathWindows(): Promise<string> {
  const { stdout } = await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', "[Environment]::GetEnvironmentVariable('Path','User')"], { windowsHide: true }).catch(() => ({ stdout: '' }));
  return stdout.trim();
}

export async function installCli(exe: string, script: string): Promise<CliInstall> {
  if (!existsSync(script)) throw new Error(`The zer0 CLI isn't bundled with this build (${script}).`);
  const { dir, launcher } = cliPaths();
  mkdirSync(dir, { recursive: true });
  if (process.platform === 'win32') {
    writeFileSync(launcher, windowsLauncher(exe, script));
    // Add the folder to the user PATH (not the system one: no admin needed).
    if (!pathHas(await userPathWindows(), dir)) {
      const ps = `$d='${dir.replace(/'/g, "''")}'; $p=[Environment]::GetEnvironmentVariable('Path','User'); if (-not $p) { $p='' }; [Environment]::SetEnvironmentVariable('Path', (($p.TrimEnd(';') + ';' + $d).TrimStart(';')), 'User')`;
      await promisify(execFile)('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true });
    }
  } else {
    writeFileSync(launcher, unixLauncher(exe, script));
    chmodSync(launcher, 0o755);
  }
  return cliStatus();
}
