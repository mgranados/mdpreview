import type { Style } from "./theme.ts";
import { stringWidth } from "./width.ts";

// The data model between layout and rendering: a document becomes a flat list
// of Lines, each a row of styled Spans. Renderers only ever see this.

export interface Span {
  text: string;
  style: Style;
}

// big-top/big-bottom: the two physical rows of a double-height heading line.
// Both carry the same spans; the renderer decides the escape mechanism.
export type LineKind = "text" | "code" | "rule" | "blank" | "big-top" | "big-bottom" | "image";

export interface LineImage {
  data: Uint8Array;
  format: string;
  cols: number;
  alt: string;
}

export interface Line {
  kind: LineKind;
  spans: Span[];
  // pixel payload for kind "image"; spans hold the placeholder fallback
  img?: LineImage;
}

export const BLANK = (): Line => ({ kind: "blank", spans: [] });

// Page margin as data, so renderers stay margin-blind: an unstyled indent span
// on every line plus one blank line at each end. Big lines cover double-width
// cells and get half the spaces — DECDHL doubles the whole row and OSC 66
// scales the span, so both widen back to the full margin.
export function withMargin(lines: Line[], margin: number): Line[] {
  if (margin <= 0) return lines;
  const half = Math.ceil(margin / 2);
  const out = lines.map((l): Line => {
    if (l.spans.length === 0) return l;
    const big = l.kind === "big-top" || l.kind === "big-bottom";
    return { ...l, spans: [{ text: " ".repeat(big ? half : margin), style: {} }, ...l.spans] };
  });
  return [BLANK(), ...out, BLANK()];
}

export function spansWidth(spans: Span[]): number {
  return spans.reduce((n, sp) => n + stringWidth(sp.text), 0);
}
