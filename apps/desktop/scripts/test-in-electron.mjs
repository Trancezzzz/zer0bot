// better-sqlite3 is compiled for Electron's ABI, so run Vitest with Electron acting as Node.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const electron = require('electron');
const vitest = require.resolve('vitest/package.json').replace('package.json', 'vitest.mjs');
const { status } = spawnSync(electron, [vitest, 'run', ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
});
process.exit(status ?? 1);
