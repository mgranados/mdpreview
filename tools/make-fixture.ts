// Generates test/fixtures/gradient.png — a deterministic 240×120 RGB gradient —
// using only stdlib (node:zlib deflate + hand-rolled CRC32). Run once; commit the PNG.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 240;
const H = 120;

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const ihdr = new Uint8Array(13);
new DataView(ihdr.buffer).setUint32(0, W);
new DataView(ihdr.buffer).setUint32(4, H);
ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit, truecolor RGB

// scanlines: filter byte 0 + RGB gradient with a white diagonal stripe
const raw = new Uint8Array(H * (1 + W * 3));
for (let y = 0; y < H; y++) {
  const row = y * (1 + W * 3);
  raw[row] = 0;
  for (let x = 0; x < W; x++) {
    const o = row + 1 + x * 3;
    const stripe = Math.abs(((x + y) % 60) - 30) < 4;
    raw[o] = stripe ? 255 : Math.round((x / (W - 1)) * 255);
    raw[o + 1] = stripe ? 255 : Math.round((y / (H - 1)) * 255);
    raw[o + 2] = stripe ? 255 : 180;
  }
}

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", new Uint8Array(deflateSync(raw))),
  chunk("IEND", new Uint8Array(0)),
]);

const dir = join(import.meta.dirname, "..", "test", "fixtures");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "gradient.png"), png);
console.log(`wrote test/fixtures/gradient.png (${png.length} bytes, ${W}x${H})`);
