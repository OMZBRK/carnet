// Génère les icônes de Carnet (PNG pour l'application web, ICO pour les raccourcis Windows), sans dépendance.
// Usage : node scripts/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(OUT, { recursive: true });

// Carré noir aux coins arrondis, avec un « C » blanc (anticrénelage par suréchantillonnage 4×4).
function draw(size, { padding = 0 } = {}) {
  const px = Buffer.alloc(size * size * 4);
  const ss = 4;
  const inset = padding * size;
  const box = size - 2 * inset;
  const radius = box * 0.24;
  const cx = size / 2;
  const cy = size / 2;
  const rOut = box * 0.3;
  const rIn = box * 0.19;
  const gap = (48 * Math.PI) / 180;
  const capR = (rOut - rIn) / 2;
  const capMid = (rOut + rIn) / 2;
  const caps = [-gap, gap].map((a) => [cx + capMid * Math.cos(a), cy + capMid * Math.sin(a)]);

  const inRounded = (x, y) => {
    const lx = x - inset;
    const ly = y - inset;
    if (lx < 0 || ly < 0 || lx > box || ly > box) return false;
    const qx = Math.min(lx, box - lx);
    const qy = Math.min(ly, box - ly);
    if (qx >= radius || qy >= radius) return true;
    return (radius - qx) ** 2 + (radius - qy) ** 2 <= radius * radius;
  };
  const inC = (x, y) => {
    const dx = x - cx;
    const dy = y - cy;
    const d = Math.hypot(dx, dy);
    if (d >= rIn && d <= rOut && Math.abs(Math.atan2(dy, dx)) >= gap) return true;
    return caps.some(([px2, py2]) => Math.hypot(x - px2, y - py2) <= capR);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bg = 0;
      let fg = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const fx = x + (sx + 0.5) / ss;
          const fy = y + (sy + 0.5) / ss;
          if (inRounded(fx, fy)) {
            bg++;
            if (inC(fx, fy)) fg++;
          }
        }
      }
      const n = ss * ss;
      const alpha = bg / n;
      const white = bg ? fg / bg : 0;
      const v = Math.round(10 + (255 - 10) * white);
      const i = (y * size + x) * 4;
      px[i] = v;
      px[i + 1] = v;
      px[i + 2] = v;
      px[i + 3] = Math.round(alpha * 255);
    }
  }
  return px;
}

function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + 16 * images.length;
  const entries = images.map(({ size, data }) => {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += data.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
}

for (const size of [192, 512]) writeFileSync(join(OUT, `icon-${size}.png`), png(size, draw(size)));
// Icône « maskable » : marge de sécurité pour les formes imposées par le système.
writeFileSync(join(OUT, 'icon-maskable-512.png'), png(512, draw(512, { padding: 0.1 })));
writeFileSync(
  join(OUT, 'carnet.ico'),
  ico([16, 24, 32, 48, 64, 256].map((size) => ({ size, data: png(size, draw(size)) }))),
);
console.log('Icônes générées dans', OUT);
