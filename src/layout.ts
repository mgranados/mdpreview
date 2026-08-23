import type { Block, Inline } from "./types.ts";
import { type Style, headingStyle, theme } from "./theme.ts";
import { hardChunk, stringWidth } from "./width.ts";
import { BLANK, type Line } from "./lines.ts";
import { wrapInlines } from "./wrap.ts";
import { layoutTable } from "./table.ts";
import { imageCols } from "./image.ts";
import { mermaidToLines } from "./mermaid.ts";
import { blockText } from "./blockfont.ts";
import { cellArtCols, cellArtLines } from "./cellart.ts";

// Layout: AST + width → lines of styled spans. This is where "render, don't
// decorate" happens — markdown syntax dies here, structure becomes geometry.

// the shared vocabulary lives in lines.ts; re-exported for renderers and tests
export { type Line, type LineImage, type LineKind, type Span, spansWidth } from "./lines.ts";

export interface LayoutOpts {
  // h1 treatment: "double" = protocol double-size rows, "blocks" = pixel font
  big?: "off" | "double" | "blocks";
  // resolves an image src to bytes; present only when images render at all
  loadImage?: (src: string) => import("./image.ts").LoadedImage | null;
  // render images as sextant cell art (pre-decoded pixels) instead of
  // protocol escape lines — the universal / TUI-safe mode
  cellArt?: boolean;
}

const BULLETS = ["•", "◦", "▪"]; // bullet glyph cycles with nesting depth

export function layoutDocument(blocks: Block[], width: number, opts: LayoutOpts = {}): Line[] {
  return layoutBlocks(blocks, Math.max(4, width), 0, opts);
}

// blocks in sequence, one blank line between them (the "margins")
function layoutBlocks(blocks: Block[], width: number, depth: number, opts: LayoutOpts): Line[] {
  const out: Line[] = [];
  for (const b of blocks) {
    const lines = layoutBlock(b, width, depth, opts);
    if (lines.length === 0) continue;
    if (out.length > 0) out.push(BLANK());
    out.push(...lines);
  }
  return out;
}

function layoutBlock(b: Block, width: number, depth: number, opts: LayoutOpts): Line[] {
  switch (b.type) {
    case "heading":
      return layoutHeading(b, width, opts);
    case "paragraph":
      return layoutParagraph(b, width, opts);
    case "code":
      return layoutCodeOrMermaid(b, width);
    case "blockquote": {
      const inner = layoutBlocks(b.blocks, Math.max(1, width - 2), depth, opts);
      return inner.map((l) => ({ kind: l.kind, spans: [{ text: "│ ", style: theme.quoteBar }, ...l.spans] }));
    }
    case "list":
      return layoutList(b, width, depth, opts);
    case "table":
      return layoutTable(b, width);
    case "hr":
      return [{ kind: "rule", spans: [{ text: "─".repeat(width), style: theme.rule }] }];
  }
}

function layoutHeading(b: Extract<Block, { type: "heading" }>, width: number, opts: LayoutOpts): Line[] {
  const h1Rule = (): Line => ({ kind: "rule", spans: [{ text: "━".repeat(width), style: theme.h1Rule }] });

  if (b.level === 1 && opts.big === "blocks") {
    const rows = blockText(plainText(b.children), width);
    return [...rows.map((row): Line => ({ kind: "text", spans: [{ text: row, style: theme.h1 }] })), h1Rule()];
  }
  if (b.level === 1 && opts.big === "double") {
    // double-size glyphs occupy 2 cells per char → wrap at half width
    const halfW = Math.max(4, Math.floor(width / 2));
    const lines = wrapInlines(b.children, halfW, headingStyle(1)).flatMap((l): Line[] => [
      { kind: "big-top", spans: l.spans },
      { kind: "big-bottom", spans: l.spans },
    ]);
    return [...lines, h1Rule()];
  }
  const lines = wrapInlines(b.children, width, headingStyle(b.level));
  if (b.level === 1) lines.push(h1Rule());
  if (b.level === 2) lines.push({ kind: "rule", spans: [{ text: "─".repeat(width), style: theme.rule }] });
  return lines;
}

