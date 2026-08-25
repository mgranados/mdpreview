import type { Line, Span } from "./layout.ts";
import { type Style, bgOf, theme } from "./theme.ts";
import { stringWidth } from "./width.ts";

// Hand-rolled mermaid renderer: `graph`/`flowchart` TD|TB|LR and simple
// sequenceDiagrams, drawn with box characters — no headless browser.
// Anything outside the subset returns null and the caller degrades to code.

const DIAGRAM = theme.diagram;
const LABEL = theme.diagramLabel;

// ---- canvas ----

// Line chars as 4-bit arm masks (up/down/left/right) so crossings merge for
// free: │+─=┼, └+┘=┴ … is just an OR of the masks.
const U = 1, D = 2, L = 4, R = 8;
const MASK: Record<string, number> = {
  "│": U | D, "─": L | R, "┌": D | R, "┐": D | L, "└": U | R, "┘": U | L,
  "├": U | D | R, "┤": U | D | L, "┬": D | L | R, "┴": U | L | R, "┼": U | D | L | R,
};
const CHAR: Record<number, string> = Object.fromEntries(Object.entries(MASK).map(([c, m]) => [m, c]));

class Grid {
  private cells = new Map<number, Map<number, { ch: string; style: Style }>>();
  w = 0;
  h = 0;

  put(x: number, y: number, ch: string, style: Style) {
    if (x < 0 || y < 0) return;
    let row = this.cells.get(y);
    if (!row) this.cells.set(y, (row = new Map()));
    row.set(x, { ch, style });
    this.w = Math.max(this.w, x + 1);
    this.h = Math.max(this.h, y + 1);
  }

  // Draw a line char: merge arms with an existing line char, fill blanks,
  // but never overwrite text or box borders with an edge.
  line(x: number, y: number, ch: string, style: Style) {
    const cur = this.cells.get(y)?.get(x);
    const curMask = cur ? MASK[cur.ch] : undefined;
    if (cur && curMask !== undefined && MASK[ch] !== undefined) {
      this.put(x, y, CHAR[curMask | MASK[ch]!]!, style);
    } else if (!cur || cur.ch === " ") {
      this.put(x, y, ch, style);
    }
  }

  text(x: number, y: number, s: string, style: Style) {
    let cx = x;
    for (const ch of s) {
      this.put(cx, y, ch, style);
      cx += stringWidth(ch);
    }
  }

  hline(x0: number, x1: number, y: number, style: Style, ch = "─") {
    for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) this.line(x, y, ch, style);
  }

  vline(y0: number, y1: number, x: number, style: Style) {
    for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) this.line(x, y, "│", style);
  }

  box(x: number, y: number, w: number, h: number, rounded: boolean, style: Style) {
    const [tl, tr, bl, br] = rounded ? ["╭", "╮", "╰", "╯"] : ["┌", "┐", "└", "┘"];
    this.put(x, y, tl, style);
    this.put(x + w - 1, y, tr, style);
    this.put(x, y + h - 1, bl, style);
    this.put(x + w - 1, y + h - 1, br, style);
    for (let i = 1; i < w - 1; i++) {
      this.put(x + i, y, "─", style);
      this.put(x + i, y + h - 1, "─", style);
    }
    for (let i = 1; i < h - 1; i++) {
      this.put(x, y + i, "│", style);
      this.put(x + w - 1, y + i, "│", style);
    }
  }

  toLines(): Line[] {
    const out: Line[] = [];
    for (let y = 0; y < this.h; y++) {
      const row = this.cells.get(y);
      const spans: Span[] = [];
      let cur: Span | null = null;
      let x = 0;
      while (x < this.w) {
        const cell = row?.get(x);
        const ch = cell?.ch ?? " ";
        const style = cell?.style ?? {};
        if (cur && cur.style === style) cur.text += ch;
        else spans.push((cur = { text: ch, style }));
        x += Math.max(1, stringWidth(ch));
      }
      out.push({ kind: "text", spans });
    }
    return out;
  }
}

// ---- flowchart parsing ----

interface FlowNode {
  id: string;
  label: string[]; // wrapped lines
  rounded: boolean;
  // filled in by layout
  w: number;
  h: number;
  x: number;
  y: number;
  rank: number;
}

interface FlowEdge {
  from: string;
  to: string;
  label: string;
  arrow: boolean;
  feedback: boolean;
}

interface Flow {
  dir: "TD" | "LR";
  nodes: Map<string, FlowNode>;
  edges: FlowEdge[];
}

// A node reference: id plus an optional shape+label like [text] (round) {cond}
const NODE_RE = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*(\(\([^)]*\)\)|\[\[[^\]]*\]\]|\[[^\]]*\]|\([^)]*\)|\{[^}]*\}|>[^\]]*\])?/;

// Edge forms: `-- text -->`, `-. text .->`, `-->`, `---`, `-.->`, `==>`, `===`,
// each optionally followed by a `|text|` label. Named groups: positional
// indices here caused a real bug once (labels silently read the wrong group).
const EDGE_RE =
  /^\s*(?:--\s+(?<midLabel>[^->][^-]*?)\s+--(?<midArrow>>?)|-\.\s+(?<dotLabel>.+?)\s+\.-(?<dotArrow>>?)|(?<plain>-{2,3}>?|={2,3}>?|-\.+->?|-\.+-))\s*(?:\|(?<pipeLabel>[^|]*)\|)?\s*/;

function cleanLabel(raw: string): string {
  let t = raw.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) t = t.slice(1, -1);
  return t.replace(/<br\s*\/?>/gi, " ").trim();
}

function wrapLabel(label: string, max = 18): string[] {
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (cur && stringWidth(cur) + 1 + stringWidth(w) > max) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  lines.push(cur);
  return lines;
}

// Sequence diagrams can have many participants, so unlike flowchart nodes
// their labels must obey the assigned column width even for a single long
// token (references and state names are common in message text).
function wrapLabelStrict(label: string, max: number): string[] {
  max = Math.max(1, max);
  const words = label.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines: string[] = [];
  let cur = "";
  const flush = () => {
    if (cur) lines.push(cur);
    cur = "";
  };
  for (const word of words) {
    if (stringWidth(word) <= max) {
      if (!cur) cur = word;
      else if (stringWidth(cur) + 1 + stringWidth(word) <= max) cur += ` ${word}`;
      else {
        flush();
        cur = word;
      }
      continue;
    }
    flush();
    let chunk = "";
    for (const ch of word) {
      if (chunk && stringWidth(chunk) + stringWidth(ch) > max) {
        lines.push(chunk);
        chunk = ch;
      } else chunk += ch;
    }
    cur = chunk;
  }
  flush();
  return lines.length ? lines : [""];
}

