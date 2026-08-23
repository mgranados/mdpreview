// Big-heading fallback: text drawn with the Schumacher clean 5×10 bitmap font
// (see blockfont-data.ts for provenance) rendered as half-block characters
// (▀▄█) — ten pixel rows become five terminal rows (blank ones crop away), no
// protocol needed. Half-blocks, not sextants: many terminal fonts draw
// sextants thin/gappy, which turns letterforms to noise.
//
// The font packs glyphs edge-to-edge (m and w ink all 5 columns), so adjacent
// letters can touch. A 1-px kerning gap is inserted only between pairs whose
// facing edges actually collide — "ow" gets a gap, "Th" stays tight.
import { GLYPHS, PX_COLS, PX_ROWS } from "./blockfont-data.ts";

const CELL_ROWS = PX_ROWS / 2;

// Facing edges collide when right-edge ink meets left-edge ink on the same
// or an adjacent px row — adjacency matters because half-block folding fuses
// two px rows per cell.
function needsGap(prev: string[], next: string[]): boolean {
  for (let y = 0; y < PX_ROWS; y++) {
    if (
      prev[y]![PX_COLS - 1] === "X" &&
      (next[y - 1]?.[0] === "X" || next[y]![0] === "X" || next[y + 1]?.[0] === "X")
    )
      return true;
  }
  return false;
}

// One line of text → CELL_ROWS rows of half-block cells. Characters outside
// the font render as themselves on an upper-middle row, so anything exotic
// degrades to normal size rather than vanishing.
function renderLine(text: string): string[] {
  const rows = Array.from({ length: CELL_ROWS }, () => "");
  let prev: string[] | null = null;
  for (const ch of text) {
    const glyph = GLYPHS[ch];
    if (!glyph) {
      rows.forEach((_, cy) => {
        rows[cy] += cy === 1 ? `${ch} ` : "  ";
      });
      prev = null;
      continue;
    }
    const gap = prev && needsGap(prev, glyph);
    for (let cy = 0; cy < CELL_ROWS; cy++) {
      let seg = gap ? " " : "";
      for (let px = 0; px < PX_COLS; px++) {
        const t = glyph[cy * 2]![px] === "X";
        const b = glyph[cy * 2 + 1]![px] === "X";
        seg += t && b ? "█" : t ? "▀" : b ? "▄" : " ";
      }
      rows[cy] += seg;
    }
    prev = glyph;
  }
  // crop fully blank top/bottom rows: the frame reserves ascender + descender
  // space most titles never use, and dropping it tightens the heading by a
  // row or two without touching the letterforms
  const blank = (r: string) => r.trim() === "";
  let start = 0;
  let end = rows.length;
  while (start < end - 1 && blank(rows[start]!)) start++;
  while (end > start + 1 && blank(rows[end - 1]!)) end--;
  // trailing spaces within rows are left — the renderer's trimEnd owns those
  return rows.slice(start, end);
}

// Cell width of a text run, kerning gaps included — must mirror renderLine.
function textCells(text: string): number {
  let w = 0;
  let prev: string[] | null = null;
  for (const ch of text) {
    const glyph = GLYPHS[ch];
    if (!glyph) {
      w += 2;
      prev = null;
      continue;
    }
    if (prev && needsGap(prev, glyph)) w += 1;
    w += PX_COLS;
    prev = glyph;
  }
  return w;
}

export function blockText(text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const joined = cur ? `${cur} ${w}` : w;
    if (cur && textCells(joined) > width) {
      lines.push(cur);
      cur = w;
    } else cur = joined;
  }
  lines.push(cur);
  return lines.flatMap(renderLine);
}
