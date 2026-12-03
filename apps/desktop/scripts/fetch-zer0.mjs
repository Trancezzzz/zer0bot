// Puts the zer0 terminal agent in vendor/zer0.mjs for packaging. zer0 lives in its own repository
// (https://github.com/Trancezzzz/zer0cli); this downloads its latest release and checks the SHA-256.
// ZER0_CLI_PATH=<file> uses a local build instead. Offline, an earlier download is kept.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'zer0.mjs');
const BASE = 'https://github.com/Trancezzzz/zer0cli/releases/latest/download';
const version = (file) => /^\/\/ zer0 (\d+\.\d+\.\d+)/m.exec(readFileSync(file, 'utf8').slice(0, 300))?.[1] ?? 'unknown';
mkdirSync(dirname(out), { recursive: true });

if (process.env.ZER0_CLI_PATH) {
  copyFileSync(process.env.ZER0_CLI_PATH, out);
  console.log(`[zer0] using ${process.env.ZER0_CLI_PATH} (zer0 ${version(out)})`);
} else {
  try {
    const get = async (url) => {
      const res = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    };
    const [bytes, sha] = await Promise.all([get(`${BASE}/zer0.mjs`), get(`${BASE}/zer0.mjs.sha256`)]);
    const want = sha.toString('utf8').trim().split(/\s+/)[0].toLowerCase();
    if (createHash('sha256').update(bytes).digest('hex') !== want) throw new Error("the download didn't match its checksum");
    writeFileSync(`${out}.download`, bytes);
    renameSync(`${out}.download`, out);
    console.log(`[zer0] downloaded zer0 ${version(out)}`);
  } catch (err) {
    if (!existsSync(out)) {
      console.error(`[zer0] couldn't download zer0 (${err.message}). Connect to the internet, or set ZER0_CLI_PATH to a local zer0.mjs.`);
      process.exitCode = 1;
    } else console.warn(`[zer0] couldn't download zer0 (${err.message}); keeping zer0 ${version(out)} from an earlier build`);
  }
}