function parseFlow(src: string[], dir: "TD" | "LR"): Flow | null {
  const nodes = new Map<string, FlowNode>();
  const edges: FlowEdge[] = [];
  let groupDepth = 0;

  const ensure = (id: string, shape?: string): void => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, label: [id], rounded: false, w: 0, h: 0, x: 0, y: 0, rank: 0 };
      nodes.set(id, n);
    }
    if (shape) {
      const inner = shape.replace(/^(\(\(|\[\[|[[({>])/, "").replace(/(\)\)|\]\]|[\])}])$/, "");
      n.label = wrapLabel(cleanLabel(inner) || id);
      n.rounded = !shape.startsWith("["); // [rect] is square; (), (()), {}, >] render rounded
    }
  };

  for (const rawLine of src) {
    const line = rawLine.replace(/;$/, "");
    if (!line) continue;
    if (/^(classDef|class|style|linkStyle|click|accTitle|accDescr)\b/.test(line)) continue;
    // Group frames are flattened for terminal layout, while their contents and
    // topology remain intact. Nested direction hints do not change the global
    // terminal orientation.
    if (/^subgraph\b/.test(line)) {
      groupDepth++;
      continue;
    }
    if (/^direction\s+(?:TB|TD|BT|RL|LR)$/.test(line) && groupDepth > 0) continue;
    if (line === "end" && groupDepth > 0) {
      groupDepth--;
      continue;
    }
    if (line === "end") return null;

    // a chain: group (edge group)*  where group = node (& node)*
    let rest = line;
    const readGroup = (): string[] | null => {
      const ids: string[] = [];
      for (;;) {
        const m = NODE_RE.exec(rest);
        if (!m) return ids.length ? ids : null;
        ensure(m[1]!, m[2]);
        ids.push(m[1]!);
        rest = rest.slice(m[0].length);
        const amp = /^\s*&\s*/.exec(rest);
        if (!amp) return ids;
        rest = rest.slice(amp[0].length);
      }
    };

    let group = readGroup();
    if (!group) return null;
    while (rest.trim() !== "") {
      const em = EDGE_RE.exec(rest);
      if (!em) return null;
      rest = rest.slice(em[0].length);
      const gr = em.groups!;
      const label = cleanLabel(gr.midLabel ?? gr.dotLabel ?? gr.pipeLabel ?? "");
      const arrow = gr.midArrow === ">" || gr.dotArrow === ">" || (gr.plain ?? "").endsWith(">");
      const next = readGroup();
      if (!next) return null;
      for (const a of group) {
        for (const b of next) edges.push({ from: a, to: b, label, arrow, feedback: false });
      }
      group = next;
    }
  }
  if (groupDepth !== 0 || nodes.size === 0) return null;
  return { dir, nodes, edges };
}

// ---- flowchart layout ----

// Longest-path ranking over an acyclic backbone. Edges that would close a
// cycle are marked as feedback and routed around the outside of the diagram.
function rankNodes(f: Flow): Map<string, number> {
  const forward = new Map<string, string[]>();
  for (const id of f.nodes.keys()) forward.set(id, []);
  const reaches = (from: string, target: string, seen = new Set<string>()): boolean => {
    if (from === target) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return (forward.get(from) ?? []).some((next) => reaches(next, target, seen));
  };
  for (const e of f.edges) {
    e.feedback = e.from === e.to || reaches(e.to, e.from);
    if (!e.feedback) forward.get(e.from)!.push(e.to);
  }

  const rank = new Map<string, number>();
  const preds = new Map<string, string[]>();
  for (const id of f.nodes.keys()) preds.set(id, []);
  for (const e of f.edges) if (!e.feedback) preds.get(e.to)?.push(e.from);
  const visit = (id: string): number => {
    if (rank.has(id)) return rank.get(id)!;
    const ps = preds.get(id)!;
    const r = ps.length === 0 ? 0 : Math.max(...ps.map(visit)) + 1;
    rank.set(id, r);
    return r;
  };
  for (const id of f.nodes.keys()) visit(id);
  return rank;
}

// Order nodes within each rank by the average position of their predecessors
// (two barycenter passes) — the cheap end of Sugiyama crossing reduction.
function orderRanks(f: Flow, rank: Map<string, number>): string[][] {
  const maxRank = Math.max(...rank.values());
  const ranks: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of f.nodes.keys()) ranks[rank.get(id)!]!.push(id);
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 1; r < ranks.length; r++) {
      const pos = new Map(ranks[r - 1]!.map((id, i) => [id, i]));
      const bary = (id: string): number => {
        const ps = f.edges.filter((e) => e.to === id && pos.has(e.from)).map((e) => pos.get(e.from)!);
        return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : ranks[r]!.indexOf(id);
      };
      ranks[r]!.sort((a, b) => bary(a) - bary(b));
    }
  }
  return ranks;
}

function sizeNodes(f: Flow) {
  for (const n of f.nodes.values()) {
    n.w = Math.max(...n.label.map(stringWidth)) + 4; // │␠label␠│
    n.h = n.label.length + 2;
  }
}

function drawNodes(g: Grid, f: Flow) {
  for (const n of f.nodes.values()) {
    g.box(n.x, n.y, n.w, n.h, n.rounded, DIAGRAM);
    n.label.forEach((ln, i) => g.text(n.x + 2 + Math.floor((n.w - 4 - stringWidth(ln)) / 2), n.y + 1 + i, ln, {}));
  }
}

