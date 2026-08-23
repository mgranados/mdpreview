import type { Inline } from "./types.ts";

// Inline parser: recursive descent, left to right. Nesting (e.g. *em inside **strong***)
// falls out of recursing on delimiter content.

const ESCAPABLE = /[\\`*_{}\[\]()#+\-.!<>|~]/;

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let i = 0;
  let textStart = 0; // start of plain text not yet flushed into a node

  const flush = (end: number) => {
    if (end > textStart) pushText(out, src.slice(textStart, end));
  };
  // flush pending text, append a node, resume scanning at `end`
  const emit = (node: Inline, end: number) => {
    flush(i);
    out.push(node);
    i = end;
    textStart = i;
  };

  while (i < src.length) {
    const c = src[i]!;

    if (c === "\\" && i + 1 < src.length) {
      const next = src[i + 1]!;
      if (next === "\n") {
        emit({ type: "br", hard: true }, i + 2);
        continue;
      }
      if (ESCAPABLE.test(next)) {
        // escaped punctuation joins the surrounding text
        flush(i);
        pushText(out, next);
        i += 2;
        textStart = i;
        continue;
      }
    }

    if (c === "\n") {
      // hard break: two+ trailing spaces before the newline; soft breaks reflow
      let ws = i;
      while (ws > textStart && src[ws - 1] === " ") ws--;
      flush(ws);
      out.push({ type: "br", hard: i - ws >= 2 });
      i += 1;
      textStart = i;
      continue;
    }

    if (c === "`") {
      const run = countRun(src, i, "`");
      const close = findRun(src, i + run, "`", run);
      if (close !== -1) {
        let code = src.slice(i + run, close);
        // CommonMark: strip one space from each end if both present
        if (code.length >= 2 && code.startsWith(" ") && code.endsWith(" ") && code.trim() !== "")
          code = code.slice(1, -1);
        emit({ type: "code", text: code.replace(/\n/g, " ") }, close + run);
        continue;
      }
    }

    if (c === "!" && src[i + 1] === "[") {
      const m = matchBracketLink(src, i + 1);
      if (m) {
        emit({ type: "image", src: m.href, alt: m.label }, m.end);
        continue;
      }
    }

    if (c === "[") {
      const m = matchBracketLink(src, i);
      if (m) {
        emit({ type: "link", href: m.href, children: parseInline(m.label) }, m.end);
        continue;
      }
    }

    // autolink: <https://…> or <someone@example.com>
    if (c === "<") {
      const auto = /^<((?:https?|mailto):[^\s<>]+|[^\s<>@]+@[^\s<>]+\.[^\s<>]+)>/.exec(src.slice(i));
      if (auto) {
        const target = auto[1]!;
        const href = target.includes(":") ? target : `mailto:${target}`;
        emit({ type: "link", href, children: [{ type: "text", text: target }] }, i + auto[0].length);
        continue;
      }
    }

    // bare URL at a word boundary
    if (c === "h" && /^https?:\/\//.test(src.slice(i)) && (i === 0 || /[\s(<]/.test(src[i - 1]!))) {
      let url = /^https?:\/\/[^\s<>]+/.exec(src.slice(i))![0];
      // trim trailing punctuation that reads as prose, and unbalanced closing parens
      while (/[.,;:!?'"]$/.test(url) || (url.endsWith(")") && count(url, "(") < count(url, ")"))) url = url.slice(0, -1);
      if (url.length > "https://".length) {
        emit({ type: "link", href: url, children: [{ type: "text", text: url }] }, i + url.length);
        continue;
      }
    }

    if (c === "*" || c === "_") {
      const m = matchEmphasis(src, i, c);
      if (m) {
        const inner = parseInline(m.content);
        const node: Inline =
          m.delim === 3
            ? { type: "em", children: [{ type: "strong", children: inner }] }
            : m.delim === 2
              ? { type: "strong", children: inner }
              : { type: "em", children: inner };
        emit(node, m.end);
        continue;
      }
    }

    if (c === "~" && src[i + 1] === "~") {
      const close = src.indexOf("~~", i + 2);
      if (close !== -1 && close > i + 2) {
        emit({ type: "strike", children: parseInline(src.slice(i + 2, close)) }, close + 2);
        continue;
      }
    }

    i++;
  }
  flush(src.length);
  return out;
}

