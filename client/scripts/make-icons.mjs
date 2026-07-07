// Generates simple placeholder PWA icons (purple rounded square + white "drop"
// dot and tray) without any image dependencies. Run: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
mkdirSync(outDir, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function makeIcon(size) {
  const bg = [0x6c, 0x5c, 0xe7]; // accent purple
  const fg = [0xff, 0xff, 0xff];
  const px = new Uint8Array(size * size * 4);
  const radius = size * 0.22;

  const cx = size / 2;
  const dropR = size * 0.16;
  const dropCy = size * 0.42;
  const trayY0 = size * 0.66;
  const trayY1 = size * 0.74;
  const trayX0 = size * 0.26;
  const trayX1 = size * 0.74;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      // rounded-rect background
      const dx = Math.max(radius - x, x - (size - 1 - radius), 0);
      const dy = Math.max(radius - y, y - (size - 1 - radius), 0);
      const inBg = dx * dx + dy * dy <= radius * radius;
      if (!inBg) continue; // transparent corner
      let [r, g, b] = bg;
      const inDrop = (x - cx) ** 2 + (y - dropCy) ** 2 <= dropR * dropR;
      const inStem = Math.abs(x - cx) <= size * 0.035 && y > dropCy && y < trayY0 - size * 0.03;
      const inTray = x >= trayX0 && x <= trayX1 && y >= trayY0 && y <= trayY1;
      if (inDrop || inStem || inTray) [r, g, b] = fg;
      px[i] = r;
      px[i + 1] = g;
      px[i + 2] = b;
      px[i + 3] = 255;
    }
  }

  // raw scanlines with filter byte 0
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(px.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [192, 512]) {
  writeFileSync(join(outDir, `pwa-${size}.png`), makeIcon(size));
  console.log(`wrote public/pwa-${size}.png`);
}
