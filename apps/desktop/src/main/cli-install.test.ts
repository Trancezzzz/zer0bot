import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cliPaths, cliVersion, refreshLauncher, syncCliCopy, unixLauncher, windowsLauncher, withDirFirst } from './cli-install';

describe('zer0 command launchers', () => {
  it('runs the bundled CLI with the app executable in Node mode', () => {
    const win = windowsLauncher('C:\\Program Files\\zer0bot\\zer0bot.exe', 'C:\\Program Files\\zer0bot\\resources\\cli\\zer0.mjs');
    expect(win.split('\r\n')).toEqual([
      '@echo off',
      'where node >nul 2>nul || goto app',
      // Node first (it has console keyboard input), started outside batch mode: no "Terminate batch job (Y/N)?".
      'set "ZER0BOT_EXE=C:\\Program Files\\zer0bot\\zer0bot.exe" & goto #_zer0_# 2>nul || node "C:\\Program Files\\zer0bot\\resources\\cli\\zer0.mjs" %*',
      ':app',
      'setlocal',
      'set "ZER0BOT_EXE=C:\\Program Files\\zer0bot\\zer0bot.exe"',
      'set ELECTRON_RUN_AS_NODE=1',
      '"C:\\Program Files\\zer0bot\\zer0bot.exe" "C:\\Program Files\\zer0bot\\resources\\cli\\zer0.mjs" %*',
      'exit /b %ERRORLEVEL%',
      '',
    ]);
    expect(unixLauncher("/Applications/it's zer0bot.app/Contents/MacOS/zer0bot", '/x/zer0.mjs')).toBe(
      "#!/bin/sh\nexport ZER0BOT_EXE='/Applications/it'\\''s zer0bot.app/Contents/MacOS/zer0bot'\nif command -v node >/dev/null 2>&1; then exec node '/x/zer0.mjs' \"$@\"; fi\nELECTRON_RUN_AS_NODE=1 exec '/Applications/it'\\''s zer0bot.app/Contents/MacOS/zer0bot' '/x/zer0.mjs' \"$@\"\n",
    );
  });

  it('puts its folder first in the user PATH, ahead of npm, keeping %VARIABLES% and dropping a later copy', () => {
    const dir = 'C:\\Users\\a\\AppData\\Local\\zer0bot\\bin';
    expect(withDirFirst('C:\\Users\\a\\AppData\\Roaming\\npm;%USERPROFILE%\\bin', dir)).toBe(`${dir};C:\\Users\\a\\AppData\\Roaming\\npm;%USERPROFILE%\\bin`);
    expect(withDirFirst(`C:\\x;${dir}\\;C:\\y`, dir)).toBe(`${dir};C:\\x;C:\\y`);
    expect(withDirFirst('', dir)).toBe(dir);
  });

  it('installs per user: no admin rights needed', () => {
    expect(cliPaths('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }).launcher).toMatch(/zer0bot[\\/]bin[\\/]zer0\.cmd$/);
    expect(cliPaths('linux', {}).launcher).toMatch(/\.local[\\/]bin[\\/]zer0$/);
  });

  it('keeps the user copy of zer0 up to date from the app, but never downgrades it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0-copy-'));
    const bundled = join(dir, 'bundled.mjs');
    const copy = join(dir, 'user', 'zer0.mjs');
    const build = (v: string) => `#!/usr/bin/env node\n// zer0 ${v}\n`;
    writeFileSync(bundled, build('0.18.0'));
    expect(syncCliCopy(bundled, copy)).toBe(copy);
    expect(cliVersion(copy)).toBe('0.18.0'); // missing: copied
    writeFileSync(copy, build('0.19.0')); // `zer0 update` installed something newer
    syncCliCopy(bundled, copy);
    expect(cliVersion(copy)).toBe('0.19.0'); // not downgraded
    writeFileSync(bundled, build('0.20.0'));
    syncCliCopy(bundled, copy);
    expect(cliVersion(copy)).toBe('0.20.0'); // the app updated: upgraded
    writeFileSync(copy, '#!/usr/bin/env node\nimport x');
    syncCliCopy(bundled, copy);
    expect(cliVersion(copy)).toBe('0.20.0'); // builds without a version stamp count as oldest
  });

  it('repoints an existing launcher at the bundled copy, and leaves a missing one alone', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zer0-launch-'));
    const script = join(dir, 'zer0.mjs');
    writeFileSync(script, '');
    const launcher = join(dir, 'zer0.cmd');
    expect(refreshLauncher('/opt/zer0bot/zer0bot', script, launcher)).toBe(false); // not installed: nothing to do
    writeFileSync(launcher, 'old hand-made launcher');
    expect(refreshLauncher('/opt/zer0bot/zer0bot', script, launcher)).toBe(true);
    expect(readFileSync(launcher, 'utf8')).toContain(script);
    expect(refreshLauncher('/opt/zer0bot/zer0bot', script, launcher)).toBe(false); // already current
  });
});
