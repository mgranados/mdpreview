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

  // x0..x1 / y0..y1 inclusive; an inverted range is an empty segment
  hline(x0: number, x1: number, y: number, style: Style, ch = "─") {
    for (let x = x0; x <= x1; x++) this.line(x, y, ch, style);
  }

  vline(y0: number, y1: number, x: number, style: Style) {
    for (let y = y0; y <= y1; y++) this.line(x, y, "│", style);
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
  labelOnly: boolean;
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
  arrowStart: boolean;
  arrowEnd: boolean;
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
// and their bidirectional `<...>` forms, each optionally followed by a
// `|text|` label. Named groups: positional indices here caused a real bug once
// (labels silently read the wrong group).
const EDGE_RE =
  /^\s*(?<startArrow><)?(?:--\s+(?<midLabel>[^->][^-]*?)\s+--(?<midArrow>>?)|-\.\s+(?<dotLabel>.+?)\s+\.-(?<dotArrow>>?)|(?<plain>-{2,3}>?|={2,3}>?|-\.+->?|-\.+-))\s*(?:\|(?<pipeLabel>[^|]*)\|)?\s*/;

function cleanLabel(raw: string): string {
  let t = raw.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) t = t.slice(1, -1);
  return t.replace(/<br\s*\/?>/gi, " ").replace(/<\/?(?:b|strong|i|em)>/gi, "").trim();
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
  const groupIds = new Set<string>();

  const ensure = (id: string, shape?: string): void => {
    let n = nodes.get(id);
    if (!n) {
      n = { id, label: [id], rounded: false, labelOnly: false, w: 0, h: 0, x: 0, y: 0, rank: 0 };
      nodes.set(id, n);
    }
    if (shape) {
      const inner = shape.startsWith("[(") && shape.endsWith(")]")
        ? shape.slice(2, -2)
        : shape.replace(/^(\(\(|\[\[|[[({>])/, "").replace(/(\)\)|\]\]|[\])}])$/, "");
      n.label = wrapLabel(cleanLabel(inner) || id);
      n.rounded = !shape.startsWith("[") || shape.startsWith("[("); // database and non-rect shapes render rounded
    }
  };

  for (const rawLine of src) {
    const line = rawLine.replace(/;$/, "");
    if (!line) continue;
    if (/^(classDef|class|style|linkStyle|click|accTitle|accDescr)\b/.test(line)) continue;
    // Group frames are flattened for terminal layout, while their contents and
    // topology remain intact. Nested direction hints do not change the global
    // terminal orientation.
    const sub = /^subgraph\b\s*([^\s[]*)/.exec(line);
    if (sub) {
      groupDepth++;
      if (sub[1]) groupIds.add(sub[1]);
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
      const arrowStart = gr.startArrow === "<";
      const arrowEnd = gr.midArrow === ">" || gr.dotArrow === ">" || (gr.plain ?? "").endsWith(">");
      const next = readGroup();
      if (!next) return null;
      for (const a of group) {
        for (const b of next) edges.push({ from: a, to: b, label, arrowStart, arrowEnd, feedback: false });
      }
      group = next;
    }
  }
  if (groupDepth !== 0 || nodes.size === 0) return null;
  // An edge to a subgraph itself would need the group frame drawn; degrade
  // rather than invent a node named after the group.
  for (const id of groupIds) if (nodes.has(id)) return null;
  return { dir, nodes, edges };
}

const MAX_INLINE_EDGE_LABEL = 60;

// Very long edge annotations do not have enough horizontal room in a terminal
// and can collide with neighbouring lanes. Promote them to unboxed label rows
// in the graph so they wrap without changing or dropping their text.
function expandLongEdgeLabels(f: Flow): void {
  const expanded: FlowEdge[] = [];
  let serial = 0;
  for (const e of f.edges) {
    if (stringWidth(e.label) <= MAX_INLINE_EDGE_LABEL) {
      expanded.push(e);
      continue;
    }
    let id: string;
    do id = `__edge_label_${serial++}`;
    while (f.nodes.has(id));
    f.nodes.set(id, {
      id,
      label: wrapLabel(e.label),
      rounded: false,
      labelOnly: true,
      w: 0,
      h: 0,
      x: 0,
      y: 0,
      rank: 0,
    });
    expanded.push(
      { from: e.from, to: id, label: "", arrowStart: e.arrowStart, arrowEnd: false, feedback: false },
      { from: id, to: e.to, label: "", arrowStart: false, arrowEnd: e.arrowEnd, feedback: false },
    );
  }
  f.edges = expanded;
}

// ---- flowchart layout ----

// Split the edges into an acyclic backbone and feedback edges with one
// iterative DFS: an edge into a node still on the stack closes a cycle. Then
// rank by longest path over the backbone (Kahn's algorithm). Both passes are
// O(V + E) and recursion-free, so a long chain declared target-first costs
// the same as one declared in order and cannot overflow the stack.
function rankNodes(f: Flow): Map<string, number> {
  const out = new Map<string, FlowEdge[]>();
  for (const id of f.nodes.keys()) out.set(id, []);
  for (const e of f.edges) {
    e.feedback = false;
    out.get(e.from)!.push(e);
  }
  const state = new Map<string, "open" | "done">();
  for (const root of f.nodes.keys()) {
    if (state.has(root)) continue;
    state.set(root, "open");
    const stack = [{ id: root, next: 0 }];
    while (stack.length > 0) {
      const top = stack[stack.length - 1]!;
      const edges = out.get(top.id)!;
      if (top.next === edges.length) {
        state.set(top.id, "done");
        stack.pop();
        continue;
      }
      const e = edges[top.next++]!;
      const s = state.get(e.to);
      if (s === "open") e.feedback = true;
      else if (s === undefined) {
        state.set(e.to, "open");
        stack.push({ id: e.to, next: 0 });
      }
    }
  }

  const rank = new Map<string, number>();
  const pending = new Map<string, number>(); // unranked predecessors left
  for (const id of f.nodes.keys()) {
    rank.set(id, 0);
    pending.set(id, 0);
  }
  for (const e of f.edges) if (!e.feedback) pending.set(e.to, pending.get(e.to)! + 1);
  const queue = [...f.nodes.keys()].filter((id) => pending.get(id) === 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!;
    for (const e of out.get(id)!) {
      if (e.feedback) continue;
      rank.set(e.to, Math.max(rank.get(e.to)!, rank.get(id)! + 1));
      const left = pending.get(e.to)! - 1;
      pending.set(e.to, left);
      if (left === 0) queue.push(e.to);
    }
  }
  return rank;
}

// Order nodes within each rank by the average position of their predecessors
// (two barycenter passes) — the cheap end of Sugiyama crossing reduction.
function orderRanks(f: Flow, rank: Map<string, number>): string[][] {
  let maxRank = 0;
  for (const r of rank.values()) maxRank = Math.max(maxRank, r);
  const ranks: string[][] = Array.from({ length: maxRank + 1 }, () => []);
  for (const id of f.nodes.keys()) ranks[rank.get(id)!]!.push(id);
  const preds = new Map<string, string[]>();
  for (const id of f.nodes.keys()) preds.set(id, []);
  for (const e of f.edges) if (!e.feedback) preds.get(e.to)!.push(e.from);
  for (let pass = 0; pass < 2; pass++) {
    for (let r = 1; r < ranks.length; r++) {
      const pos = new Map(ranks[r - 1]!.map((id, i) => [id, i]));
      const bary = (id: string): number => {
        const ps = preds.get(id)!.filter((p) => pos.has(p)).map((p) => pos.get(p)!);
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
    if (!n.labelOnly) g.box(n.x, n.y, n.w, n.h, n.rounded, DIAGRAM);
    n.label.forEach((ln, i) => g.text(n.x + 2 + Math.floor((n.w - 4 - stringWidth(ln)) / 2), n.y + 1 + i, ln, n.labelOnly ? LABEL : {}));
  }
}

function renderFlowTD(f: Flow, ranks: string[][], width: number): Line[] | null {
  const GAP = 3; // rows between ranks: departure │, bus ─, arrow ▼
  sizeNodes(f);
  const rankH = ranks.map((r) => Math.max(...r.map((id) => f.nodes.get(id)!.h)));
  const rankW = ranks.map((r) => r.reduce((a, id) => a + f.nodes.get(id)!.w, 0) + 3 * (r.length - 1));
  const canvasW = Math.max(...rankW);
  // Feedback enters its target from the right when nothing sits beside it.
  // Otherwise it comes in over the top on a row of its own, so it never runs
  // through a sibling's box or merges into the rank's shared bus.
  const rightmost = (n: FlowNode) => ranks[n.rank]![ranks[n.rank]!.length - 1] === n.id;
  const fromTop = (e: FlowEdge) => e.feedback && !rightmost(f.nodes.get(e.to)!);
  const extra = ranks.map((_, ri) => (f.edges.some((e) => fromTop(e) && f.nodes.get(e.to)!.rank === ri) ? 1 : 0));

  const rankTop: number[] = [];
  let y = extra[0]! * 2;
  ranks.forEach((r, ri) => {
    if (ri > 0) y += rankH[ri - 1]! + GAP + extra[ri]!;
    rankTop.push(y);
    let x = Math.floor((canvasW - rankW[ri]!) / 2);
    for (const id of r) {
      const n = f.nodes.get(id)!;
      n.x = x;
      n.y = y;
      x += n.w + 3;
    }
  });

  const g = new Grid();
  drawNodes(g, f);

  let nextLaneX = canvasW + 2; // long and feedback edges each take a lane right of the canvas
  // a lane edge's label rides its bus segment, else sits beside the departure stroke
  const laneLabel = (e: FlowEdge, exitX: number, laneX: number, busY: number) => {
    if (!e.label) return;
    const lbl = ` ${e.label} `;
    const seg = laneX - exitX - 2;
    if (stringWidth(lbl) <= seg) g.text(exitX + 2 + Math.floor((seg - stringWidth(lbl)) / 2), busY, lbl, LABEL);
    else g.text(exitX + 2, busY - 1, e.label, LABEL);
  };

  for (const e of f.edges) {
    const s = f.nodes.get(e.from)!;
    const t = f.nodes.get(e.to)!;
    const exitX = s.x + Math.floor(s.w / 2);
    const entryX = t.x + Math.floor(t.w / 2);
    // The bus runs under the whole rank: a shorter sibling's departure stroke
    // is simply longer, and no line has to cross a taller neighbour's box.
    const busY = rankTop[s.rank]! + rankH[s.rank]! + 1;
    const arrowY = t.y - 1;
    g.vline(s.y + s.h + (e.arrowStart ? 1 : 0), busY - 1, exitX, DIAGRAM);
    if (e.arrowStart) g.put(exitX, s.y + s.h, "▲", DIAGRAM);

    if (e.feedback) {
      const laneX = nextLaneX;
      nextLaneX += 2;
      g.line(exitX, busY, "└", DIAGRAM);
      g.hline(exitX + 1, laneX - 1, busY, DIAGRAM);
      g.line(laneX, busY, "┘", DIAGRAM);
      if (fromTop(e)) {
        const tBusY = t.y - 2;
        g.vline(tBusY + 1, busY - 1, laneX, DIAGRAM);
        g.line(laneX, tBusY, "┐", DIAGRAM);
        g.hline(entryX + 1, laneX - 1, tBusY, DIAGRAM);
        g.line(entryX, tBusY, "┌", DIAGRAM);
        g.put(entryX, arrowY, e.arrowEnd ? "▼" : "│", DIAGRAM);
      } else {
        const targetY = t.y + Math.floor(t.h / 2);
        const targetRight = t.x + t.w - 1;
        g.vline(targetY + 1, busY - 1, laneX, DIAGRAM);
        g.line(laneX, targetY, "┐", DIAGRAM);
        g.hline(targetRight + 2, laneX - 1, targetY, DIAGRAM);
        g.put(targetRight + 1, targetY, e.arrowEnd ? "◀" : "─", DIAGRAM);
      }
      laneLabel(e, exitX, laneX, busY);
      continue;
    }

    if (t.rank === s.rank + 1) {
      if (exitX === entryX) {
        g.vline(busY, arrowY - 1, exitX, DIAGRAM);
      } else {
        g.line(exitX, busY, exitX < entryX ? "└" : "┘", DIAGRAM);
        g.hline(Math.min(exitX, entryX) + 1, Math.max(exitX, entryX) - 1, busY, DIAGRAM);
        g.line(entryX, busY, exitX < entryX ? "┐" : "┌", DIAGRAM);
        if (busY + 1 <= arrowY - 1) g.vline(busY + 1, arrowY - 1, entryX, DIAGRAM);
      }
      if (e.label) {
        const seg = Math.abs(entryX - exitX) - 2;
        const lbl = ` ${e.label} `;
        // straight edges label beside the departure stroke — keeps the shared
        // bus row free for sibling edges' lines and labels
        if (exitX === entryX) g.text(exitX + 2, busY - 1, e.label, LABEL);
        else if (stringWidth(lbl) <= seg)
          g.text(Math.min(exitX, entryX) + 2 + Math.floor((seg - stringWidth(lbl)) / 2), busY, lbl, LABEL);
        else g.text(exitX + (exitX < entryX ? 2 : -stringWidth(e.label) - 2), busY - 1, e.label, LABEL);
      }
    } else {
      // long edge: out to a side lane, down, back in above the target
      const laneX = nextLaneX;
      nextLaneX += 2;
      const tBusY = t.y - 2;
      g.line(exitX, busY, "└", DIAGRAM);
      g.hline(exitX + 1, laneX - 1, busY, DIAGRAM);
      g.line(laneX, busY, "┐", DIAGRAM);
      g.vline(busY + 1, tBusY - 1, laneX, DIAGRAM);
      g.line(laneX, tBusY, "┘", DIAGRAM);
      g.hline(entryX + 1, laneX - 1, tBusY, DIAGRAM);
      g.line(entryX, tBusY, "┌", DIAGRAM);
      laneLabel(e, exitX, laneX, busY);
    }
    g.put(entryX, arrowY, e.arrowEnd ? "▼" : "│", DIAGRAM);
  }

  return g.w > width ? null : g.toLines();
}

function renderFlowLR(f: Flow, ranks: string[][], width: number): Line[] | null {
  sizeNodes(f);
  const laneEdge = (e: FlowEdge) => e.feedback || f.nodes.get(e.to)!.rank !== f.nodes.get(e.from)!.rank + 1;
  const rankW = ranks.map((r) => Math.max(...r.map((id) => f.nodes.get(id)!.w)));
  const rankH = ranks.map((r) => r.reduce((a, id) => a + f.nodes.get(id)!.h, 0) + (r.length - 1));
  const canvasH = Math.max(...rankH);

  // columns: the gap after a rank fits the longest label on a straight edge
  // leaving it (lane edges carry their labels along the lane instead)
  let x = 0;
  ranks.forEach((r, ri) => {
    for (const id of r) {
      const n = f.nodes.get(id)!;
      n.x = x + Math.floor((rankW[ri]! - n.w) / 2);
    }
    x += rankW[ri]!;
    if (ri < ranks.length - 1) {
      let need = 5;
      for (const e of f.edges) {
        if (e.label && !laneEdge(e) && f.nodes.get(e.from)!.rank === ri) need = Math.max(need, stringWidth(e.label) + 4);
      }
      x += need;
    }
  });

  // Rank skips, feedback and self-loops run along lanes below (or above) the
  // ranks. A lane below needs both endpoints lowest in their ranks so the
  // verticals reach it through empty space; a lane above needs them highest.
  // Anything else is left to the TD fallback, which routes around the side.
  interface Lane {
    e: FlowEdge;
    s: FlowNode;
    t: FlowNode;
    above: boolean;
    span: number;
    px: number; // departure column
    qx: number; // arrival column
    y: number;
    depth: number; // 0 nearest the ranks
    lines: string[];
    place: "line" | "beside" | "below";
    at: number; // column of a label riding the lane
  }
  const centre = (n: FlowNode) => n.x + Math.floor(n.w / 2);
  const atEdge = (n: FlowNode, last: boolean) => ranks[n.rank]![last ? ranks[n.rank]!.length - 1 : 0] === n.id;
  const lanes: Lane[] = [];
  for (const e of f.edges) {
    if (!laneEdge(e)) continue;
    const s = f.nodes.get(e.from)!;
    const t = f.nodes.get(e.to)!;
    let above: boolean;
    if (atEdge(s, true) && atEdge(t, true)) above = false;
    else if (atEdge(s, false) && atEdge(t, false)) above = true;
    else return null;
    lanes.push({ e, s, t, above, span: Math.abs(centre(t) - centre(s)), px: 0, qx: 0, y: 0, depth: 0, lines: [], place: "line", at: 0 });
  }

  // Ports: every lane end gets its own column on the node's border, so two
  // lanes sharing a node stay tellable apart. Shorter spans take the lanes
  // nearest the ranks. At a node, lanes reaching left sit left of lanes
  // reaching right, deeper ones outermost, so nested spans never cross.
  interface Port { kind: "selfL" | "L" | "R" | "selfR"; depth: number; set: (x: number) => void }
  const ports = new Map<string, { n: FlowNode; list: Port[] }>();
  const request = (n: FlowNode, above: boolean, port: Port) => {
    const key = `${above}:${n.id}`;
    if (!ports.has(key)) ports.set(key, { n, list: [] });
    ports.get(key)!.list.push(port);
  };
  const sides = [false, true].map((above) => lanes.filter((l) => l.above === above).sort((a, b) => a.span - b.span));
  for (const side of sides) {
    side.forEach((lane, depth) => {
      const { s, t, above } = lane;
      lane.depth = depth;
      const from = (x: number) => (lane.px = x);
      const to = (x: number) => (lane.qx = x);
      if (s === t) {
        request(s, above, { kind: "selfR", depth, set: from });
        request(s, above, { kind: "selfL", depth, set: to });
      } else if (centre(s) < centre(t)) {
        request(s, above, { kind: "R", depth, set: from });
        request(t, above, { kind: "L", depth, set: to });
      } else {
        request(s, above, { kind: "L", depth, set: from });
        request(t, above, { kind: "R", depth, set: to });
      }
    });
  }
  for (const { n, list } of ports.values()) {
    const of = (kind: Port["kind"]) => list.filter((p) => p.kind === kind);
    const selfL = of("selfL");
    const selfR = of("selfR");
    const lo = n.x + 1;
    const hi = n.x + n.w - 2;
    selfL.forEach((p, i) => p.set(lo + i));
    selfR.forEach((p, i) => p.set(hi - i));
    const mid = [...of("L").sort((a, b) => a.depth - b.depth), ...of("R").sort((a, b) => b.depth - a.depth)];
    if (mid.length === 0) continue;
    const mlo = lo + (selfL.length ? selfL.length + 1 : 0);
    const mhi = hi - (selfR.length ? selfR.length + 1 : 0);
    const room = mhi - mlo + 1;
    if (mid.length > room) return null;
    const step = 2 * mid.length - 1 <= room ? 2 : 1;
    const start = mlo + Math.floor((room - ((mid.length - 1) * step + 1)) / 2);
    mid.forEach((p, i) => p.set(start + i * step));
  }

  // A label rides the lane where it fits between the corners clear of any
  // deeper lane's vertical, sits past the far corner when the canvas has
  // room, and otherwise wraps under the lane.
  const lineSpot = (lane: Lane, lw: number): number | null => {
    const lx = Math.min(lane.px, lane.qx);
    const rx = Math.max(lane.px, lane.qx);
    const blocked: number[] = [];
    for (const o of lanes) {
      if (o.above !== lane.above || o.depth <= lane.depth) continue;
      for (const c of [o.px, o.qx]) if (c > lx && c < rx) blocked.push(c);
    }
    const clear = (x0: number) => x0 >= lx + 1 && x0 + lw <= rx && !blocked.some((c) => c >= x0 && c < x0 + lw);
    const centre = lx + 1 + Math.floor((rx - lx - 1 - lw) / 2);
    for (let d = 0; centre - d >= lx + 1 || centre + d + lw <= rx; d++) {
      if (clear(centre - d)) return centre - d;
      if (clear(centre + d)) return centre + d;
    }
    return null;
  };
  for (const lane of lanes) {
    const label = lane.e.label;
    if (!label) continue;
    const lw = stringWidth(label);
    const lx = Math.min(lane.px, lane.qx);
    const rx = Math.max(lane.px, lane.qx);
    lane.lines = [label];
    const spot = lineSpot(lane, lw + 2);
    if (spot !== null) {
      lane.place = "line";
      lane.at = spot;
    } else if (rx + 2 + lw <= width) lane.place = "beside";
    else {
      lane.place = "below";
      const room = Math.max(4, width - lx - 1);
      lane.lines = wrapLabel(label, room);
      if (lane.lines.some((ln) => stringWidth(ln) > room)) lane.lines = wrapLabelStrict(label, room);
    }
  }
  const rowsOf = (lane: Lane) => 1 + (lane.place === "below" ? lane.lines.length : 0);
  let cursor = 0; // lanes above stack outward from the ranks, deepest at row 0
  for (const lane of [...sides[1]!].reverse()) {
    lane.y = cursor;
    cursor += rowsOf(lane) + 1;
  }
  const topPad = cursor;
  cursor = topPad + canvasH + 1;
  for (const lane of sides[0]!) {
    lane.y = cursor;
    cursor += rowsOf(lane) + 1;
  }

  ranks.forEach((r, ri) => {
    let yy = topPad + Math.floor((canvasH - rankH[ri]!) / 2);
    for (const id of r) {
      const n = f.nodes.get(id)!;
      n.y = yy;
      yy += n.h + 1;
    }
  });

  const g = new Grid();
  drawNodes(g, f);

  let bend = 0; // stagger vertical segments between adjacent ranks
  for (const e of f.edges) {
    if (laneEdge(e)) continue;
    const s = f.nodes.get(e.from)!;
    const t = f.nodes.get(e.to)!;
    const y0 = s.y + Math.floor(s.h / 2);
    const y1 = t.y + Math.floor(t.h / 2);
    const x0 = s.x + s.w - 1; // source right border
    const x1 = t.x; // target left border

    if (y0 === y1) {
      g.hline(x0 + 1, x1 - 2, y0, DIAGRAM);
      if (e.arrowStart) g.put(x0 + 1, y0, "◀", DIAGRAM);
      g.put(x1 - 1, y0, e.arrowEnd ? "▶" : "─", DIAGRAM);
      if (e.label) {
        const seg = x1 - x0 - 3 - (e.arrowStart ? 1 : 0);
        const lbl = ` ${e.label} `;
        if (stringWidth(lbl) <= seg) g.text(x0 + 1 + (e.arrowStart ? 1 : 0) + Math.floor((seg - stringWidth(lbl)) / 2), y0, lbl, LABEL);
        else g.text(x0 + 2, y0 - 1, e.label, LABEL);
      }
    } else {
      const xm = x0 + 2 + (bend++ % Math.max(1, x1 - x0 - 3));
      g.hline(x0 + 1, xm - 1, y0, DIAGRAM);
      if (e.arrowStart) g.put(x0 + 1, y0, "◀", DIAGRAM);
      g.line(xm, y0, y0 < y1 ? "┐" : "┘", DIAGRAM);
      g.vline(Math.min(y0, y1) + 1, Math.max(y0, y1) - 1, xm, DIAGRAM);
      g.line(xm, y1, y0 < y1 ? "└" : "┌", DIAGRAM);
      g.hline(xm + 1, x1 - 2, y1, DIAGRAM);
      g.put(x1 - 1, y1, e.arrowEnd ? "▶" : "─", DIAGRAM);
      if (e.label) g.text(xm + 2, y1 > y0 ? y1 - 1 : y1 + 1, e.label, LABEL);
    }
  }

  for (const lane of lanes) {
    const { e, s, t, px, qx, y, above } = lane;
    const lx = Math.min(px, qx);
    const rx = Math.max(px, qx);
    if (above) {
      g.vline(y + 1, s.y - 1, px, DIAGRAM);
      if (e.arrowStart) g.put(px, s.y - 1, "▼", DIAGRAM);
      g.line(px, y, px < qx ? "┌" : "┐", DIAGRAM);
      g.hline(lx + 1, rx - 1, y, DIAGRAM);
      g.line(qx, y, px < qx ? "┐" : "┌", DIAGRAM);
      g.vline(y + 1, t.y - 2, qx, DIAGRAM);
      g.put(qx, t.y - 1, e.arrowEnd ? "▼" : "│", DIAGRAM);
    } else {
      g.vline(s.y + s.h, y - 1, px, DIAGRAM);
      if (e.arrowStart) g.put(px, s.y + s.h, "▲", DIAGRAM);
      g.line(px, y, px < qx ? "└" : "┘", DIAGRAM);
      g.hline(lx + 1, rx - 1, y, DIAGRAM);
      g.line(qx, y, px < qx ? "┘" : "└", DIAGRAM);
      g.vline(t.y + t.h + 1, y - 1, qx, DIAGRAM);
      g.put(qx, t.y + t.h, e.arrowEnd ? "▲" : "│", DIAGRAM);
    }
    if (!e.label) continue;
    if (lane.place === "line") g.text(lane.at, y, ` ${e.label} `, LABEL);
    else if (lane.place === "beside") g.text(rx + 2, y, e.label, LABEL);
    else {
      lane.lines.forEach((ln, i) => {
        g.text(lx + 1 + Math.max(0, Math.floor((rx - lx - 1 - stringWidth(ln)) / 2)), y + 1 + i, ln, LABEL);
      });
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
type SeqMsg = Extract<SeqItem, { kind: "msg" }>;
type SeqNote = Extract<SeqItem, { kind: "note" }>;

interface Seq {
  actors: { id: string; label: string }[];
  groups: { label: string; first: number; last: number }[]; // participant boxes, as actor index ranges
  items: SeqItem[];
  numbered: boolean;
  maxNest: number;
}

const CSS_COLORS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown
  burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan
  darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred
  darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue
  dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray
  green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen
  lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink
  lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen
  linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue
  mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy
  oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip
  peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
  seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal
  thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor`.split(/\s+/),
);

// `box <colour> <title>`: mermaid reads the first word as a colour when CSS
// accepts it as one. The terminal draws no fill, so only the title survives.
function boxTitle(raw: string): string {
  const m = /^((?:rgba?|hsla?)\s*\([^)]*\)|[A-Za-z]+)\s*(.*)$/.exec(raw.trim());
  if (m && (m[1]!.includes("(") || CSS_COLORS.has(m[1]!.toLowerCase()))) return cleanLabel(m[2] ?? "");
  return cleanLabel(raw);
}

function parseSeq(src: string[]): Seq | null {
  const actors: Seq["actors"] = [];
  const groups: Seq["groups"] = [];
  const items: SeqItem[] = [];
  let numbered = false;
  let depth = 0;
  let maxNest = 0;
  let actorGroup: { label: string; members: string[] } | null = null;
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
      actorGroup = { label: boxTitle(m[1] ?? ""), members: [] };
      continue;
    }
    m = /^(?:participant|actor)\s+([A-Za-z0-9_]+)(?:\s+as\s+(.+))?$/.exec(line);
    if (m) {
      ensure(m[1]!, m[2] ? cleanLabel(m[2]) : undefined);
      actorGroup?.members.push(m[1]!);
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
        // A box frames the participants declared inside it — ones already
        // known from earlier lines included, as mermaid's addActor does.
        const at = actorGroup.members.map((id) => actors.findIndex((a) => a.id === id));
        if (at.length === 0) return null;
        groups.push({ label: actorGroup.label, first: Math.min(...at), last: Math.max(...at) });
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
  // frames drawn around index ranges can't overlap
  groups.sort((a, b) => a.first - b.first);
  for (let i = 1; i < groups.length; i++) if (groups[i]!.first <= groups[i - 1]!.last) return null;
  return { actors, groups, items, numbered, maxNest };
}

// wrapped note text plus its box width
function noteBox(label: string): { lines: string[]; w: number } {
  const lines = wrapLabel(label, 24);
  return { lines, w: Math.max(...lines.map(stringWidth)) + 4 };
}

function renderSeq(seq: Seq, width: number): Line[] | null {
  const idx = new Map(seq.actors.map((a, i) => [a.id, i]));
  const count = seq.actors.length;
  const maxNest = seq.maxNest;
  const framePad = (depth: number) => 1 + 2 * (maxNest - depth);
  // Interaction frames enclose everything else, participant groups included,
  // so the content sits framePad(0) columns in from either canvas edge.
  const inset = maxNest > 0 ? framePad(0) : 0;
  const groupOf = seq.actors.map((_, i) => seq.groups.findIndex((gr) => gr.first <= i && i <= gr.last));
  const msgs = seq.items.filter((it): it is SeqMsg => it.kind === "msg");
  const labels = new Map<SeqMsg, string>();
  msgs.forEach((m, i) => labels.set(m, (seq.numbered ? `${i + 1}. ` : "") + m.label));
  const notes = seq.items.filter((it): it is SeqNote => it.kind === "note");
  const noteBoxes = new Map(notes.map((it) => [it, noteBox(it.label)]));
  const noteX = (it: SeqNote, cx: number[]): number => {
    const ai = idx.get(it.a)!;
    const w = noteBoxes.get(it)!.w;
    if (it.side === "right") return cx[ai]! + 2;
    if (it.side === "left") return cx[ai]! - w - 2;
    const bi = it.b ? idx.get(it.b)! : ai;
    return Math.floor((cx[ai]! + cx[bi]!) / 2) - Math.floor(w / 2);
  };

  interface Layout {
    cx: number[];
    left: number; // content extent — the frames wrap around this
    right: number;
    groups: { xl: number; xr: number; lines: string[]; inBorder: boolean }[];
    selfMsgs: Map<SeqMsg, { right: boolean; lines: string[] }>;
  }

  // Place the lifelines for the given participant box widths and measure the
  // whole drawing — notes, frames, groups, self-message labels — against
  // `width`. Null when it doesn't fit.
  // Self-messages want room beside their lifeline: all of it when the layout
  // expands, a note's worth (24 columns) when it only reserves.
  const selfWant = (a: number, cap: number) => {
    let want = 0;
    for (const m of msgs) {
      if (m.from === m.to && idx.get(m.from) === a && m.label) want = Math.max(want, Math.min(stringWidth(labels.get(m)!), cap));
    }
    return want;
  };
  const layout = (boxW: number[], mode: "expand" | "reserve" | "plain", wrapGroups: boolean, spare = 0): Layout | null => {
    const lhalf = (i: number) => Math.floor(boxW[i]! / 2);
    const rhalf = (i: number) => Math.ceil(boxW[i]! / 2) - 1;
    const titleW = seq.groups.map((gr) => (gr.label ? stringWidth(` ${gr.label} `) : 0));
    const inBorder = seq.groups.map(() => true);
    const widened = seq.groups.map(() => -1); // frame right border, where the title needs more than the boxes

    // 1. Lifelines left to right: boxes three apart, more where a side note,
    //    a self-message label or a neighbouring group frame needs room. A
    //    group frame widens for its title as far as the rest of the header
    //    can afford; a title that still doesn't fit the border wraps inside.
    let cx: number[] = [lhalf(0)];
    let reserve = -1; // rightmost column of a widened group frame
    const closeGroup = (i: number) => {
      const gi = groupOf[i]!;
      if (gi < 0 || seq.groups[gi]!.last !== i) return;
      const need = cx[seq.groups[gi]!.first]! - lhalf(seq.groups[gi]!.first) - 2 + titleW[gi]! + 3;
      const natural = cx[i]! + rhalf(i) + 2;
      if (need <= natural) return;
      let rest = 0;
      for (let j = i + 1; j < count; j++) rest += boxW[j]! + 3;
      const room = width - 3 - rest - 2 * inset;
      inBorder[gi] = !wrapGroups && need <= room;
      widened[gi] = Math.max(natural, Math.min(need, room));
      reserve = widened[gi]!;
    };
    closeGroup(0);
    for (let i = 1; i < count; i++) {
      const gi = groupOf[i]!;
      const gap = 3 + (gi >= 0 && groupOf[i - 1]! >= 0 && groupOf[i - 1] !== gi ? 2 : 0);
      let x = cx[i - 1]! + Math.ceil(boxW[i - 1]! / 2) + Math.ceil(boxW[i]! / 2) + gap;
      for (const it of notes) {
        if (it.side === "over") continue;
        if (idx.get(it.a)! === (it.side === "right" ? i - 1 : i)) x = Math.max(x, cx[i - 1]! + noteBoxes.get(it)!.w + 4);
      }
      if (mode === "expand") x = Math.max(x, cx[i - 1]! + selfWant(i - 1, Infinity) + 6);
      else if (mode === "reserve") {
        // spend the columns the plain layout left unused on self-message room
        const extra = Math.min(spare, Math.max(0, cx[i - 1]! + selfWant(i - 1, 24) + 6 - x));
        x += extra;
        spare -= extra;
      }
      if (reserve >= 0) x = Math.max(x, reserve + 2 + (gi >= 0 ? 2 : 0) + lhalf(i));
      reserve = -1;
      cx.push(x);
      closeGroup(i);
    }

    // 2. The spacious layout: message labels widen the gaps they cross.
    if (mode === "expand") {
      const ex = [...cx];
      for (let i = 1; i < count; i++) {
        ex[i] = ex[i - 1]! + (cx[i]! - cx[i - 1]!);
        for (const m of msgs) {
          const a = idx.get(m.from)!;
          const b = idx.get(m.to)!;
          if (Math.max(a, b) === i && Math.abs(a - b) === 1 && m.label) {
            ex[i] = Math.max(ex[i]!, ex[i - 1]! + stringWidth(labels.get(m)!) + 6);
          }
        }
      }
      for (const m of msgs) {
        const a = idx.get(m.from)!;
        const b = idx.get(m.to)!;
        const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
        if (hi - lo >= 2 && m.label) {
          const need = stringWidth(labels.get(m)!) + 6 - (ex[hi]! - ex[lo]!);
          if (need > 0) {
            const per = Math.ceil(need / (hi - lo));
            for (let i = lo + 1; i < count; i++) ex[i] = ex[i]! + per * (Math.min(i, hi) - lo);
          }
        }
      }
      cx = ex;
    }

    // 3. Content extent — boxes, group frames, notes, and the room each
    //    interaction frame's title needs — then shift so the outermost frame
    //    starts at column 0.
    let left = 0;
    let right = cx[count - 1]! + rhalf(count - 1);
    const groups = seq.groups.map((gr, gi) => {
      const xl = cx[gr.first]! - lhalf(gr.first) - 2;
      const xr = Math.max(cx[gr.last]! + rhalf(gr.last) + 2, widened[gi]!);
      left = Math.min(left, xl);
      right = Math.max(right, xr);
      const lines = !gr.label ? [] : inBorder[gi] ? [gr.label] : wrapLabelStrict(gr.label, Math.max(4, xr - xl - 3));
      return { xl, xr, lines, inBorder: inBorder[gi]! };
    });
    for (const it of notes) {
      const x = noteX(it, cx);
      left = Math.min(left, x);
      right = Math.max(right, x + noteBoxes.get(it)!.w - 1);
    }
    let depth = 0;
    for (const it of seq.items) {
      if (it.kind === "open" || it.kind === "divider") {
        const d = it.kind === "open" ? depth : depth - 1;
        right = Math.max(right, left + stringWidth(` ${it.label} `) + 3 - 2 * framePad(d));
        if (it.kind === "open") depth++;
      } else if (it.kind === "close") depth--;
    }
    const shift = inset - left;
    cx = cx.map((x) => x + shift);
    for (const gr of groups) {
      gr.xl += shift;
      gr.xr += shift;
    }
    left += shift;
    right += shift;

    // 4. Self-message labels wrap into the room before the next lifeline (or
    //    the frame border). One that doesn't fit on the right mirrors its
    //    loop to the left when that side has more room; with no readable
    //    room on either side the diagram degrades rather than overprint.
    const selfMsgs = new Map<SeqMsg, { right: boolean; lines: string[] }>();
    for (const m of msgs) {
      if (m.from !== m.to) continue;
      const a = idx.get(m.from)!;
      const c = cx[a]!;
      const label = labels.get(m)!;
      const rightRoom = (a < count - 1 ? cx[a + 1]! - 2 : width - 1 - inset) - (c + 4);
      const leftRoom = c - 5 - (a > 0 ? cx[a - 1]! + 2 : inset);
      if (Math.max(rightRoom, leftRoom) < 3) return null;
      const onRight = stringWidth(label) <= rightRoom || rightRoom >= leftRoom;
      const lines = wrapLabelStrict(label, onRight ? rightRoom : leftRoom);
      if (onRight) right = Math.max(right, c + 3, c + 4 + Math.max(...lines.map(stringWidth)));
      selfMsgs.set(m, { right: onRight, lines });
    }
    if (right + inset + 1 > width) return null;
    return { cx, left, right, groups, selfMsgs };
  };
  const fit = (lay: Layout) => lay.right + inset + 1;

  const draw = (actorLines: string[][], lay: Layout): Line[] | null => {
    const boxW = actorLines.map((ls) => Math.max(...ls.map(stringWidth)) + 4);
    const boxH = Math.max(...actorLines.map((ls) => ls.length)) + 2;
    const { cx } = lay;
    const g = new Grid();

    // participant groups: a frame around their boxes, titled in the top
    // border when the title fits there and inside the frame otherwise
    const titleRows = Math.max(0, ...lay.groups.map((gr) => (gr.inBorder ? 0 : gr.lines.length)));
    const actorY = lay.groups.length > 0 ? 1 + Math.max(1, titleRows) : 0;
    const groupBottom = actorY + boxH;
    for (const gr of lay.groups) {
      g.box(gr.xl, 0, gr.xr - gr.xl + 1, groupBottom + 1, false, LABEL);
      if (!gr.inBorder) gr.lines.forEach((ln, k) => g.text(gr.xl + 2, 1 + k, ln, LABEL));
      else if (gr.lines[0]) g.text(gr.xl + 2, 0, ` ${gr.lines[0]} `, LABEL);
    }
    seq.actors.forEach((_, i) => {
      const x = cx[i]! - Math.floor(boxW[i]! / 2);
      g.box(x, actorY, boxW[i]!, boxH, false, DIAGRAM);
      actorLines[i]!.forEach((line, j) => {
        g.text(x + Math.floor((boxW[i]! - stringWidth(line)) / 2), actorY + 1 + j, line, {});
      });
    });

    let y = actorY + boxH;
    if (lay.groups.length > 0) {
      seq.actors.forEach((_, i) => g.put(cx[i]!, groupBottom, groupOf[i]! >= 0 ? "┬" : "│", DIAGRAM));
      y = groupBottom + 1;
    }
    const lifelinesAt = (yy: number) => seq.actors.forEach((_, i) => g.line(cx[i]!, yy, "│", theme.rule));
    const lifelines = () => lifelinesAt(y);
    const frameX = (depth: number): [number, number] => [lay.left - framePad(depth), lay.right + framePad(depth)];

    const frames: { label: string; y0: number; depth: number }[] = [];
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
        const { lines, w } = noteBoxes.get(it)!;
        const h = lines.length + 2;
        const x = Math.max(0, noteX(it, cx));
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
      const label = labels.get(msg)!;

      if (a === b) {
        // self message: a little loop beside the lifeline, label alongside
        const { right, lines: labelLines } = lay.selfMsgs.get(msg)!;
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

    return g.w > width ? null : g.toLines();
  };

  // Single-line headers first, spacious then compact. Past that, every
  // participant gets the same bounded label column and grows vertically,
  // widest column first; whole words are preferred and long tokens split only
  // when whole-word wrapping still leaves the header too wide. Group titles
  // that would not fit are wrapped inside their frame as a last resort.
  const headers: string[][][] = [seq.actors.map((a) => [a.label])];
  const maxLabel = Math.max(...seq.actors.map((a) => stringWidth(a.label)));
  const budget = Math.floor((width - 2 * inset - 4 * count - 3 * (count - 1)) / count);
  const seen = new Set<string>();
  const consider = (lines: string[][]) => {
    const key = lines.map((ls) => ls.join("\n")).join("\0");
    if (!seen.has(key)) headers.push(lines);
    seen.add(key);
  };
  for (let lw = Math.min(maxLabel - 1, budget); lw >= 2; lw--) {
    const soft = seq.actors.map((a) => wrapLabel(a.label, lw));
    consider(soft);
    if (soft.some((ls) => ls.some((l) => stringWidth(l) > lw))) consider(seq.actors.map((a) => wrapLabelStrict(a.label, lw)));
  }
  for (const wrapGroups of seq.groups.some((gr) => gr.label) ? [false, true] : [false]) {
    for (const [h, lines] of headers.entries()) {
      const boxW = lines.map((ls) => Math.max(...ls.map(stringWidth)) + 4);
      const spacious = h === 0 ? layout(boxW, "expand", wrapGroups) : null;
      const plain = spacious ?? layout(boxW, "plain", wrapGroups);
      if (!plain) continue;
      const lay = spacious ?? layout(boxW, "reserve", wrapGroups, width - fit(plain)) ?? plain;
      const out = draw(lines, lay);
      if (out) return out;
    }
  }
  return null;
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

// FNV-1a 32-bit with a murmur3 finalizer: a stable, runtime-independent hash
// for the fake commit ids (the finalizer keeps "commit-1"/"commit-2" from
// sharing most of their hex digits).
function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

// Rails, one row per branch, time flowing right; ● commits colored per lane,
// forks drop down from the parent, merges climb back with box corners.
function renderGit(events: GitEvent[], width: number): Line[] | null {
  const lanes = ["main"];
  const fork = new Map<string, { from: string; x: number }>();
  interface Node { branch: string; col: number; id: string; tag?: string; mergeFrom?: string; mergeFromX?: number }
  // deterministic mermaid-style short hashes (real randomness would churn output)
  const autoId = (col: number) => fnv1a(`commit-${col}`).toString(16).padStart(4, "0").slice(0, 4);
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
    expandLongEdgeLabels(f);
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