function layoutParagraph(b: Extract<Block, { type: "paragraph" }>, width: number, opts: LayoutOpts): Line[] {
  // a paragraph that is just one image renders as an image block, like HTML
  const meaningful = b.children.filter((c) => !(c.type === "text" && c.text.trim() === "") && c.type !== "br");
  const solo = meaningful.length === 1 ? meaningful[0]! : null;
  if (solo && solo.type === "image" && opts.loadImage) {
    const loaded = opts.loadImage(solo.src);
    if (!loaded) {
      return wrapInlines([{ type: "text", text: `[image not found: ${solo.src}]` }], width, theme.imagePlaceholder);
    }
    const fallback = wrapInlines([{ type: "text", text: `[image: ${solo.alt || solo.src}]` }], width, theme.imagePlaceholder);
    if (opts.cellArt) {
      return loaded.pixels ? cellArtLines(loaded.pixels, cellArtCols(loaded.pxW ?? loaded.pixels.w, width)) : fallback;
    }
    return [
      {
        kind: "image",
        spans: fallback[0]?.spans ?? [],
        img: { data: loaded.data, format: loaded.format, cols: imageCols(loaded, width), alt: solo.alt },
      },
    ];
  }
  return wrapInlines(b.children, width, {});
}

function layoutCodeOrMermaid(b: Extract<Block, { type: "code" }>, width: number): Line[] {
  if (b.lang.trim().toLowerCase() === "mermaid") {
    const dia = mermaidToLines(b.text, width);
    if (dia) return dia;
    // outside the renderable subset → honest styled source, never an error
    const note = wrapInlines(
      [{ type: "text", text: "(mermaid diagram — outside the renderable subset, source below)" }],
      width,
      theme.imagePlaceholder,
    );
    return [...note, BLANK(), ...layoutCode(b.text, width)];
  }
  return layoutCode(b.text, width);
}

function layoutCode(text: string, width: number): Line[] {
  const innerW = Math.max(2, width - 2); // one space of padding each side
  const out: Line[] = [];
  for (const raw of text.split("\n")) {
    // over-wide lines truncate behind "…" — wrapping tears the alignment of
    // preformatted content (ASCII diagrams, aligned tables) into soup
    const line =
      stringWidth(raw) > innerW ? `${hardChunk(raw, innerW - 1)[0]}…` : raw;
    const pad = " ".repeat(Math.max(0, innerW - stringWidth(line)));
    out.push({ kind: "code", spans: [{ text: ` ${line}${pad} `, style: theme.codeBlock }] });
  }
  return out;
}

function layoutList(b: Extract<Block, { type: "list" }>, width: number, depth: number, opts: LayoutOpts): Line[] {
  const { ordered, start, loose, items } = b;
  const out: Line[] = [];
  const numW = ordered ? stringWidth(`${start + items.length - 1}.`) : 0; // right-align numbers

  items.forEach((item, idx) => {
    let markerText: string;
    let markerStyle: Style;
    if (item.checked !== null && !ordered) {
      markerText = (item.checked ? "☑" : "☐") + " ";
      markerStyle = theme.task;
    } else if (ordered) {
      markerText = `${start + idx}.`.padStart(numW) + " ";
      markerStyle = theme.number;
    } else {
      markerText = BULLETS[depth % BULLETS.length]! + " ";
      markerStyle = theme.bullet;
    }
    const markerW = stringWidth(markerText);
    const hang = " ".repeat(markerW); // continuation lines align under the text

    let inner = layoutBlocks(item.blocks, Math.max(1, width - markerW), depth + 1, opts);
    // tight list: no block margins inside items (HTML: no <p> margins in tight <li>s)
    if (!loose) inner = inner.filter((l) => l.kind !== "blank");
    // ordered task item: checkbox joins the content after the number
    if (item.checked !== null && ordered && inner[0]) {
      inner[0] = {
        kind: inner[0].kind,
        spans: [{ text: (item.checked ? "☑" : "☐") + " ", style: theme.task }, ...inner[0].spans],
      };
    }
    if (inner.length === 0) inner = [{ kind: "text", spans: [] }];

    inner.forEach((l, li) => {
      out.push({
        kind: l.kind,
        spans: [li === 0 ? { text: markerText, style: markerStyle } : { text: hang, style: {} }, ...l.spans],
      });
    });
    if (loose && idx < items.length - 1) out.push(BLANK());
  });
  return out;
}

// The text content of an inline tree — used by the block-font h1, which can
// only draw characters, not styles.
function plainText(inlines: Inline[]): string {
  let out = "";
  for (const n of inlines) {
    if (n.type === "text" || n.type === "code") out += n.text;
    else if (n.type === "image") out += n.alt;
    else if (n.type === "br") out += " ";
    else if ("children" in n) out += plainText(n.children);
  }
  return out;
}
