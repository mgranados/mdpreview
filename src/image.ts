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

// ---- decoding (async — Bun.Image; runs in the prefetch phase only) ----

// Open with Bun.Image and downscale preserving aspect: cap the width (for
// decode) or the longest side (for transcode). Resize is lazy until encoded.
async function openScaled(data: Uint8Array, cap: number, axis: "width" | "long") {
  let im = new (Bun as any).Image(data);
  const meta = await im.metadata();
  const dim = axis === "width" ? meta.width : Math.max(meta.width, meta.height);
  if (dim > cap) {
    const s = cap / dim;
    im = im.resize(Math.max(1, Math.round(meta.width * s)), Math.max(1, Math.round(meta.height * s)));
  }
  return { im, meta };
}

// Decode any Bun.Image-supported format to RGBA, downscaled so the JS
// unfilter stays small. Cached by content hash — the TUI re-renders on every
// resize and must not re-decode each time.
const DECODE_MAX_W = 480;
const pixelCache = new Map<bigint, Pixels | null>();

export async function decodePixels(data: Uint8Array): Promise<Pixels | null> {
  const key = Bun.hash(data) as bigint;
  const hit = pixelCache.get(key);
  if (hit !== undefined) return hit;
  let px: Pixels | null = null;
  try {
    const { im } = await openScaled(data, DECODE_MAX_W, "width");
    // .png() forces the format — toBuffer() otherwise re-encodes to the SOURCE format
    px = unfilterPng(new Uint8Array(await im.png().toBuffer()));
  } catch {
    px = null; // undecodable → caller falls back to the placeholder
  }
  pixelCache.set(key, px);
  return px;
}

// kitty's graphics protocol only accepts PNG payloads — transcode other
// formats to PNG. Longest side capped: terminals display at most
// ~content-width cells of pixels, and re-encoding a full camera photo costs
// hundreds of ms. Cached by content hash for watch/TUI re-renders.
const TRANSCODE_MAX = 1600;
const pngCache = new Map<bigint, Uint8Array | null>();

export async function toPng(data: Uint8Array): Promise<Uint8Array | null> {
  const key = Bun.hash(data) as bigint;
  const hit = pngCache.get(key);
  if (hit !== undefined) return hit;
  let out: Uint8Array | null = null;
  try {
    const { im, meta } = await openScaled(data, TRANSCODE_MAX, "long");
    if (meta.format === "png") return data; // pass through, skip the cache
    out = new Uint8Array(await im.png().toBuffer());
  } catch {
    out = null;
  }
  pngCache.set(key, out);
  return out;
}

// Minimal decoder for the one PNG shape Bun.Image emits: 8-bit RGB/RGBA,
// non-interlaced. IDAT is inflated with node:zlib, then spec filters 0–4
// are undone per row.
function unfilterPng(png: Uint8Array): Pixels {
  const dv = new DataView(png.buffer, png.byteOffset);
  let off = 8;
  let w = 0, h = 0, channels = 4;
  const idat: Buffer[] = [];
  while (off < png.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(...png.slice(off + 4, off + 8));
    if (type === "IHDR") {
      w = dv.getUint32(off + 8);
      h = dv.getUint32(off + 12);
      const depth = png[off + 16], color = png[off + 17];
      if (depth !== 8 || (color !== 6 && color !== 2)) throw new Error(`unexpected PNG shape: depth ${depth} color ${color}`);
      channels = color === 6 ? 4 : 3;
    }
    if (type === "IDAT") idat.push(Buffer.from(png.slice(off + 8, off + 8 + len)));
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * channels;
  const flat = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)]!;
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = flat.subarray(y * stride);
    const prev = y > 0 ? flat.subarray((y - 1) * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[i - channels]! : 0; // left
      const b = prev ? prev[i]! : 0; // up
      const c = i >= channels && prev ? prev[i - channels]! : 0; // up-left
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
  // normalize to RGBA
  const rgba = new Uint8Array(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    rgba[p * 4] = flat[p * channels]!;
    rgba[p * 4 + 1] = flat[p * channels + 1]!;
    rgba[p * 4 + 2] = flat[p * channels + 2]!;
    rgba[p * 4 + 3] = channels === 4 ? flat[p * channels + 3]! : 255;
  }
  return { rgba, w, h };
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
