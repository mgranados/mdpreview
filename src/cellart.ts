// Pixels → truecolor sextant cell art: 2×3 pixels per terminal cell, two
// colors per cell (fg/bg averaged over a luminance split). Plain styled text
// — it scrolls, slices, and copies like anything else, so it works in the TUI
// and in terminals with no pixel protocol at all. Decoding lives in image.ts;
// this module only resamples, synchronously, at layout time.
import type { Pixels } from "./image.ts";
import type { Line, Span } from "./lines.ts";

// px per cell of the sextant grid
const CW = 2;
const CH = 3;

// Cells the art should span: ~6 natural px per column reads best (denser than
// the pixel protocols' 9 — sextants carry less color), capped at content
// width. Sized from the image's NATURAL width, not the decode-capped one.
const COL_PX = 6;

export function cellArtCols(naturalPxW: number, availWidth: number): number {
  return Math.max(4, Math.min(availWidth, Math.round(naturalPxW / COL_PX)));
}

// U+1FB00.. covers sextant patterns except the four that predate it.
// bit i = pixel (x=i%2, y=i>>1) of the 2×3 cell.
function sextChar(bits: number): string {
  if (bits === 0) return " ";
  if (bits === 63) return "█";
  if (bits === 21) return "▌"; // left column
  if (bits === 42) return "▐"; // right column
  return String.fromCodePoint(0x1fb00 + bits - 1 - (bits > 21 ? 1 : 0) - (bits > 42 ? 1 : 0));
}

// Box-average the source region [x0,x1)×[y0,y1) onto black (straight alpha).
function sample(px: Pixels, x0: number, x1: number, y0: number, y1: number): [number, number, number] {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * px.w + x) * 4;
      const a = px.rgba[i + 3]! / 255;
      r += px.rgba[i]! * a;
      g += px.rgba[i + 1]! * a;
      b += px.rgba[i + 2]! * a;
      n++;
    }
  }
  return n === 0 ? [0, 0, 0] : [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

const luma = (c: [number, number, number]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const sgr = (c: [number, number, number], ground: 38 | 48) => `${ground};2;${c[0]};${c[1]};${c[2]}`;
const avg = (set: [number, number, number][]): [number, number, number] => [
  Math.round(set.reduce((a, c) => a + c[0], 0) / set.length),
  Math.round(set.reduce((a, c) => a + c[1], 0) / set.length),
  Math.round(set.reduce((a, c) => a + c[2], 0) / set.length),
];

export function cellArtLines(px: Pixels, cols: number): Line[] {
  const rows = Math.max(1, Math.round(((px.h / px.w) * cols) / 2)); // cell ≈ 1:2
  const gw = cols * CW;
  const gh = rows * CH;
  // resample source to the sextant pixel grid
  const grid: [number, number, number][] = [];
  for (let gy = 0; gy < gh; gy++) {
    const y0 = Math.floor((gy * px.h) / gh), y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * px.h) / gh));
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx * px.w) / gw), x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * px.w) / gw));
      grid.push(sample(px, x0, x1, y0, y1));
    }
  }

  const lines: Line[] = [];
  for (let cy = 0; cy < rows; cy++) {
    const spans: Span[] = [];
    for (let cx = 0; cx < cols; cx++) {
      const cell: [number, number, number][] = [];
      for (let dy = 0; dy < CH; dy++)
        for (let dx = 0; dx < CW; dx++) cell.push(grid[(cy * CH + dy) * gw + cx * CW + dx]!);
      // two colors per cell: split at mean luminance, average each side
      const ls = cell.map(luma);
      const mean = ls.reduce((a, v) => a + v, 0) / ls.length;
      const on = cell.filter((_, i) => ls[i]! >= mean);
      const offc = cell.filter((_, i) => ls[i]! < mean);
      // degenerate split → solid cell. Guards BOTH sides: in a near-flat cell
      // float rounding can push the mean above every sample, leaving "on"
      // empty — avg([]) would divide by zero and emit NaN into the escape.
      if (on.length === 0 || offc.length === 0) {
        spans.push({ text: "█", style: { fg: sgr(avg(cell), 38) } });
        continue;
      }
      const bits = ls.reduce((a, v, i) => (v >= mean ? a | (1 << i) : a), 0);
      spans.push({ text: sextChar(bits), style: { fg: sgr(avg(on), 38), bg: sgr(avg(offc), 48) } });
    }
    lines.push({ kind: "text", spans });
  }
  return lines;
}
