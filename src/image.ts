import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import type { Block, Inline } from "./types.ts";

// Image DATA lives here: sniffing, decoding, transcoding, and the pixel
// protocol escapes. Rendering pixels as cells is cellart.ts's job. The pixel
// protocols accept the ORIGINAL file bytes base64'd — kitty demands PNG,
// which is why toPng exists beside kittyImageEscape.

export interface Pixels {
  rgba: Uint8Array; // w*h*4, straight alpha
  w: number;
  h: number;
}

export interface LoadedImage {
  data: Uint8Array;
  format: "png" | "jpeg" | "gif" | "webp" | "unknown";
  pxW: number | null;
  pxH: number | null;
  // present only when the render mode needs cell art (decoded in the async
  // prefetch phase — layout is synchronous and can only resample)
  pixels?: Pixels | null;
}

export function sniffImage(data: Uint8Array): LoadedImage {
  const u32 = (o: number) => ((data[o]! << 24) | (data[o + 1]! << 16) | (data[o + 2]! << 8) | data[o + 3]!) >>> 0;

  if (data.length > 24 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return { data, format: "png", pxW: u32(16), pxH: u32(20) };
  }
  if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8) {
    let o = 2;
    while (o + 9 < data.length) {
      if (data[o] !== 0xff) {
        o++;
        continue;
      }
      const m = data[o + 1]!;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { data, format: "jpeg", pxH: (data[o + 5]! << 8) | data[o + 6]!, pxW: (data[o + 7]! << 8) | data[o + 8]! };
      }
      if ((m >= 0xd0 && m <= 0xd9) || m === 0x01) o += 2;
      else o += 2 + ((data[o + 2]! << 8) | data[o + 3]!);
    }
    return { data, format: "jpeg", pxW: null, pxH: null };
  }
  if (data.length > 10 && data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x38) {
    return { data, format: "gif", pxW: data[6]! | (data[7]! << 8), pxH: data[8]! | (data[9]! << 8) };
  }
  if (
    data.length > 12 &&
    data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46 &&
    data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50
  ) {
    return { data, format: "webp", pxW: null, pxH: null };
  }
  return { data, format: "unknown", pxW: null, pxH: null };
}

// Cells the image should span horizontally: ~9px per cell, capped at the
// content width — the terminal preserves aspect for the vertical extent.
const CELL_PX = 9;

export function imageCols(img: LoadedImage, availWidth: number): number {
  const natural = img.pxW ? Math.round(img.pxW / CELL_PX) : 40;
  return Math.max(4, Math.min(availWidth, natural));
}

// kitty graphics protocol: a=T transmit+display, f=100 PNG bytes, q=2 quiet
// (no ack written back into the stream), c=<cols> sizes by cells preserving
// aspect. Base64 payload chunked ≤4096 with m=1 continuations.
export function kittyImageEscape(data: Uint8Array, cols: number): string {
  const b64 = Buffer.from(data).toString("base64");
  const chunks: string[] = [];
  for (let i = 0; i < b64.length; i += 4096) chunks.push(b64.slice(i, i + 4096));
  return chunks
    .map((c, idx) => {
      const last = idx === chunks.length - 1;
      const ctrl = idx === 0 ? `a=T,q=2,f=100,c=${cols}${last ? "" : ",m=1"}` : `m=${last ? 0 : 1}`;
      return `\x1b_G${ctrl};${c}\x1b\\`;
    })
    .join("");
}

// iTerm2 inline images: any format the terminal decodes, one OSC 1337.
export function itermImageEscape(data: Uint8Array, cols: number): string {
  const b64 = Buffer.from(data).toString("base64");
  return `\x1b]1337;File=inline=1;size=${data.length};width=${cols};preserveAspectRatio=1:${b64}\x07`;
}

// ---- decoding (async; runs in the prefetch phase only) ----
//
// PNG is decoded here in pure JS (node:zlib inflate + spec unfilter), so the
// cell-art mode needs no native image library. Other formats (JPEG, WebP,
// GIF) are only decodable when an optional transcoder is present — under Bun,
// Bun.Image is picked up automatically; under Node they degrade to the
// placeholder in ascii mode and to a PNG-only kitty payload.

type Transcoder = (data: Uint8Array, maxLong: number) => Promise<Uint8Array | null>;

// Bun ≥ 1.3.14 ships Bun.Image; feature-detect it so the same code runs on Node.
function bunTranscoder(): Transcoder | null {
  const Img = (globalThis as any).Bun?.Image;
  if (typeof Img !== "function") return null;
  return async (data, maxLong) => {
    let im = new Img(data);
    const meta = await im.metadata();
    const long = Math.max(meta.width, meta.height);
    if (long > maxLong) {
      const s = maxLong / long;
      im = im.resize(Math.max(1, Math.round(meta.width * s)), Math.max(1, Math.round(meta.height * s)));
    }
    // .png() forces the format — toBuffer() otherwise re-encodes to the SOURCE format
    return new Uint8Array(await im.png().toBuffer());
  };
}