function renderFlowTD(f: Flow, ranks: string[][], width: number): Line[] | null {
  const GAP = 3; // rows between ranks: departure │, bus ─, arrow ▼
  sizeNodes(f);
  const rankH = ranks.map((r) => Math.max(...r.map((id) => f.nodes.get(id)!.h)));
  const rankW = ranks.map((r) => r.reduce((a, id) => a + f.nodes.get(id)!.w, 0) + 3 * (r.length - 1));
  const canvasW = Math.max(...rankW);

  let y = 0;
  ranks.forEach((r, ri) => {
    let x = Math.floor((canvasW - rankW[ri]!) / 2);
    for (const id of r) {
      const n = f.nodes.get(id)!;
      n.x = x;
      n.y = y;
      n.rank = ri;
      x += n.w + 3;
    }
    y += rankH[ri]! + GAP;
  });

  const g = new Grid();
  drawNodes(g, f);

  let lane = 0; // long edges each get their own vertical lane right of the canvas
  for (const e of f.edges) {
    const s = f.nodes.get(e.from)!;
    const t = f.nodes.get(e.to)!;
    const exitX = s.x + Math.floor(s.w / 2);
    const entryX = t.x + Math.floor(t.w / 2);
    const yB = s.y + s.h - 1; // source bottom border
    const busY = yB + 2;
    const arrowY = t.y - 1;
    g.vline(yB + 1, yB + 1, exitX, DIAGRAM);

    if (e.feedback) {
      // Feedback climbs an outside lane and enters the target from its right,
      // making the reversed direction clear without crossing ranked nodes.
      const laneX = canvasW + 2 + lane++ * 2;
      const targetY = t.y + Math.floor(t.h / 2);
      const targetRight = t.x + t.w - 1;
      g.line(exitX, busY, "└", DIAGRAM);
      g.hline(exitX + 1, laneX - 1, busY, DIAGRAM);
      g.line(laneX, busY, "┘", DIAGRAM);
      g.vline(targetY + 1, busY - 1, laneX, DIAGRAM);
      g.line(laneX, targetY, "┐", DIAGRAM);
      g.hline(targetRight + 2, laneX - 1, targetY, DIAGRAM);
      g.put(targetRight + 1, targetY, e.arrow ? "◀" : "─", DIAGRAM);
      if (e.label) {
        const available = Math.max(4, laneX - exitX - 2);
        const lines = wrapLabelStrict(e.label, available);
        lines.forEach((line, i) => g.text(Math.max(0, laneX - stringWidth(line)), busY + i, line, LABEL));
      }
      continue;
    }

    if (t.rank === s.rank + 1) {
      if (exitX === entryX) {
        g.vline(yB + 1, arrowY - 1, exitX, DIAGRAM);
      } else {
        g.line(exitX, busY, exitX < entryX ? "└" : "┘", DIAGRAM);
        g.hline(Math.min(exitX, entryX) + 1, Math.max(exitX, entryX) - 1, busY, DIAGRAM);
        g.line(entryX, busY, exitX < entryX ? "┐" : "┌", DIAGRAM);
        // Ranks are aligned by their tallest node. An edge from a shorter
        // sibling therefore needs a drop from its bus to the shared arrow row;
        // without it, later edges can appear to start from a detached corner.
        if (busY + 1 <= arrowY - 1) g.vline(busY + 1, arrowY - 1, entryX, DIAGRAM);
      }
      if (e.label) {
        const seg = Math.abs(entryX - exitX) - 2;
        const lbl = ` ${e.label} `;
        // straight edges label beside the departure stroke — keeps the shared
        // bus row free for sibling edges' lines and labels
        if (exitX === entryX) g.text(exitX + 2, yB + 1, e.label, LABEL);
        else if (stringWidth(lbl) <= seg)
          g.text(Math.min(exitX, entryX) + 1 + Math.floor((seg - stringWidth(lbl)) / 2) + 1, busY, lbl, LABEL);
        else g.text(exitX + (exitX < entryX ? 2 : -stringWidth(e.label) - 2), yB + 1, e.label, LABEL);
      }
    } else {
      // long edge: out to a side lane, down, back in above the target
      const laneX = canvasW + 2 + lane * 2;
      lane++;
      const tBusY = t.y - 2;
      g.line(exitX, busY, "└", DIAGRAM);
      g.hline(exitX + 1, laneX - 1, busY, DIAGRAM);
      g.line(laneX, busY, "┐", DIAGRAM);
      g.vline(busY + 1, tBusY - 1, laneX, DIAGRAM);
      g.line(laneX, tBusY, "┘", DIAGRAM);
      g.hline(entryX + 1, laneX - 1, tBusY, DIAGRAM);
      g.line(entryX, tBusY, "┌", DIAGRAM);
      g.vline(tBusY + 1, arrowY - 1, entryX, DIAGRAM);
      if (e.label) {
        const lbl = ` ${e.label} `;
        const seg = laneX - exitX - 2;
        if (stringWidth(lbl) <= seg) g.text(exitX + 1 + Math.floor((seg - stringWidth(lbl)) / 2) + 1, busY, lbl, LABEL);
        else g.text(exitX + 2, yB + 1, e.label, LABEL);
      }
    }
    g.put(entryX, arrowY, e.arrow ? "▼" : "│", DIAGRAM);
  }

  return g.w > width ? null : g.toLines();
}

