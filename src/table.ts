import type { Block, Inline } from "./types.ts";
import { type Style, theme } from "./theme.ts";
import { type Line, type Span, spansWidth } from "./lines.ts";
import { inlinesToSpans, wrapInlines } from "./wrap.ts";

// Box-drawn GFM table. Fitting policy, in order: use natural column widths;
// shave the widest column until the table fits (floor 3 cells/col, so narrow
// columns stay readable); as a last resort drop trailing columns behind a "…".
// Cells wrap — a row grows as tall as its tallest cell.

const MIN_COL = 3;

type Table = Extract<Block, { type: "table" }>;

export function layoutTable(b: Table, width: number): Line[] {
  const chrome = (n: number) => 3 * n + 1; // "│ " per column + closing " │"

  let nCols = b.header.length;
  let dropped = false;
  while (nCols > 1 && chrome(nCols) + MIN_COL * nCols > width) {
    nCols--;
    dropped = true;
  }
  const cols = [...Array(nCols).keys()];
  const align = cols.map((c) => b.align[c] ?? null);
  const colW = fitColumns(b, cols, width - chrome(nCols) - (dropped ? 2 : 0));

  const border = theme.tableBorder;
  const rule = (l: string, m: string, r: string): Line => ({
    kind: "text",
    spans: [{ text: l + colW.map((w) => "─".repeat(w + 2)).join(m) + r + (dropped ? "…" : ""), style: border }],
  });

  const renderRow = (cells: Inline[][], style: Style): Line[] => {
    const wrapped = cols.map((c) => wrapInlines(cells[c] ?? [], colW[c]!, style));
    const height = Math.max(1, ...wrapped.map((w) => w.length));
    const out: Line[] = [];
    for (let li = 0; li < height; li++) {
      const spans: Span[] = [{ text: "│ ", style: border }];
      cols.forEach((c, ci) => {
        const cellSpans = wrapped[c]![li]?.spans ?? [];
        const pad = Math.max(0, colW[c]! - spansWidth(cellSpans));
        const before = align[c] === "right" ? pad : align[c] === "center" ? Math.floor(pad / 2) : 0;
        if (before) spans.push({ text: " ".repeat(before), style: {} });
        spans.push(...cellSpans);
        if (pad - before) spans.push({ text: " ".repeat(pad - before), style: {} });
        spans.push({ text: ci < nCols - 1 ? " │ " : " │", style: border });
      });
      if (dropped) spans.push({ text: "…", style: border });
      out.push({ kind: "text", spans });
    }
    return out;
  };

  return [
    rule("┌", "┬", "┐"),
    ...renderRow(b.header, theme.tableHeader),
    rule("├", "┼", "┤"),
    ...b.rows.flatMap((r) => renderRow(r, {})),
    rule("└", "┴", "┘"),
  ];
}

function fitColumns(b: Table, cols: number[], avail: number): number[] {
  const natural = cols.map((c) =>
    Math.max(
      MIN_COL,
      spansWidth(inlinesToSpans(b.header[c] ?? [], {})),
      ...b.rows.map((r) => spansWidth(inlinesToSpans(r[c] ?? [], {}))),
    ),
  );
  avail = Math.max(MIN_COL * cols.length, avail);
  const colW = natural.slice();
  let total = colW.reduce((a, n) => a + n, 0);
  while (total > avail) {
    // shave the widest column first — keeps narrow columns readable
    let widest = 0;
    for (let c = 1; c < colW.length; c++) if (colW[c]! > colW[widest]!) widest = c;
    if (colW[widest]! <= MIN_COL) break;
    colW[widest]!--;
    total--;
  }
  return colW;
}