let transcoder: Transcoder | null | undefined;
export function canTranscode(): boolean {
  if (transcoder === undefined) transcoder = bunTranscoder();
  return transcoder !== null;
}

// Content hash for the decode caches — the TUI re-renders on every resize
// and must not re-decode each time.
const contentKey = (data: Uint8Array) => createHash("sha1").update(data).digest("base64");

// Decode to RGBA, downscaled so the cell-art pass stays small.
const DECODE_MAX_W = 480;
const pixelCache = new Map<string, Pixels | null>();

export async function decodePixels(data: Uint8Array): Promise<Pixels | null> {
  const key = contentKey(data);
  const hit = pixelCache.get(key);
  if (hit !== undefined) return hit;
  let px: Pixels | null = null;
  try {
    const png = sniffImage(data).format === "png" ? data : await toPng(data);
    if (png) px = downscale(decodePng(png), DECODE_MAX_W);
  } catch {
    px = null; // undecodable → caller falls back to the placeholder
  }
  pixelCache.set(key, px);
  return px;
}

// kitty's graphics protocol only accepts PNG payloads — transcode other
// formats to PNG when a transcoder is available. Longest side capped:
// terminals display at most ~content-width cells of pixels, and re-encoding a
// full camera photo costs hundreds of ms. Cached by content hash.
const TRANSCODE_MAX = 1600;
const pngCache = new Map<string, Uint8Array | null>();

export async function toPng(data: Uint8Array): Promise<Uint8Array | null> {
  if (sniffImage(data).format === "png") return data; // pass through, skip the cache
  if (!canTranscode()) return null;
  const key = contentKey(data);
  const hit = pngCache.get(key);
  if (hit !== undefined) return hit;
  let out: Uint8Array | null = null;
  try {
    out = await transcoder!(data, TRANSCODE_MAX);
  } catch {
    out = null;
  }
  pngCache.set(key, out);
  return out;
}

// Box-filter downscale by an integer factor so width ≤ maxW. Integer factors
// keep it a plain average — good enough for sextant cell art.
export function downscale(px: Pixels, maxW: number): Pixels {
  const f = Math.ceil(px.w / maxW);
  if (f <= 1) return px;
  const w = Math.floor(px.w / f), h = Math.floor(px.h / f);
  const rgba = new Uint8Array(w * h * 4);
  const n = f * f;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < f; dy++) {
        let i = ((y * f + dy) * px.w + x * f) * 4;
        for (let dx = 0; dx < f; dx++, i += 4) {
          r += px.rgba[i]!;
          g += px.rgba[i + 1]!;
          b += px.rgba[i + 2]!;
          a += px.rgba[i + 3]!;
        }
      }
      const o = (y * w + x) * 4;
      rgba[o] = Math.round(r / n);
      rgba[o + 1] = Math.round(g / n);
      rgba[o + 2] = Math.round(b / n);
      rgba[o + 3] = Math.round(a / n);
    }
  }
  return { rgba, w, h };
}