function renderFlowLR(f: Flow, ranks: string[][], width: number): Line[] | null {
  sizeNodes(f);
  const rankW = ranks.map((r) => Math.max(...r.map((id) => f.nodes.get(id)!.w)));
  const rankH = ranks.map((r) => r.reduce((a, id) => a + f.nodes.get(id)!.h, 0) + (r.length - 1));
  const canvasH = Math.max(...rankH);

  let x = 0;
  ranks.forEach((r, ri) => {
    let yy = Math.floor((canvasH - rankH[ri]!) / 2);
    for (const id of r) {
      const n = f.nodes.get(id)!;
      n.rank = ri;
      n.x = x + Math.floor((rankW[ri]! - n.w) / 2);
      n.y = yy;
      yy += n.h + 1;
    }
    x += rankW[ri]!;
    if (ri < ranks.length - 1) {
      // gap sized for the longest label on an edge leaving this rank
      let need = 5;
      for (const e of f.edges) {
        if (e.label && f.nodes.get(e.from)!.rank === ri) need = Math.max(need, stringWidth(e.label) + 4);
      }
      x += need;
    }
  });

  const g = new Grid();
  drawNodes(g, f);

  let bend = 0; // stagger vertical segments between adjacent ranks
  let nextLaneY = canvasH + 2; // long/feedback edges stack below the ranks
  for (const e of f.edges) {
    const s = f.nodes.get(e.from)!;
    const t = f.nodes.get(e.to)!;
    const y0 = s.y + Math.floor(s.h / 2);
    const y1 = t.y + Math.floor(t.h / 2);
    const x0 = s.x + s.w - 1; // source right border
    const x1 = t.x; // target left border

    if (e.feedback || t.rank !== s.rank + 1) {
      // Long LR edges use lanes below the ranks. This handles forward
      // rank-skips, self-loops, and cycle-closing feedback without crossing
      // node boxes.
      const self = e.from === e.to;
      const sourceX = self ? s.x + s.w - 2 : s.x + Math.floor(s.w / 2);
      const targetX = self ? t.x + 1 : t.x + Math.floor(t.w / 2);
      const sourceBottom = s.y + s.h - 1;
      const targetBottom = t.y + t.h - 1;
      const left = Math.min(sourceX, targetX);
      const right = Math.max(sourceX, targetX);
      const available = Math.max(4, right - left - 2);
      const labelLines = e.label ? wrapLabelStrict(e.label, available) : [];
      const laneY = nextLaneY;
      nextLaneY += Math.max(2, labelLines.length);
      g.vline(sourceBottom + 1, laneY - 1, sourceX, DIAGRAM);
      g.line(sourceX, laneY, sourceX < targetX ? "└" : "┘", DIAGRAM);
      g.hline(left + 1, right - 1, laneY, DIAGRAM);
      g.line(targetX, laneY, sourceX < targetX ? "┘" : "└", DIAGRAM);
      g.vline(targetBottom + 2, laneY - 1, targetX, DIAGRAM);
      g.put(targetX, targetBottom + 1, e.arrow ? "▲" : "│", DIAGRAM);
      labelLines.forEach((line, i) => {
        const x = left + 1 + Math.max(0, Math.floor((right - left - stringWidth(line)) / 2));
        g.text(x, laneY + i, line, LABEL);
      });
      continue;
    }
    if (y0 === y1) {
      g.hline(x0 + 1, x1 - 2, y0, DIAGRAM);
      g.put(x1 - 1, y0, e.arrow ? "▶" : "─", DIAGRAM);
      if (e.label) {
        const seg = x1 - x0 - 3;
        const lbl = ` ${e.label} `;
        if (stringWidth(lbl) <= seg) g.text(x0 + 1 + Math.floor((seg - stringWidth(lbl)) / 2), y0, lbl, LABEL);
        else g.text(x0 + 2, y0 - 1, e.label, LABEL);
      }
    } else {
      const xm = x0 + 2 + (bend++ % Math.max(1, x1 - x0 - 3));
      g.hline(x0 + 1, xm - 1, y0, DIAGRAM);
      g.line(xm, y0, y0 < y1 ? "┐" : "┘", DIAGRAM);
      g.vline(Math.min(y0, y1) + 1, Math.max(y0, y1) - 1, xm, DIAGRAM);
      g.line(xm, y1, y0 < y1 ? "└" : "┌", DIAGRAM);
      g.hline(xm + 1, x1 - 2, y1, DIAGRAM);
      g.put(x1 - 1, y1, e.arrow ? "▶" : "─", DIAGRAM);
      if (e.label) g.text(xm + 2, y1 > y0 ? y1 - 1 : y1 + 1, e.label, LABEL);
    }
  }

  return g.w > width ? null : g.toLines();
}

// ---- sequence diagrams ----

type SeqItem =
  | { kind: "msg"; from: string; to: string; label: string; dashed: boolean }
  | { kind: "note"; side: "left" | "right" | "over"; a: string; b: string | null; label: string }
  | { kind: "open"; label: string } // loop / opt / alt / critical frame
  | { kind: "divider"; label: string } // else branch inside an alt frame
  | { kind: "close" };

interface Seq {
  actors: { id: string; label: string }[];
  groups: { label: string; first: number; last: number }[];
  items: SeqItem[];
  numbered: boolean;
  maxNest: number;
}

function parseSeq(src: string[]): Seq | null {
  const actors: Seq["actors"] = [];
  const groups: Seq["groups"] = [];
  const items: SeqItem[] = [];
  let numbered = false;
  let depth = 0;
  let maxNest = 0;
  let actorGroup: { label: string; first: number } | null = null;
  const ensure = (id: string, label?: string) => {
    if (!actors.find((a) => a.id === id)) actors.push({ id, label: label ?? id });
  };
  for (const line of src) {
    if (!line) continue;
    if (line === "autonumber") {
      numbered = true;
      continue;
    }
    if (/^(?:activate|deactivate)\b/.test(line)) continue; // activation bars: not drawn
    let m = /^box(?:\s+(.+))?$/.exec(line);
    if (m) {
      if (actorGroup || depth > 0) return null;
      actorGroup = { label: cleanLabel(m[1] ?? ""), first: actors.length };
      continue;
    }
    m = /^(?:participant|actor)\s+([A-Za-z0-9_]+)(?:\s+as\s+(.+))?$/.exec(line);
    if (m) {
      ensure(m[1]!, m[2] ? cleanLabel(m[2]) : undefined);
      continue;
    }
    // Mermaid boxes group participant declarations, not interactions.
    if (actorGroup && line !== "end") return null;
    m = /^(loop|opt|alt|critical)\b\s*(.*)$/.exec(line);
    if (m) {
      items.push({ kind: "open", label: `${m[1]}${m[2] ? ` ${cleanLabel(m[2]!)}` : ""}` });
      maxNest = Math.max(maxNest, ++depth);
      continue;
    }
    m = /^else\b\s*(.*)$/.exec(line);
    if (m) {
      if (depth === 0) return null;
      items.push({ kind: "divider", label: `else${m[1] ? ` ${cleanLabel(m[1]!)}` : ""}` });
      continue;
    }
    if (line === "end") {
      if (actorGroup) {
        if (actors.length === actorGroup.first) return null;
        groups.push({ ...actorGroup, last: actors.length - 1 });
        actorGroup = null;
        continue;
      }
      if (depth === 0) return null;
      items.push({ kind: "close" });
      depth--;
      continue;
    }
    m = /^[Nn]ote\s+(right of|left of|over)\s+([A-Za-z0-9_]+)(?:\s*,\s*([A-Za-z0-9_]+))?\s*:\s*(.*)$/.exec(line);
    if (m) {
      ensure(m[2]!);
      if (m[3]) ensure(m[3]!);
      const side = m[1] === "right of" ? "right" : m[1] === "left of" ? "left" : "over";
      items.push({ kind: "note", side, a: m[2]!, b: m[3] ?? null, label: cleanLabel(m[4] ?? "") });
      continue;
    }
    m = /^([A-Za-z0-9_]+)\s*(--?)(?:>>|>|\)|x)[+-]?\s*([A-Za-z0-9_]+)\s*:\s*(.*)$/.exec(line);
    if (m) {
      ensure(m[1]!);
      ensure(m[3]!);
      items.push({ kind: "msg", from: m[1]!, to: m[3]!, label: cleanLabel(m[4] ?? ""), dashed: m[2] === "--" });
      continue;
    }
    return null; // rect, par, break … → degrade
  }
  if (actorGroup || depth !== 0 || actors.length === 0 || !items.some((i) => i.kind === "msg")) return null;
  return { actors, groups, items, numbered, maxNest };
}

