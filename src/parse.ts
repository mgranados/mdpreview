import type { Align, Block, Inline, ListItem } from "./types.ts";
import { parseInline } from "./inline.ts";

// Block parser: line-based, recursive for containers (quotes, list items).
// Pragmatic subset: no indented code blocks (fenced only), no reference links,
// no raw HTML blocks — documented non-goals.

export function parseDocument(src: string): Block[] {
  // Trust boundary: a viewer renders untrusted files, so strip C0/C1 control
  // bytes (terminal-escape injection — a malicious .md could rewrite the
  // title, move the cursor, or trigger clipboard/response escapes) before any
  // parsing. \t and \n are structural and kept; everything mdpreview emits is
  // added later by the renderer, never carried in source text.
  const lines = src
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F]/g, "")
    .replace(/\t/g, "    ")
    .split("\n");
  if (lines[lines.length - 1] === "") lines.pop(); // newline-at-EOF artifact
  // YAML frontmatter: metadata, not document — a browser wouldn't show it either
  if (lines[0] === "---") {
    for (let j = 1; j < lines.length; j++) {
      if (lines[j] === "---" || lines[j] === "...") return parseBlocks(lines.slice(j + 1));
      if (lines[j]!.trim() !== "" && !/^[\w-]+:|^\s+/.test(lines[j]!)) break; // not YAML after all
    }
  }
  return parseBlocks(lines);
}

