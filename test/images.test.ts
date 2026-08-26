import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";
import { type Pixels, canTranscode, collectImageSrcs, decodePixels, decodePng, downscale, imageCols, itermImageEscape, kittyImageEscape, sniffImage, toPng } from "../src/image.ts";
import { cellArtLines } from "../src/cellart.ts";
import { detectImageMode } from "../src/term.ts";
import { render } from "../src/render/ansi.ts";
import { parseDocument } from "../src/parse.ts";

const png = new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", "gradient.png")));
const loader = (src: string) => (src === "gradient.png" ? sniffImage(png) : null);
const base = { width: 60, color: false, hyperlinks: false };

describe("image sniffing", () => {
  test("png dimensions", () => {
    const li = sniffImage(png);
    expect(li.format).toBe("png");
    expect(li.pxW).toBe(240);
    expect(li.pxH).toBe(120);
  });

  test("jpeg dimensions from SOF marker", () => {
    // minimal JPEG prefix: SOI, APP0 stub, SOF0 with 320x200
    const j = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
      0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0xc8, 0x01, 0x40, 0x01, 0x00, 0x00, 0x00,
    ]);
    const li = sniffImage(j);
    expect(li.format).toBe("jpeg");
    expect(li.pxW).toBe(320);
    expect(li.pxH).toBe(200);
  });

  test("gif dimensions", () => {
    const g = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x10, 0x00, 0x08, 0x00, 0x00]);
    const li = sniffImage(g);
    expect(li.format).toBe("gif");
    expect(li.pxW).toBe(16);
    expect(li.pxH).toBe(8);
  });

  test("unknown bytes", () => {
    expect(sniffImage(new Uint8Array([1, 2, 3, 4])).format).toBe("unknown");
  });
});

describe("sizing and detection", () => {
  test("cols from pixel width, capped at content width", () => {
    const li = sniffImage(png); // 240px → ~27 cols
    expect(imageCols(li, 80)).toBe(27);
    expect(imageCols(li, 20)).toBe(20);
  });

  test("terminal detection", () => {
    expect(detectImageMode({ TERM_PROGRAM: "ghostty" })).toBe("kitty");
    expect(detectImageMode({ TERM: "xterm-ghostty" })).toBe("kitty");
    expect(detectImageMode({ KITTY_WINDOW_ID: "1" })).toBe("kitty");
    expect(detectImageMode({ TERM_PROGRAM: "iTerm.app" })).toBe("iterm");
    expect(detectImageMode({ TERM_PROGRAM: "WezTerm" })).toBe("iterm");
    expect(detectImageMode({ TERM_PROGRAM: "Apple_Terminal" })).toBe("ascii");
  });
});