// wrapped note text plus its box width
function noteBox(label: string): { lines: string[]; w: number } {
  const lines = wrapLabel(label, 24);
  return { lines, w: Math.max(...lines.map(stringWidth)) + 4 };
}

function renderSeq(seq: Seq, width: number, forceStrictHeader = false): Line[] | null {
  const idx = new Map(seq.actors.map((a, i) => [a.id, i]));
  const actorCount = seq.actors.length;
  const maxNest = seq.maxNest;
  const frameInset = maxNest > 0 ? 2 * (1 + 2 * maxNest) + 1 : 0;
  const groupEndInset = maxNest === 0
    ? (seq.groups.some((group) => group.first === 0) ? 2 : 0) +
      (seq.groups.some((group) => group.last === actorCount - 1) ? 2 : 0)
    : 0;
  const headerBudget = width - frameInset - groupEndInset;
  const boxesLayoutWidth = (widths: number[]): number => {
    let center = Math.floor(widths[0]! / 2);
    for (let i = 1; i < widths.length; i++) {
      center += Math.ceil(widths[i - 1]! / 2) + Math.ceil(widths[i]! / 2) + 3;
    }
    return center + Math.ceil(widths[widths.length - 1]! / 2);
  };
  const naturalHeaderWidth = boxesLayoutWidth(seq.actors.map((a) => stringWidth(a.label) + 4));
  // Keep existing single-line headers where they fit. For wide diagrams, give
  // every participant an equal, bounded label column and grow boxes vertically.
  const compressedHeader = naturalHeaderWidth > headerBudget;
  const actorLabelWidth = compressedHeader
    ? Math.floor((headerBudget - 4 * actorCount - 4 * (actorCount - 1)) / actorCount)
    : Math.max(...seq.actors.map((a) => stringWidth(a.label)));
  if (compressedHeader && actorLabelWidth < 4) return null;
  let actorLines = seq.actors.map((a) =>
    forceStrictHeader ? wrapLabelStrict(a.label, actorLabelWidth) : wrapLabel(a.label, actorLabelWidth),
  );
  let boxW = actorLines.map((lines) => Math.max(...lines.map(stringWidth)) + 4);
  const wrappedHeaderWidth = () => boxesLayoutWidth(boxW);
  // Prefer whole words; only split long tokens if their combined boxes still
  // exceed the terminal after ordinary wrapping.
  if (wrappedHeaderWidth() > headerBudget) {
    actorLines = seq.actors.map((a) => wrapLabelStrict(a.label, actorLabelWidth));
    boxW = actorLines.map((lines) => Math.max(...lines.map(stringWidth)) + 4);
  }
  const boxH = Math.max(...actorLines.map((lines) => lines.length)) + 2;
  const msgs = seq.items.filter((i): i is Extract<SeqItem, { kind: "msg" }> => i.kind === "msg");

  // Lifeline x-centers fit participant boxes and side notes. Message labels may
  // expand those gaps when the natural layout fits; otherwise they wrap over
  // a compact set of lifelines instead of forcing an arbitrarily wide canvas.
  let cx: number[] = [];
  for (let i = 0; i < seq.actors.length; i++) {
    if (i === 0) {
      cx.push(Math.floor(boxW[0]! / 2));
      continue;
    }
    let x = cx[i - 1]! + Math.ceil(boxW[i - 1]! / 2) + Math.ceil(boxW[i]! / 2) + 3;
    for (const it of seq.items) {
      if (it.kind !== "note" || it.side === "over") continue;
      if (idx.get(it.a)! === (it.side === "right" ? i - 1 : i)) x = Math.max(x, cx[i - 1]! + noteBox(it.label).w + 4);
    }
    cx.push(x);
  }

  const expanded = [...cx];
  for (let i = 1; i < seq.actors.length; i++) {
    expanded[i] = expanded[i - 1]! + (cx[i]! - cx[i - 1]!);
    for (const msg of msgs) {
      const a = idx.get(msg.from)!;
      const b = idx.get(msg.to)!;
      if (Math.max(a, b) === i && Math.abs(a - b) === 1 && msg.label) {
        expanded[i] = Math.max(expanded[i]!, expanded[i - 1]! + stringWidth(msg.label) + 6);
      }
    }
  }
  for (const msg of msgs) {
    const a = idx.get(msg.from)!;
    const b = idx.get(msg.to)!;
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    if (hi - lo >= 2 && msg.label) {
      const need = stringWidth(msg.label) + 6 - (expanded[hi]! - expanded[lo]!);
      if (need > 0) {
        const per = Math.ceil(need / (hi - lo));
        for (let i = lo + 1; i < expanded.length; i++) expanded[i] = expanded[i]! + per * (Math.min(i, hi) - lo);
      }
    }
  }
  // Preserve the spacious historical layout only when every unwrapped item
  // fits too. Header width alone misses overlaid notes and self-message labels,
  // which could otherwise make rendering fail at some *wider* widths.
  const layoutRight = (positions: number[]): number => {
    const outerPad = maxNest > 0 ? 1 + 2 * maxNest : 0;
    const shift = maxNest > 0 ? outerPad + 1 : 0;
    const px = positions.map((x) => x + shift);
    let right = px[px.length - 1]! + Math.ceil(boxW[boxW.length - 1]! / 2) + outerPad;
    for (const group of seq.groups) {
      const groupRight = px[group.last]! + Math.ceil(boxW[group.last]! / 2) + 2;
      right = Math.max(right, groupRight);
    }
    let messageNumber = 0;
    let depth = 0;
    for (const it of seq.items) {
      if (it.kind === "msg") {
        const label = (seq.numbered ? `${++messageNumber}. ` : "") + it.label;
        if (it.from === it.to) right = Math.max(right, px[idx.get(it.from)!]! + 5 + stringWidth(label));
      } else if (it.kind === "note") {
        const ai = idx.get(it.a)!;
        const { w } = noteBox(it.label);
        let x: number;
        if (it.side === "right") x = px[ai]! + 2;
        else if (it.side === "left") x = Math.max(0, px[ai]! - w - 2);
        else {
          const bi = it.b ? idx.get(it.b)! : ai;
          x = Math.max(0, Math.floor((px[ai]! + px[bi]!) / 2) - Math.floor(w / 2));
        }
        right = Math.max(right, x + w);
      } else if (it.kind === "open") {
        const frameLeft = px[0]! - Math.floor(boxW[0]! / 2) - (1 + 2 * (maxNest - depth));
        right = Math.max(right, frameLeft + 2 + stringWidth(` ${it.label} `));
        depth++;
      } else if (it.kind === "close") depth--;
    }
    return right;
  };
  if (!compressedHeader && layoutRight(expanded) <= width) cx = expanded;

  // Interaction frames and participant groups both need room left of the
  // first actor. Use the larger requirement rather than stacking the insets.
  const framePad = (depth: number) => 1 + 2 * (maxNest - depth);
  const firstBoxLeft = cx[0]! - Math.floor(boxW[0]! / 2);
  const frameLeftNeed = maxNest > 0 ? framePad(0) + 1 : 0;
  const groupLeftNeed = seq.groups.some((group) => group.first === 0) ? 2 : 0;
  const shift = Math.max(0, frameLeftNeed, groupLeftNeed) - firstBoxLeft;
  if (shift > 0) for (let i = 0; i < cx.length; i++) cx[i] = cx[i]! + shift;

  const g = new Grid();
  const groupedHeader = seq.groups.length > 0;
  const actorY = groupedHeader ? 2 : 0;
  const groupBottom = actorY + boxH;
  if (groupedHeader) {
    for (const group of seq.groups) {
      const xl = cx[group.first]! - Math.floor(boxW[group.first]! / 2) - 2;
      const xr = cx[group.last]! + Math.ceil(boxW[group.last]! / 2) + 1;
      g.box(xl, 0, xr - xl + 1, groupBottom + 1, false, LABEL);
      if (group.label) g.text(xl + 2, 0, ` ${group.label} `, LABEL);
    }
  }
  seq.actors.forEach((_, i) => {
    const x = cx[i]! - Math.floor(boxW[i]! / 2);
    g.box(x, actorY, boxW[i]!, boxH, false, DIAGRAM);
    actorLines[i]!.forEach((line, j) => {
      g.text(x + Math.floor((boxW[i]! - stringWidth(line)) / 2), actorY + 1 + j, line, {});
    });
  });

  let y = boxH;
  if (groupedHeader) {
    const grouped = new Set(seq.groups.flatMap((group) =>
      Array.from({ length: group.last - group.first + 1 }, (_, i) => group.first + i)
    ));
    seq.actors.forEach((_, i) => g.put(cx[i]!, groupBottom, grouped.has(i) ? "┬" : "│", DIAGRAM));
    y = groupBottom + 1;
  }
  const lifelinesAt = (yy: number) => seq.actors.forEach((_, i) => g.line(cx[i]!, yy, "│", theme.rule));
  const lifelines = () => lifelinesAt(y);
  const frameX = (depth: number): [number, number] => [
    cx[0]! - Math.floor(boxW[0]! / 2) - framePad(depth), // ≥ 1: cx was shifted for framePad(0)
    cx[cx.length - 1]! + Math.ceil(boxW[boxW.length - 1]! / 2) + framePad(depth),
  ];

  const frames: { label: string; y0: number; depth: number }[] = [];
  let mi = 0;
  for (const it of seq.items) {
    if (it.kind === "open") {
      frames.push({ label: it.label, y0: y, depth: frames.length });
      y++; // reserved: the frame's top border lands here at close
      continue;
    }
    if (it.kind === "divider") {
      const f = frames[frames.length - 1];
      if (f) {
        const [xl, xr] = frameX(f.depth);
        for (let x = xl + 1; x < xr; x++) g.put(x, y, "╌", LABEL);
        g.text(xl + 2, y, ` ${it.label} `, LABEL);
      }
      y++;
      continue;
    }
    if (it.kind === "close") {
      const f = frames.pop();
      if (f) {
        const [xl, xr] = frameX(f.depth);
        g.box(xl, f.y0, xr - xl + 1, y - f.y0 + 1, false, LABEL);
        g.text(xl + 2, f.y0, ` ${f.label} `, LABEL);
      }
      y++;
      continue;
    }
    if (it.kind === "note") {
      const ai = idx.get(it.a)!;
      const { lines, w } = noteBox(it.label);
      const h = lines.length + 2;
      let x: number;
      if (it.side === "right") x = cx[ai]! + 2;
      else if (it.side === "left") x = Math.max(0, cx[ai]! - w - 2);
      else {
        const bi = it.b ? idx.get(it.b)! : ai;
        const mid = Math.floor((cx[ai]! + cx[bi]!) / 2);
        x = Math.max(0, mid - Math.floor(w / 2));
      }
      x = Math.min(x, Math.max(0, width - w));
      for (let k = 0; k < h; k++) lifelinesAt(y + k);
      g.box(x, y, w, h, false, LABEL);
      for (let yy = 1; yy < h - 1; yy++) for (let xx = 1; xx < w - 1; xx++) g.put(x + xx, y + yy, " ", {});
      lines.forEach((ln, i) => g.text(x + 2, y + 1 + i, ln, {}));
      y += h;
      continue;
    }

    // message
    const msg = it;
    const a = idx.get(msg.from)!;
    const b = idx.get(msg.to)!;
    const label = (seq.numbered ? `${++mi}. ` : "") + msg.label;

    if (a === b) {
      // Self message: a little loop beside the lifeline. Wrap long labels in
      // the remaining canvas; if this actor is near the right edge, mirror the
      // loop to use the larger space on the left.
      const rightRoom = width - (cx[a]! + 5);
      const leftRoom = cx[a]! - 5;
      const right = rightRoom >= 4 || rightRoom >= leftRoom;
      const labelLines = wrapLabelStrict(label, Math.max(4, right ? rightRoom : leftRoom));
      for (const line of labelLines) {
        lifelines();
        g.text(right ? cx[a]! + 5 : Math.max(0, cx[a]! - 5 - stringWidth(line)), y, line, LABEL);
        y++;
      }
      lifelines();
      if (right) {
        g.hline(cx[a]! + 1, cx[a]! + 2, y, DIAGRAM);
        g.line(cx[a]! + 3, y, "┐", DIAGRAM);
      } else {
        g.hline(cx[a]! - 2, cx[a]! - 1, y, DIAGRAM);
        g.line(cx[a]! - 3, y, "┌", DIAGRAM);
      }
      y++;
      lifelines();
      if (right) {
        g.put(cx[a]! + 1, y, "◀", DIAGRAM);
        g.hline(cx[a]! + 2, cx[a]! + 2, y, DIAGRAM);
        g.line(cx[a]! + 3, y, "┘", DIAGRAM);
      } else {
        g.put(cx[a]! - 1, y, "▶", DIAGRAM);
        g.hline(cx[a]! - 2, cx[a]! - 2, y, DIAGRAM);
        g.line(cx[a]! - 3, y, "└", DIAGRAM);
      }
      y++;
      continue;
    }

    const [lo, hi] = [Math.min(cx[a]!, cx[b]!), Math.max(cx[a]!, cx[b]!)];
    const labelLines = wrapLabelStrict(label, Math.max(4, hi - lo - 2));
    for (const line of labelLines) {
      lifelines();
      if (line) g.text(lo + 1 + Math.floor((hi - lo - 1 - stringWidth(line)) / 2), y, line, msg.dashed ? LABEL : {});
      y++;
    }
    lifelines();
    for (let x = lo + 1; x < hi; x++) g.put(x, y, msg.dashed ? "╌" : "─", DIAGRAM);
    g.put(cx[b]! > cx[a]! ? hi - 1 : lo + 1, y, cx[b]! > cx[a]! ? "▶" : "◀", DIAGRAM);
    y++;
  }
  lifelines();

  if (g.w > width) return compressedHeader && !forceStrictHeader ? renderSeq(seq, width, true) : null;
  return g.toLines();
}

