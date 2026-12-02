import { describe, expect, it } from 'vitest';
import { cliPaths, unixLauncher, windowsLauncher, withDirFirst } from './cli-install';

describe('zer0 command launchers', () => {
  it('runs the bundled CLI with the app executable in Node mode', () => {
    const win = windowsLauncher('C:\\Program Files\\zer0bot\\zer0bot.exe', 'C:\\Program Files\\zer0bot\\resources\\cli\\zer0.mjs');
    expect(win.split('\r\n')).toEqual([
      '@echo off',
      'setlocal',
      'set ELECTRON_RUN_AS_NODE=1',
      '"C:\\Program Files\\zer0bot\\zer0bot.exe" "C:\\Program Files\\zer0bot\\resources\\cli\\zer0.mjs" %*',
      'exit /b %ERRORLEVEL%',
      '',
    ]);
    expect(unixLauncher("/Applications/it's zer0bot.app/Contents/MacOS/zer0bot", '/x/zer0.mjs')).toBe(
      "#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec '/Applications/it'\\''s zer0bot.app/Contents/MacOS/zer0bot' '/x/zer0.mjs' \"$@\"\n",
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
});
