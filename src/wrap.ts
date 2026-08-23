import type { Inline } from "./types.ts";
import { type Style, theme } from "./theme.ts";
import { hardChunk, stringWidth } from "./width.ts";
import type { Line, Span } from "./lines.ts";

// Inline content → wrapped lines. HTML-like reflow: whitespace collapses,
// words wrap at the width, styles nest (bold inside a link keeps both).

type FlatItem =
  | { kind: "frag"; text: string; style: Style } // a run with no whitespace
  | { kind: "space"; style: Style }
  | { kind: "break" }; // hard line break

function flattenInlines(inlines: Inline[], style: Style, out: FlatItem[]) {
  for (const node of inlines) {
    switch (node.type) {
      case "text": {
        for (const part of node.text.split(/(\s+)/)) {
          if (part === "") continue;
          if (/^\s+$/.test(part)) out.push({ kind: "space", style });
          else out.push({ kind: "frag", text: part, style });
        }
        break;
      }
      case "strong":
        flattenInlines(node.children, { ...style, bold: true }, out);
        break;
      case "em":
        flattenInlines(node.children, { ...style, italic: true }, out);
        break;
      case "strike":
        flattenInlines(node.children, { ...style, ...theme.strike }, out);
        break;
      case "code":
        // atomic: spaces inside a code span never wrap
        out.push({ kind: "frag", text: node.text, style: { ...style, ...theme.inlineCode } });
        break;
      case "link":
        flattenInlines(node.children, { ...style, ...theme.link, href: node.href }, out);
        break;
      case "image":
        // inline images render as a labelled placeholder (block-level images
        // are intercepted earlier and become real pixels)
        out.push({
          kind: "frag",
          text: `[image: ${node.alt || node.src}]`,
          style: { ...style, ...theme.imagePlaceholder },
        });
        break;
      case "br":
        out.push(node.hard ? { kind: "break" } : { kind: "space", style });
        break;
    }
  }
}

// A word: the unbreakable unit between spaces (may span multiple styles).
interface Word {
  spans: Span[];
  width: number;
}

function toWords(items: FlatItem[]): (Word | { break: true } | { space: Style })[] {
  const out: (Word | { break: true } | { space: Style })[] = [];
  let cur: Word | null = null;
  for (const it of items) {
    if (it.kind === "frag") {
      if (!cur) {
        cur = { spans: [], width: 0 };
        out.push(cur);
      }
      const last = cur.spans[cur.spans.length - 1];
      if (last && last.style === it.style) last.text += it.text;
      else cur.spans.push({ text: it.text, style: it.style });
      cur.width += stringWidth(it.text);
    } else if (it.kind === "space") {
      cur = null;
      const prev = out[out.length - 1];
      if (prev && "space" in prev) continue; // collapse runs of whitespace
      if (out.length === 0) continue; // drop leading space
      out.push({ space: it.style });
    } else {
      cur = null;
      out.push({ break: true });
    }
  }
  return out;
}

// Flatten without wrapping — used for table cells (measure + single-line render).
export function inlinesToSpans(inlines: Inline[], base: Style): Span[] {
  const items: FlatItem[] = [];
  flattenInlines(inlines, base, items);
  const spans: Span[] = [];
  for (const w of toWords(items)) {
    if ("break" in w) continue;
    if ("space" in w) {
      if (spans.length) spans.push({ text: " ", style: w.space });
      continue;
    }
    spans.push(...w.spans);
  }
  return spans;
}

// Greedy word wrap to `width` cells; over-long words (URLs, code spans)
// hard-chunk across lines instead of overflowing.
export function wrapInlines(inlines: Inline[], width: number, base: Style): Line[] {
  const items: FlatItem[] = [];
  flattenInlines(inlines, base, items);
  const words = toWords(items);

  const lines: Line[] = [];
  let cur: Span[] = [];
  let curW = 0;
  let pendingSpace: Style | null = null;

  const pushLine = () => {
    lines.push({ kind: "text", spans: cur });
    cur = [];
    curW = 0;
    pendingSpace = null;
  };

  for (const w of words) {
    if ("break" in w) {
      pushLine();
      continue;
    }
    if ("space" in w) {
      pendingSpace = w.space;
      continue;
    }
    if (w.width > width) {
      if (cur.length) pushLine();
      for (const span of w.spans) {
        for (const chunk of hardChunk(span.text, width)) {
          const cw = stringWidth(chunk);
          if (curW + cw > width && cur.length) pushLine();
          cur.push({ text: chunk, style: span.style });
          curW += cw;
        }
      }
      continue;
    }
    const joiner = cur.length && pendingSpace !== null ? 1 : 0;
    if (cur.length && curW + joiner + w.width > width) pushLine();
    if (cur.length && pendingSpace !== null) {
      cur.push({ text: " ", style: pendingSpace });
      curW += 1;
    }
    pendingSpace = null;
    cur.push(...w.spans);
    curW += w.width;
  }
  if (cur.length) pushLine();
  return lines;
}