// PNG decoder: every color type (gray, RGB, palette, gray+alpha, RGBA) at
// bit depths 1–16, tRNS transparency, non-interlaced only (Adam7 throws →
// placeholder). IDAT is inflated with node:zlib, then spec filters 0–4 are
// undone per row and samples normalized to 8-bit RGBA.
export function decodePng(png: Uint8Array): Pixels {
  const dv = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let off = 8;
  let w = 0, h = 0, depth = 8, color = 6, interlace = 0;
  let palette: Uint8Array | null = null;
  let trns: Uint8Array | null = null;
  const idat: Buffer[] = [];
  while (off + 8 <= png.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(png[off + 4]!, png[off + 5]!, png[off + 6]!, png[off + 7]!);
    const body = png.subarray(off + 8, off + 8 + len);
    if (type === "IHDR") {
      w = dv.getUint32(off + 8);
      h = dv.getUint32(off + 12);
      depth = png[off + 16]!;
      color = png[off + 17]!;
      interlace = png[off + 20]!;
    } else if (type === "PLTE") palette = body;
    else if (type === "tRNS") trns = body;
    else if (type === "IDAT") idat.push(Buffer.from(body));
    else if (type === "IEND") break;
    off += 12 + len;
  }
  if (!w || !h) throw new Error("PNG without IHDR");
  if (interlace) throw new Error("interlaced PNG not supported");
  const channels = color === 0 ? 1 : color === 2 ? 3 : color === 3 ? 1 : color === 4 ? 2 : 4;
  const bpp = Math.max(1, (channels * depth) >> 3); // filter byte distance
  const stride = Math.ceil((w * channels * depth) / 8);
  const raw = inflateSync(Buffer.concat(idat));
  if (raw.length < h * (stride + 1)) throw new Error("truncated PNG data");
  const flat = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = flat.subarray(y * stride);
    const prev = y > 0 ? flat.subarray((y - 1) * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? out[i - bpp]! : 0; // left
      const b = prev ? prev[i]! : 0; // up
      const c = i >= bpp && prev ? prev[i - bpp]! : 0; // up-left
      let v = row[i]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[i] = v & 0xff;
    }
  }
  // sample reader: 8-bit as-is, 16-bit high byte, sub-byte scaled to 0–255
  // (palette indices are left raw)
  const maxv = (1 << depth) - 1;
  const sample = (row: Uint8Array, idx: number, scale: boolean): number => {
    if (depth === 8) return row[idx]!;
    if (depth === 16) return row[idx * 2]!;
    const bit = idx * depth;
    const v = (row[bit >> 3]! >> (8 - depth - (bit & 7))) & maxv;
    return scale ? Math.round((v * 255) / maxv) : v;
  };
  // tRNS: single transparent color for gray/RGB, per-index alpha for palette
  const trKey = trns && color === 0 ? [dv16(trns, 0)] : trns && color === 2 ? [dv16(trns, 0), dv16(trns, 2), dv16(trns, 4)] : null;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const row = flat.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      if (color === 3) {
        const i = sample(row, x, false);
        rgba[o] = palette?.[i * 3] ?? 0;
        rgba[o + 1] = palette?.[i * 3 + 1] ?? 0;
        rgba[o + 2] = palette?.[i * 3 + 2] ?? 0;
        rgba[o + 3] = trns && i < trns.length ? trns[i]! : 255;
      } else if (color === 0 || color === 4) {
        const g = sample(row, x * channels, true);
        rgba[o] = rgba[o + 1] = rgba[o + 2] = g;
        rgba[o + 3] = color === 4 ? sample(row, x * channels + 1, true) : trKey && rawSample(row, x, depth) === trKey[0] ? 0 : 255;
      } else {
        rgba[o] = sample(row, x * channels, true);
        rgba[o + 1] = sample(row, x * channels + 1, true);
        rgba[o + 2] = sample(row, x * channels + 2, true);
        rgba[o + 3] =
          color === 6
            ? sample(row, x * channels + 3, true)
            : trKey &&
                rawSample(row, x * 3, depth) === trKey[0] &&
                rawSample(row, x * 3 + 1, depth) === trKey[1] &&
                rawSample(row, x * 3 + 2, depth) === trKey[2]
              ? 0
              : 255;
      }
    }
  }
  return { rgba, w, h };
}

const dv16 = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!;
// unscaled sample value, for comparing against a tRNS color key
function rawSample(row: Uint8Array, idx: number, depth: number): number {
  if (depth === 8) return row[idx]!;
  if (depth === 16) return (row[idx * 2]! << 8) | row[idx * 2 + 1]!;
  const bit = idx * depth;
  return (row[bit >> 3]! >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
}

// Per-mode async preparation: "ascii" needs decoded pixels, "kitty" accepts
// only PNG payloads — the mode→payload rules live here, beside the escapes.
export async function prepareImage(li: LoadedImage, mode: string | undefined): Promise<LoadedImage> {
  if (mode === "ascii") li.pixels = await decodePixels(li.data);
  if (mode === "kitty" && li.format !== "png") {
    const png = await toPng(li.data);
    if (png) return sniffImage(png);
  }
  return li;
}

export function collectImageSrcs(blocks: Block[]): string[] {
  const out = new Set<string>();
  const walkInlines = (inlines: Inline[]) => {
    for (const n of inlines) {
      if (n.type === "image") out.add(n.src);
      else if ("children" in n) walkInlines(n.children);
    }
  };
  const walkBlocks = (bs: Block[]) => {
    for (const b of bs) {
      if (b.type === "paragraph" || b.type === "heading") walkInlines(b.children);
      else if (b.type === "blockquote") walkBlocks(b.blocks);
      else if (b.type === "list") for (const it of b.items) walkBlocks(it.blocks);
      else if (b.type === "table") {
        for (const c of b.header) walkInlines(c);
        for (const r of b.rows) for (const c of r) walkInlines(c);
      }
    }
  };
  walkBlocks(blocks);
  return [...out];
}
