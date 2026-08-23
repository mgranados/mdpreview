import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { collectImageSrcs, decodePixels, imageCols, itermImageEscape, kittyImageEscape, sniffImage, toPng } from "../src/image.ts";
import { cellArtLines } from "../src/cellart.ts";
import { detectImageMode } from "../src/term.ts";
import { render } from "../src/render/ansi.ts";
import { parseDocument } from "../src/parse.ts";

const png = new Uint8Array(readFileSync(join(import.meta.dir, "fixtures", "gradient.png")));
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

  test("kitty payloads can be transcoded from JPEG to PNG", async () => {
    // make a real JPEG from the fixture, then transcode it back
    const jpeg = new Uint8Array(await new (Bun as any).Image(png).jpeg().toBuffer());
    expect(sniffImage(jpeg).format).toBe("jpeg");
    const back = await toPng(jpeg);
    expect(back).not.toBeNull();
    const li = sniffImage(back!);
    expect(li.format).toBe("png");
    expect(li.pxW).toBe(240); // dimensions survive the round trip
    // a PNG passes through untouched
    expect(await toPng(png)).toBe(png);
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
