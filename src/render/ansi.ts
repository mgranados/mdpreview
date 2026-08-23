import { parseDocument } from "../parse.ts";
import type { Block } from "../types.ts";
import { type Line, type Span, layoutDocument } from "../layout.ts";
import { withMargin } from "../lines.ts";
import type { BigMode, ImageMode } from "../term.ts";
import { type LoadedImage, itermImageEscape, kittyImageEscape } from "../image.ts";

export interface RenderOpts {
  width: number;
  color: boolean;
  hyperlinks: boolean;
  // double-size h1: "dec" = DECDHL line pairs, "kitty" = OSC 66 text sizing
  big?: BigMode;
  // image mode: pixel protocol, "ascii" sextant cell art, or "off" placeholders
  images?: ImageMode;
  loadImage?: (src: string) => LoadedImage | null;
  // page margin: this many blank cells left and right (inside width) plus one
  // blank line top and bottom; 0 (the default) hugs the edges
  margin?: number;
}

const marginOf = (opts: RenderOpts): number => Math.max(0, opts.margin ?? 0);

export function render(src: string, opts: RenderOpts): string {
  return renderAst(parseDocument(src), opts);
}

// The parse-free entry: callers that already hold the AST (the CLI parses
// once for image collection AND rendering) skip the repeat parse.
export function renderAst(blocks: Block[], opts: RenderOpts): string {
  const big = opts.big ?? "off";
  const margin = marginOf(opts);
  const imagesOn = opts.images === "kitty" || opts.images === "iterm" || opts.images === "ascii";
  const lines = layoutDocument(blocks, opts.width - 2 * margin, {
    big: big === "dec" || big === "kitty" ? "double" : big === "blocks" ? "blocks" : "off",
    loadImage: imagesOn ? opts.loadImage : undefined,
    cellArt: opts.images === "ascii",
  });
  return renderLines(withMargin(lines, margin), opts);
}

export function renderLines(lines: Line[], opts: RenderOpts): string {
  const big = opts.big ?? "off";
  // margin travels inside the lines (withMargin); the pixel-image escape path
  // is the one exception — it discards spans and positions by cursor instead
  const imgIndent = " ".repeat(marginOf(opts));
  return lines
    .map((l) => {
      const spans = coalesce(l.kind === "code" ? l.spans : trimEnd(l.spans));
      if (l.kind === "big-top") {
        if (big === "kitty") return spans.map((sp) => paintBigKitty(sp, opts)).join("");
        return "\x1b#3" + spans.map((sp) => paint(sp, opts)).join("");
      }
      if (l.kind === "big-bottom") {
        // kitty's scaled glyphs spill into this reserved row; DEC needs the bottom half
        if (big === "kitty") return "";
        return "\x1b#4" + spans.map((sp) => paint(sp, opts)).join("");
      }
      if (l.kind === "image" && l.img) {
        if (opts.images === "kitty" && l.img.format === "png") return imgIndent + kittyImageEscape(l.img.data, l.img.cols);
        if (opts.images === "iterm" && l.img.format !== "unknown")
          return imgIndent + itermImageEscape(l.img.data, l.img.cols);
        // wrong format for the protocol → styled placeholder fallback
      }
      return spans.map((sp) => paint(sp, opts)).join("");
    })
    .join("\n");
}

// OSC 66 (kitty text sizing): scale applies to the wrapped text; prevailing SGR
// attributes style it, so the SGR open/close wraps the whole sequence.
function paintBigKitty(sp: Span, opts: RenderOpts): string {
  const body = `\x1b]66;s=2;${sp.text}\x07`;
  const painted = paint({ text: "\x00", style: sp.style }, opts);
  return painted.replace("\x00", body);
}

// Merge adjacent spans with identical style so runs (e.g. a multi-word link)
// paint as one escape sequence, not one per word.
function coalesce(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const sp of spans) {
    const last = out[out.length - 1];
    if (last && styleKey(last.style) === styleKey(sp.style)) last.text += sp.text;
    else out.push({ ...sp });
  }
  return out;
}

function styleKey(s: Span["style"]): string {
  return `${s.bold ? 1 : 0}${s.dim ? 1 : 0}${s.italic ? 1 : 0}${s.underline ? 1 : 0}${s.strike ? 1 : 0}|${s.fg ?? ""}|${s.bg ?? ""}|${s.href ?? ""}`;
}

function trimEnd(spans: Span[]): Span[] {
  const out = spans.slice();
  while (out.length) {
    const last = out[out.length - 1]!;
    const trimmed = last.text.replace(/[ \t]+$/, "");
    if (trimmed === "") out.pop(); // drop spans that were empty or all-space
    else if (trimmed === last.text) break;
    else {
      out[out.length - 1] = { text: trimmed, style: last.style };
      break;
    }
  }
  return out;
}

function paint(sp: Span, opts: RenderOpts): string {
  let text = sp.text;
  if (opts.color) {
    const s = sp.style;
    const codes: string[] = [];
    if (s.bold) codes.push("1");
    if (s.dim) codes.push("2");
    if (s.italic) codes.push("3");
    if (s.underline) codes.push("4");
    if (s.strike) codes.push("9");
    if (s.fg) codes.push(s.fg);
    if (s.bg) codes.push(s.bg);
    if (codes.length) text = `\x1b[${codes.join(";")}m${text}\x1b[0m`;
  }
  if (opts.hyperlinks && sp.style.href) text = `\x1b]8;;${sp.style.href}\x1b\\${text}\x1b]8;;\x1b\\`;
  return text;
}