// ---- pie charts ----

interface Pie {
  title: string;
  entries: { label: string; value: number }[];
}

function parsePie(src: string[], title: string): Pie | null {
  const entries: Pie["entries"] = [];
  for (const line of src) {
    if (!line) continue;
    const t = /^title\s+(.+)$/.exec(line);
    if (t) {
      title = cleanLabel(t[1]!);
      continue;
    }
    if (/^(accTitle|accDescr)\b/.test(line)) continue;
    const m = /^"([^"]*)"\s*:\s*([0-9.]+)$/.exec(line);
    if (!m) return null;
    entries.push({ label: m[1]!, value: Number(m[2]) });
  }
  if (entries.length === 0) return null;
  return { title, entries };
}

// Drawn like the image cell art, one notch simpler: a rasterized disc where
// one flat palette color per slice, boundaries anti-aliased with quadrants.
const PIE_R = 10; // disc radius in cells horizontally; rows count half (cell ≈ 1:2)
const QUAD = " ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█"; // index = 2×2 subpixel bits (1=TL 2=TR 4=BL 8=BR)
const paletteStyle = (i: number): Style => ({ fg: theme.palette[i % theme.palette.length]! });

function renderPie(p: Pie, width: number): Line[] | null {
  const total = p.entries.reduce((a, e) => a + e.value, 0);
  if (total <= 0) return null;
  // cumulative fraction boundaries, clockwise from 12 o'clock; the last is
  // pinned to 1 so the mapping stays total despite float residue
  const bounds: number[] = [];
  let acc = 0;
  for (const e of p.entries) bounds.push((acc += e.value / total));
  bounds[bounds.length - 1] = 1;
  const slice = (frac: number) => bounds.findIndex((b) => frac < b);

  const g = new Grid();
  let y0 = 0;
  if (p.title) {
    g.text(Math.max(0, PIE_R - Math.floor(stringWidth(p.title) / 2)), 0, p.title, { bold: true });
    y0 = 2;
  }
  // 2×2 subsampled disc — rim and slice boundaries smooth into quadrant
  // blocks, a round pie instead of a staircase
  const rows = PIE_R + 1;
  for (let cy = 0; cy < rows; cy++) {
    for (let x = 0; x <= 2 * PIE_R; x++) {
      // slice membership per subpixel — wedge boundaries get the same 2×2
      // anti-aliasing as the rim, so thin slices converge at the center
      let bits = 0;
      const sub: number[] = [-1, -1, -1, -1];
      for (let sy = 0; sy < 2; sy++) {
        for (let sx = 0; sx < 2; sx++) {
          const dx = x + 0.25 + sx * 0.5 - (PIE_R + 0.5);
          const dy = (cy + 0.25 + sy * 0.5 - rows / 2) * 2; // cells are twice as tall as wide
          if (dx * dx + dy * dy > PIE_R * PIE_R) continue;
          const bit = sy * 2 + sx;
          bits |= 1 << bit;
          const frac = (Math.atan2(dx, -dy) / (2 * Math.PI) + 1) % 1;
          sub[bit] = slice(frac);
        }
      }
      if (bits === 0) continue;
      const count = new Map<number, number>();
      for (const s of sub) if (s >= 0) count.set(s, (count.get(s) ?? 0) + 1);
      const ranked = [...count.entries()].sort((p, q) => q[1] - p[1]).map((e) => e[0]);
      const a = ranked[0]!;
      if (count.size === 1 || bits !== 0b1111) {
        // one slice, or a rim cell: quadrant shape in the majority color
        g.put(x, y0 + cy, QUAD[bits]!, paletteStyle(a));
        continue;
      }
      // interior boundary cell: majority slice as a quadrant shape over the
      // runner-up's color as background
      let bitsA = 0;
      for (let k = 0; k < 4; k++) if (sub[k] === a) bitsA |= 1 << k;
      g.put(x, y0 + cy, QUAD[bitsA]!, { ...paletteStyle(a), bg: bgOf(theme.palette[ranked[1]! % theme.palette.length]!) });
    }
  }
  // legend, vertically centered beside the disc
  const lx = 2 * PIE_R + 4;
  const ly = y0 + Math.max(0, Math.floor((rows - p.entries.length) / 2));
  p.entries.forEach((e, i) => {
    const pct = ((e.value / total) * 100).toFixed(total === 100 ? 0 : 1).replace(/\.0$/, "");
    g.text(lx, ly + i, "██", paletteStyle(i));
    g.text(lx + 3, ly + i, `${e.label} — ${e.value} (${pct}%)`, {});
  });

  return g.w > width ? null : g.toLines();
}

