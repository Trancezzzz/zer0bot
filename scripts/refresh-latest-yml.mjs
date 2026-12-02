// After an installer is signed (its bytes change), point electron-updater's latest.yml at the new
// file: sha512 (base64) and size, for the top-level entry and the matching files[] entry.
// Usage: node scripts/refresh-latest-yml.mjs <latest.yml> <installer.exe>   |   --self-test
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import assert from 'node:assert/strict';

export function refresh(yml, name, bytes) {
  const sha512 = createHash('sha512').update(bytes).digest('base64');
  const lines = yml.split(/\r?\n/);
  let inEntry = false; // inside the files[] item (or top level) that describes this installer
  const out = lines.map((line) => {
    const url = /^\s*-\s*url:\s*(.+)$/.exec(line);
    if (url) inEntry = url[1].trim() === name;
    else if (/^path:\s*/.test(line)) inEntry = line.replace(/^path:\s*/, '').trim() === name;
    if (inEntry && /^\s*sha512:/.test(line)) return line.replace(/sha512:.*/, `sha512: ${sha512}`);
    if (inEntry && /^\s*size:/.test(line)) return line.replace(/size:.*/, `size: ${bytes.length}`);
    return line;
  });
  return out.join('\n');
}

if (process.argv[2] === '--self-test') {
  const yml = 'version: 1.0.0\nfiles:\n  - url: a.exe\n    sha512: OLD\n    size: 1\n  - url: other.zip\n    sha512: KEEP\n    size: 9\npath: a.exe\nsha512: OLD\nreleaseDate: x';
  const r = refresh(yml, 'a.exe', Buffer.from('signed'));
  const expected = createHash('sha512').update('signed').digest('base64');
  assert.equal(r.match(new RegExp(expected.replace(/[+/=]/g, '\\$&'), 'g')).length, 2);
  assert.match(r, /size: 6/);
  assert.match(r, /sha512: KEEP\n {4}size: 9/);
  console.log('ok');
} else {
  const [ymlPath, exePath] = process.argv.slice(2);
  writeFileSync(ymlPath, refresh(readFileSync(ymlPath, 'utf8'), basename(exePath), readFileSync(exePath)));
  console.log(`updated ${ymlPath} for ${basename(exePath)}`);
}