describe("image rendering", () => {
  test("kitty: chunked _G escapes, quiet, PNG format, cell width", () => {
    const out = render("![grad](gradient.png)\n", { ...base, images: "kitty", loadImage: loader });
    expect(out.startsWith("\x1b_Ga=T,q=2,f=100,c=27")).toBe(true);
    expect(out.endsWith("\x1b\\")).toBe(true);
    // reassembled payload is the exact file bytes
    const payload = [...out.matchAll(/\x1b_G[^;]*;([A-Za-z0-9+/=]*)\x1b\\/g)].map((m) => m[1]).join("");
    expect(Buffer.from(payload, "base64").equals(Buffer.from(png))).toBe(true);
    for (const m of out.matchAll(/;([A-Za-z0-9+/=]*)\x1b\\/g)) expect(m[1]!.length).toBeLessThanOrEqual(4096);
  });

  // a PNG passes through toPng untouched on every runtime
  test("kitty: PNG payloads pass through toPng", async () => {
    expect(await toPng(png)).toBe(png);
  });

  // JPEG → PNG needs a transcoder (Bun.Image under Bun); on Node there is none
  test("kitty: without a transcoder, non-PNG payloads are refused", async () => {
    const jpegish = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xd9]);
    const out = await toPng(jpegish);
    if (!canTranscode()) expect(out).toBeNull();
    else expect(out === null || sniffImage(out).format === "png").toBe(true);
  });

  test.skipIf(!canTranscode())("kitty payloads can be transcoded from JPEG to PNG", async () => {
    // make a real JPEG from the fixture, then transcode it back
    const jpeg = new Uint8Array(await new ((globalThis as any).Bun.Image)(png).jpeg().toBuffer());
    expect(sniffImage(jpeg).format).toBe("jpeg");
    const back = await toPng(jpeg);
    expect(back).not.toBeNull();
    const li = sniffImage(back!);
    expect(li.format).toBe("png");
    expect(li.pxW).toBe(240); // dimensions survive the round trip
  });

  test("iterm: single OSC 1337 with size and width", () => {
    const out = render("![grad](gradient.png)\n", { ...base, images: "iterm", loadImage: loader });
    expect(out.startsWith(`\x1b]1337;File=inline=1;size=${png.length};width=27;preserveAspectRatio=1:`)).toBe(true);
    expect(out.endsWith("\x07")).toBe(true);
  });

  test("off: placeholder text, no escapes", () => {
    const out = render("![grad](gradient.png)\n", { ...base, images: "off", loadImage: loader });
    expect(out).toBe("[image: grad]");
  });

  test("ascii: sextant cell art, truecolor pairs, sized to content", async () => {
    const px = await decodePixels(png);
    expect(px).not.toBeNull();
    expect(px!.w).toBe(240);
    const artLoader = (src: string) => (src === "gradient.png" ? { ...sniffImage(png), pixels: px } : null);
    const out = render("![grad](gradient.png)\n", { ...base, color: true, images: "ascii", loadImage: artLoader });
    const lines = out.split("\n");
    // 240px wide → 40 cols (6 px/col), aspect 2:1 → 10 rows
    expect(lines.length).toBe(10);
    expect(out).toContain("\x1b[38;2;"); // truecolor fg
    expect(out).toContain(";48;2;"); // truecolor bg (joined into the same SGR)
    for (const l of lines) {
      const visible = l.replace(/\x1b\[[0-9;]*m/g, "");
      expect([...visible].length).toBe(40); // sextants are astral-plane codepoints
    }
  });

  test("ascii: flat cells never emit NaN colors (mean-luminance float edge)", async () => {
    // colors whose luma rounds UP when six copies are summed and averaged —
    // mean > every sample, the bright set goes empty, avg([]) was NaN.
    // Found in real photos: (247,249,248) sky, (237,225,187) sand.
    for (const [r, g, b] of [[247, 249, 248], [237, 225, 187], [128, 128, 128]] as const) {
      const rgba = new Uint8Array(2 * 3 * 4);
      for (let p = 0; p < 6; p++) rgba.set([r, g, b, 255], p * 4);
      const lines = cellArtLines({ rgba, w: 2, h: 3 }, 1);
      for (const l of lines) for (const sp of l.spans) {
        expect(sp.style.fg ?? "").not.toContain("NaN");
        expect(sp.style.bg ?? "").not.toContain("NaN");
        expect(sp.text).toBe("█"); // flat cell renders solid
      }
    }
  });

  test("ascii without pre-decoded pixels degrades to the placeholder", () => {
    const out = render("![grad](gradient.png)\n", { ...base, images: "ascii", loadImage: loader });
    expect(out).toBe("[image: grad]");
  });

  test("missing file: labelled placeholder", () => {
    const out = render("![x](nope.png)\n", { ...base, images: "kitty", loadImage: loader });
    expect(out).toBe("[image not found: nope.png]");
  });

  test("inline image within text stays a placeholder", () => {
    const out = render("before ![grad](gradient.png) after\n", { ...base, images: "kitty", loadImage: loader });
    expect(out).toBe("before [image: grad] after");
  });

  test("collectImageSrcs walks containers", () => {
    const ast = parseDocument("> ![a](x.png)\n\n- ![b](y.png)\n\n| ![c](z.png) |\n|---|\n");
    expect(collectImageSrcs(ast).sort()).toEqual(["x.png", "y.png", "z.png"]);
  });
});

// Hand-built PNGs covering every color type / bit depth the decoder handles.
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, body.length);
  out.set([...type].map((ch) => ch.charCodeAt(0)), 4);
  out.set(body, 8);
  dv.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}
function makePng(w: number, h: number, depth: number, color: number, rows: Uint8Array[], extra: Uint8Array[] = []): Uint8Array {
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, w);
  new DataView(ihdr.buffer).setUint32(4, h);
  ihdr.set([depth, color, 0, 0, 0], 8);
  const raw = Buffer.concat(rows.map((r, i) => Buffer.concat([Buffer.from([i % 2 ? 2 : 0]), Buffer.from(r)]))); // alternate none/up filters
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    ...extra.map((e) => e),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", new Uint8Array(0)),
  ]);
}
// with the "up" filter on odd rows, row 1 bytes are deltas from row 0
const px = (p: Pixels, x: number, y: number) => [...p.rgba.subarray((y * p.w + x) * 4, (y * p.w + x) * 4 + 4)];