function pushText(out: Inline[], text: string) {
  const last = out[out.length - 1];
  if (last && last.type === "text") last.text += text;
  else out.push({ type: "text", text });
}

function countRun(s: string, i: number, ch: string): number {
  let n = 0;
  while (s[i + n] === ch) n++;
  return n;
}

// Find a run of exactly `len` × ch (not part of a longer run), starting at or after `from`.
function findRun(s: string, from: number, ch: string, len: number): number {
  for (let j = from; j < s.length; j++) {
    if (s[j] !== ch) continue;
    const run = countRun(s, j, ch);
    if (run === len) return j;
    j += run - 1;
  }
  return -1;
}

function count(s: string, ch: string): number {
  let n = 0;
  for (const c of s) if (c === ch) n++;
  return n;
}

// [label](href "title") with nested-bracket tolerance in the label.
function matchBracketLink(s: string, start: number): { label: string; href: string; end: number } | null {
  if (s[start] !== "[") return null;
  let depth = 0;
  let close = -1;
  for (let j = start; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "[") depth++;
    else if (c === "]") {
      depth--;
      if (depth === 0) { close = j; break; }
    }
  }
  if (close === -1 || s[close + 1] !== "(") return null;
  let depthP = 0;
  for (let j = close + 1; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "(") depthP++;
    else if (c === ")") {
      depthP--;
      if (depthP === 0) {
        let dest = s.slice(close + 2, j).trim();
        const title = /\s+("[^"]*"|'[^']*')$/.exec(dest);
        if (title) dest = dest.slice(0, -title[0].length).trim();
        if (dest.startsWith("<") && dest.endsWith(">")) dest = dest.slice(1, -1);
        if (/\s/.test(dest)) return null;
        return { label: s.slice(start + 1, close), href: dest, end: j + 1 };
      }
    }
  }
  return null;
}

// Pragmatic emphasis: `***`/`___` → em+strong, `**`/`__` → strong, `*`/`_` → em.
// Opener must not be followed by whitespace; closer must not be preceded by it.
// `_` doesn't open or close inside a word. Longer runs fall back to shorter delims.
function matchEmphasis(
  s: string,
  i: number,
  ch: "*" | "_",
): { delim: 1 | 2 | 3; content: string; end: number } | null {
  const run = countRun(s, i, ch);
  if (ch === "_" && i > 0 && /[\w]/.test(s[i - 1]!)) return null;
  const candidates: (1 | 2 | 3)[] = run >= 3 ? [3, 2, 1] : run >= 2 ? [2, 1] : [1];
  for (const delim of candidates) {
    const close = scanEmphasisCloser(s, i, ch, delim);
    if (close !== null) return { delim, content: s.slice(i + delim, close), end: close + delim };
  }
  return null;
}

function scanEmphasisCloser(s: string, i: number, ch: "*" | "_", delim: 1 | 2 | 3): number | null {
  const contentStart = i + delim;
  if (contentStart >= s.length || /\s/.test(s[contentStart]!)) return null;

  for (let j = contentStart; j < s.length; j++) {
    const c = s[j];
    if (c === "\\") { j++; continue; }
    if (c === "`") {
      // don't let a closer hide inside a code span
      const runB = countRun(s, j, "`");
      const closeB = findRun(s, j + runB, "`", runB);
      if (closeB !== -1) { j = closeB + runB - 1; continue; }
    }
    if (c !== ch) continue;
    const closeRun = countRun(s, j, ch);
    const canClose =
      closeRun >= delim &&
      j > contentStart &&
      !/\s/.test(s[j - 1]!) &&
      !(ch === "_" && /[\w]/.test(s[j + delim] ?? ""));
    if (canClose) return j;
    // a double-run opener while seeking a single closer: skip the nested strong span
    if (delim === 1 && closeRun >= 2) {
      const nested = matchEmphasis(s, j, ch);
      if (nested) { j = nested.end - 1; continue; }
    }
    j += closeRun - 1;
  }
  return null;
}