// ---- git graphs ----

type GitEvent =
  | { t: "commit"; tag?: string; id?: string }
  | { t: "branch"; name: string }
  | { t: "checkout"; name: string }
  | { t: "merge"; name: string };

function parseGit(src: string[]): GitEvent[] | null {
  const events: GitEvent[] = [];
  for (const line of src) {
    if (!line) continue;
    if (/^commit\b/.test(line)) {
      const tag = /tag:\s*"([^"]*)"/.exec(line)?.[1];
      const id = /id:\s*"([^"]*)"/.exec(line)?.[1];
      events.push({ t: "commit", tag, id });
      continue;
    }
    let m = /^branch\s+([\w/.-]+)/.exec(line);
    if (m) {
      events.push({ t: "branch", name: m[1]! });
      continue;
    }
    m = /^(?:checkout|switch)\s+([\w/.-]+)/.exec(line);
    if (m) {
      events.push({ t: "checkout", name: m[1]! });
      continue;
    }
    m = /^merge\s+([\w/.-]+)/.exec(line);
    if (m) {
      events.push({ t: "merge", name: m[1]! });
      continue;
    }
    return null; // cherry-pick, tags on own lines … → degrade
  }
  return events.length ? events : null;
}

// Rails, one row per branch, time flowing right; ● commits colored per lane,
// forks drop down from the parent, merges climb back with box corners.
function renderGit(events: GitEvent[], width: number): Line[] | null {
  const lanes = ["main"];
  const fork = new Map<string, { from: string; x: number }>();
  interface Node { branch: string; col: number; id: string; tag?: string; mergeFrom?: string; mergeFromX?: number }
  // deterministic mermaid-style short hashes (real randomness would churn output)
  const autoId = (col: number) => (Bun.hash(`commit-${col}`) as bigint).toString(16).padStart(4, "0").slice(0, 4);
  const nodes: Node[] = [];
  let cur = "main";
  let cols = 0;
  for (const e of events) {
    if (e.t === "commit") {
      nodes.push({ branch: cur, col: cols, id: e.id ?? autoId(cols), tag: e.tag });
      cols++;
    }
    else if (e.t === "branch") {
      if (lanes.includes(e.name)) return null;
      const parentHead = nodes.findLast((n) => n.branch === cur);
      if (!parentHead) return null; // branch before any commit: degrade
      lanes.push(e.name);
      fork.set(e.name, { from: cur, x: parentHead.col });
      cur = e.name;
    } else if (e.t === "checkout") {
      if (!lanes.includes(e.name)) return null;
      cur = e.name;
    } else {
      const mergedHead = nodes.findLast((n) => n.branch === e.name);
      if (!mergedHead || e.name === cur) return null;
      nodes.push({ branch: cur, col: cols, id: autoId(cols), mergeFrom: e.name, mergeFromX: mergedHead.col });
      cols++;
    }
  }
  if (nodes.length === 0) return null;

  const labelW = Math.max(...lanes.map(stringWidth)) + 2;
  const hasTags = nodes.some((n) => n.tag);
  // first lane carries its ids ABOVE the rail (tags above those), later lanes
  // carry ids below — the gap between rails stays pure connector space
  const y0 = hasTags ? 2 : 1;
  // columns wide enough for the id labels under the nodes; lanes 3 rows apart
  const step = Math.max(3, ...nodes.map((n) => stringWidth(n.id) + 2));
  const xOf = (col: number) => labelW + col * step;
  const rowOf = (branch: string) => y0 + lanes.indexOf(branch) * 3;
  const laneStyle = (branch: string): Style => paletteStyle(lanes.indexOf(branch));

  const g = new Grid();
  lanes.forEach((name) => g.text(0, rowOf(name), name, laneStyle(name)));

  const lastX = new Map<string, number>();
  for (const n of nodes) {
    const x = xOf(n.col);
    const r = rowOf(n.branch);
    const style = laneStyle(n.branch);
    const prev = lastX.get(n.branch);
    if (prev !== undefined) g.hline(prev + 1, x - 1, r, style);
    else if (fork.has(n.branch)) {
      // first commit on the branch: drop from the fork point
      const f = fork.get(n.branch)!;
      const fx = xOf(f.x);
      const fr = rowOf(f.from);
      g.vline(fr + 1, r - 1, fx, style);
      g.line(fx, r, "└", style);
      g.hline(fx + 1, x - 1, r, style);
    }
    if (n.mergeFrom !== undefined) {
      // extend the merged lane to this column, then climb to the merge node
      const mr = rowOf(n.mergeFrom);
      const mx = xOf(n.mergeFromX!);
      const mStyle = laneStyle(n.mergeFrom);
      g.hline(mx + 1, x - 1, mr, mStyle);
      g.line(x, mr, mr > r ? "┘" : "┐", mStyle);
      g.vline(Math.min(mr, r) + 1, Math.max(mr, r) - 1, x, mStyle);
    }
    g.put(x, r, n.mergeFrom !== undefined ? "◉" : "●", style);
    if (n.tag) g.text(x - Math.floor(stringWidth(n.tag) / 2), r - (lanes.indexOf(n.branch) === 0 ? 2 : 1), n.tag, LABEL);
    lastX.set(n.branch, x);
  }
  // ids in a second pass so connectors never cover them: above the first
  // lane, below the rest
  for (const n of nodes) {
    const x = xOf(n.col);
    const dy = lanes.indexOf(n.branch) === 0 ? -1 : 1;
    g.text(x - Math.floor(stringWidth(n.id) / 2), rowOf(n.branch) + dy, n.id, LABEL);
  }

  return g.w > width ? null : g.toLines();
}

