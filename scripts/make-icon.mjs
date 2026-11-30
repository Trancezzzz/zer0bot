// Renders the zer0bot ring icon to PNG without dependencies. Usage: node scripts/make-icon.mjs <out.png> [size]
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const [out = 'apps/desktop/resources/icon.png', sizeArg = '512'] = process.argv.slice(2);
const N = Number(sizeArg);
const BG = [0x0a, 0x0a, 0x0b], ACCENT = [0x00, 0xe5, 0xff];
const c = N / 2, radius = N * 0.27, half = N * 0.055, corner = N * 0.22, inset = N * 0.06;
const clamp = (v) => Math.max(0, Math.min(1, v));

// Signed distance to a rounded square (the tile), for anti-aliased edges.
function tileDist(x, y) {
  const h = c - inset - corner;
  const qx = Math.abs(x - c) - h, qy = Math.abs(y - c) - h;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - corner;
}

const raw = Buffer.alloc(N * (N * 4 + 1));
for (let y = 0; y < N; y++) {
  raw[y * (N * 4 + 1)] = 0; // filter: none
  for (let x = 0; x < N; x++) {
    const px = x + 0.5, py = y + 0.5;
    const tileA = clamp(0.5 - tileDist(px, py));
    const ringA = clamp(0.5 - (Math.abs(Math.hypot(px - c, py - c) - radius) - half));
    const o = y * (N * 4 + 1) + 1 + x * 4;
    for (let k = 0; k < 3; k++) raw[o + k] = Math.round(BG[k] * (1 - ringA) + ACCENT[k] * ringA);
    raw[o + 3] = Math.round(255 * tileA);
  }
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
const crc = (buf) => { let c = ~0; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, sum]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
writeFileSync(out, Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
]));
console.log(`wrote ${out} (${N}x${N})`);