const RE_ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*[ \t]*$/;
const RE_FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})[ \t]*(\S*)[^`]*$/;
const RE_HR = /^ {0,3}([-*_])([ \t]*\1){2,}[ \t]*$/;
const RE_QUOTE = /^ {0,3}>/;
const RE_SETEXT_H1 = /^ {0,3}=+[ \t]*$/;
const RE_SETEXT_H2 = /^ {0,3}-+[ \t]*$/;

function isBlank(s: string): boolean {
  return s.trim() === "";
}

function leadingSpaces(s: string): number {
  let n = 0;
  while (s[n] === " ") n++;
  return n;
}

// Lines that interrupt a paragraph / lazy continuation.
function startsBlockish(s: string): boolean {
  return RE_ATX.test(s) || RE_FENCE_OPEN.test(s) || RE_HR.test(s) || RE_QUOTE.test(s);
}

interface ItemMatch {
  indent: number;
  ordered: boolean;
  // bullet char (- * +) or ordered delimiter (. or )) — a change splits the list
  marker: string;
  start: number;
  contentCol: number;
  content: string;
}

function matchItem(line: string): ItemMatch | null {
  let m = /^( {0,3})([-*+])(?:( +)(.*))?$/.exec(line);
  if (m) {
    const indent = m[1]!.length;
    const pad = m[3]?.length ?? 1;
    return {
      indent,
      ordered: false,
      marker: m[2]!,
      start: 1,
      contentCol: indent + 1 + Math.min(pad, 4),
      content: m[4] ?? "",
    };
  }
  m = /^( {0,3})(\d{1,9})([.)])(?:( +)(.*))?$/.exec(line);
  if (m) {
    const indent = m[1]!.length;
    const pad = m[4]?.length ?? 1;
    return {
      indent,
      ordered: true,
      marker: m[3]!,
      start: parseInt(m[2]!, 10),
      contentCol: indent + m[2]!.length + 1 + Math.min(pad, 4),
      content: m[5] ?? "",
    };
  }
  return null;
}

function isDelimRow(s: string): boolean {
  return s.includes("-") && /^ {0,3}\|?(\s*:?-+:?\s*\|)*\s*:?-+:?\s*\|?\s*$/.test(s);
}

function splitRow(s: string): string[] {
  let t = s.trim();
  if (t.startsWith("|")) t = t.slice(1);
  if (t.endsWith("|") && !t.endsWith("\\|")) t = t.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let j = 0; j < t.length; j++) {
    const c = t[j]!;
    if (c === "\\" && t[j + 1] === "|") {
      cur += "\\|"; // keep the escape for the inline parser
      j++;
      continue;
    }
    if (c === "|") {
      cells.push(cur.trim());
      cur = "";
      continue;
    }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

function isTableStart(lines: string[], i: number): boolean {
  const line = lines[i]!;
  const next = lines[i + 1];
  if (!line.includes("|") || next === undefined || !isDelimRow(next)) return false;
  return splitRow(line).length === splitRow(next).length;
}

export function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;

    if (isBlank(line)) {
      i++;
      continue;
    }

    const fence = RE_FENCE_OPEN.exec(line);
    if (fence) {
      const indent = fence[1]!.length;
      const marker = fence[2]!;
      const body: string[] = [];
      i++;
      while (i < lines.length) {
        const close = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]!);
        if (close && close[1]![0] === marker[0] && close[1]!.length >= marker.length) {
          i++;
          break;
        }
        const l = lines[i]!;
        body.push(leadingSpaces(l) >= indent ? l.slice(indent) : l.trimStart());
        i++;
      }
      blocks.push({ type: "code", lang: fence[3] ?? "", text: body.join("\n") });
      continue;
    }

    const atx = RE_ATX.exec(line);
    if (atx) {
      blocks.push({
        type: "heading",
        level: atx[1]!.length as 1 | 2 | 3 | 4 | 5 | 6,
        children: parseInline(atx[2] ?? ""),
      });
      i++;
      continue;
    }

    if (RE_QUOTE.test(line)) {
      const inner: string[] = [];
      while (i < lines.length) {
        const l = lines[i]!;
        if (RE_QUOTE.test(l)) {
          inner.push(l.replace(/^ {0,3}> ?/, ""));
          i++;
          continue;
        }
        // lazy continuation of a paragraph inside the quote
        if (!isBlank(l) && !startsBlockish(l) && !matchItem(l) && inner.length > 0 && !isBlank(inner[inner.length - 1]!)) {
          inner.push(l);
          i++;
          continue;
        }
        break;
      }
      blocks.push({ type: "blockquote", blocks: parseBlocks(inner) });
      continue;
    }

    if (RE_HR.test(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    }

    if (isTableStart(lines, i)) {
      const header = splitRow(lines[i]!).map(parseInline);
      const align: Align[] = splitRow(lines[i + 1]!).map((cell) => {
        const l = cell.startsWith(":");
        const r = cell.endsWith(":");
        return l && r ? "center" : r ? "right" : l ? "left" : null;
      });
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && !isBlank(lines[i]!) && lines[i]!.includes("|") && !startsBlockish(lines[i]!)) {
        const cells = splitRow(lines[i]!);
        while (cells.length < header.length) cells.push("");
        rows.push(cells.slice(0, header.length).map(parseInline));
        i++;
      }
      blocks.push({ type: "table", align, header, rows });
      continue;
    }

    const item = matchItem(line);
    if (item) {
      i = parseList(lines, i, item, blocks);
      continue;
    }

    // paragraph (with setext-heading lookout)
    const para: string[] = [line];
    i++;
    let setext: 1 | 2 | 0 = 0;
    while (i < lines.length) {
      const l = lines[i]!;
      if (isBlank(l)) break;
      if (RE_SETEXT_H1.test(l)) {
        setext = 1;
        i++;
        break;
      }
      // setext beats hr after an open paragraph (CommonMark)
      if (RE_SETEXT_H2.test(l)) {
        setext = 2;
        i++;
        break;
      }
      if (startsBlockish(l) || matchItem(l) || isTableStart(lines, i)) break;
      para.push(l);
      i++;
    }
    const children = parseInline(para.join("\n"));
    if (setext) blocks.push({ type: "heading", level: setext, children });
    else blocks.push({ type: "paragraph", children });
  }

  return blocks;
}

function parseList(lines: string[], i: number, first: ItemMatch, blocks: Block[]): number {
  const ordered = first.ordered;
  const rawItems: string[][] = [];
  let cur: string[] | null = null;
  let contentCol = first.contentCol;
  let loose = false;

  while (i < lines.length) {
    const line = lines[i]!;

    if (isBlank(line)) {
      let j = i + 1;
      while (j < lines.length && isBlank(lines[j]!)) j++;
      if (j >= lines.length) {
        i = j;
        break;
      }
      const nxt = lines[j]!;
      const nm = matchItem(nxt);
      if (nm && nm.marker === first.marker) {
        loose = true;
        i = j;
        continue;
      }
      if (leadingSpaces(nxt) >= contentCol) {
        loose = true;
        cur?.push("");
        i = j;
        continue;
      }
      i = j;
      break;
    }

    // Indented at or past the content column → belongs to the current item
    // (checked before matchItem so `  - b` nests instead of starting a sibling).
    if (cur && leadingSpaces(line) >= contentCol) {
      cur.push(line.slice(contentCol));
      i++;
      continue;
    }

    const m = matchItem(line);
    if (m) {
      if (m.marker !== first.marker) break;
      cur = [m.content];
      contentCol = m.contentCol;
      rawItems.push(cur);
      i++;
      continue;
    }

    // lazy paragraph continuation
    if (!startsBlockish(line) && cur && cur.length > 0 && !isBlank(cur[cur.length - 1]!)) {
      cur.push(line.trim());
      i++;
      continue;
    }
    break;
  }

  const items: ListItem[] = rawItems.map((raw) => {
    let checked: boolean | null = null;
    const task = /^\[([ xX])\][ \t]+/.exec(raw[0] ?? "");
    if (task) {
      checked = task[1] !== " ";
      raw[0] = raw[0]!.slice(task[0].length);
    }
    return { checked, blocks: parseBlocks(raw) };
  });

  blocks.push({ type: "list", ordered, start: first.start, loose, items });
  return i;
}