// ---- entry ----

export function mermaidToLines(text: string, width: number): Line[] | null {
  const lines = text.split("\n");
  const first = (lines.find((l) => l.replace(/%%.*$/, "").trim() !== "") ?? "").trim();
  // comments and edge whitespace die here once, not in every parser
  const rest = lines.slice(lines.indexOf(first) + 1).map((l) => l.replace(/%%.*$/, "").trim());

  const flowHead = /^(?:graph|flowchart)\s+(TD|TB|LR)\s*;?$/.exec(first);
  if (flowHead) {
    const f = parseFlow(rest, flowHead[1] === "LR" ? "LR" : "TD");
    if (!f) return null;
    const rank = rankNodes(f);
    for (const n of f.nodes.values()) n.rank = rank.get(n.id)!;
    const ranks = orderRanks(f, rank);
    if (f.dir === "LR") {
      const horizontal = renderFlowLR(f, ranks, width);
      if (horizontal) return horizontal;
      // Dense LR architectures often fit a terminal only when rotated. Keep
      // the same topology and arrows, using TD as a responsive fallback.
    }
    return renderFlowTD(f, ranks, width);
  }
  if (/^sequenceDiagram\s*$/.test(first)) {
    const s = parseSeq(rest);
    return s ? renderSeq(s, width) : null;
  }
  const pieHead = /^pie(?:\s+showData)?(?:\s+title\s+(.+))?$/.exec(first);
  if (pieHead) {
    const p = parsePie(rest, pieHead[1] ? cleanLabel(pieHead[1]) : "");
    return p ? renderPie(p, width) : null;
  }
  if (/^gitGraph\s*(?:LR:?|TB:?)?\s*:?$/.test(first)) {
    const ev = parseGit(rest);
    return ev ? renderGit(ev, width) : null;
  }
  return null;
}