describe("PNG decoder", () => {
  test("8-bit RGB and RGBA", () => {
    const rgb = decodePng(makePng(2, 2, 8, 2, [new Uint8Array([255, 0, 0, 0, 255, 0]), new Uint8Array([0, 0, 255, 0, 0, 0])]));
    expect(rgb.w).toBe(2);
    expect(px(rgb, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(px(rgb, 1, 1)).toEqual([0, 255, 0, 255]); // up filter: same as row 0
    expect(px(rgb, 0, 1)).toEqual([255, 0, 255, 255]);
    const rgba = decodePng(makePng(1, 1, 8, 6, [new Uint8Array([1, 2, 3, 4])]));
    expect(px(rgba, 0, 0)).toEqual([1, 2, 3, 4]);
  });

  test("gray, gray+alpha, and 16-bit samples", () => {
    const g = decodePng(makePng(2, 1, 8, 0, [new Uint8Array([0, 200])]));
    expect(px(g, 1, 0)).toEqual([200, 200, 200, 255]);
    const ga = decodePng(makePng(1, 1, 8, 4, [new Uint8Array([90, 30])]));
    expect(px(ga, 0, 0)).toEqual([90, 90, 90, 30]);
    const deep = decodePng(makePng(1, 1, 16, 2, [new Uint8Array([0xff, 0x00, 0x80, 0xff, 0x00, 0x01])]));
    expect(px(deep, 0, 0)).toEqual([255, 128, 0, 255]);
  });

  test("palette with tRNS and 1-bit gray", () => {
    const plte = chunk("PLTE", new Uint8Array([10, 20, 30, 40, 50, 60]));
    const trns = chunk("tRNS", new Uint8Array([255, 0]));
    // 4 px at 2 bits: indices 0,1,1,0 → 0b00010100
    const pal = decodePng(makePng(4, 1, 2, 3, [new Uint8Array([0b00010100])], [plte, trns]));
    expect(px(pal, 0, 0)).toEqual([10, 20, 30, 255]);
    expect(px(pal, 1, 0)).toEqual([40, 50, 60, 0]);
    expect(px(pal, 3, 0)).toEqual([10, 20, 30, 255]);
    // 8 px at 1 bit: 0b10100000
    const bw = decodePng(makePng(8, 1, 1, 0, [new Uint8Array([0b10100000])]));
    expect(px(bw, 0, 0)).toEqual([255, 255, 255, 255]);
    expect(px(bw, 1, 0)).toEqual([0, 0, 0, 255]);
    expect(px(bw, 2, 0)).toEqual([255, 255, 255, 255]);
  });

  test("RGB color-key transparency", () => {
    const trns = chunk("tRNS", new Uint8Array([0, 255, 0, 0, 0, 0]));
    const p = decodePng(makePng(2, 1, 8, 2, [new Uint8Array([255, 0, 0, 1, 2, 3])], [trns]));
    expect(px(p, 0, 0)).toEqual([255, 0, 0, 0]);
    expect(px(p, 1, 0)).toEqual([1, 2, 3, 255]);
  });

  test("interlaced PNGs decode to null (placeholder)", async () => {
    const png = makePng(1, 1, 8, 2, [new Uint8Array([1, 2, 3])]);
    png[28] = 1; // IHDR interlace byte
    expect(() => decodePng(png)).toThrow();
    expect(await decodePixels(png)).toBeNull();
  });

  test("downscale averages integer blocks and caps the width", async () => {
    const rgba = new Uint8Array(4 * 2 * 4);
    for (let i = 0; i < 8; i++) rgba.set([i * 30, 0, 0, 255], i * 4);
    const small = downscale({ rgba, w: 4, h: 2 }, 2);
    expect(small.w).toBe(2);
    expect(small.h).toBe(1);
    // block (0,0)-(1,1): reds 0,30,120,150 → avg 75
    expect(px(small, 0, 0)).toEqual([75, 0, 0, 255]);
    expect(downscale({ rgba, w: 4, h: 2 }, 4)).toEqual({ rgba, w: 4, h: 2 }); // no-op when under the cap
    expect(px(await decodePixels(makePng(1, 1, 8, 2, [new Uint8Array([9, 9, 9])])) as Pixels, 0, 0)).toEqual([9, 9, 9, 255]);
  });
});
