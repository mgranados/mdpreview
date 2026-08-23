// Display-cell width of characters/strings — wcwidth-lite, pragmatic ranges.

export function charWidth(cp: number): number {
  // zero-width: ZWSP, ZWJ, variation selectors, combining marks
  if (
    cp === 0x200b ||
    cp === 0x200d ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x20d0 && cp <= 0x20ff)
  )
    return 0;
  // wide: CJK, Hangul, fullwidth forms, emoji
  if (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f000 && cp <= 0x1faff) ||
    (cp >= 0x20000 && cp <= 0x3fffd)
  )
    return 2;
  return 1;
}

export function stringWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch.codePointAt(0)!);
  return w;
}

// Split a string into chunks of at most `width` display cells.
export function hardChunk(s: string, width: number): string[] {
  if (width < 1) return [s];
  const out: string[] = [];
  let cur = "";
  let curW = 0;
  for (const ch of s) {
    const w = charWidth(ch.codePointAt(0)!);
    if (curW + w > width && cur !== "") {
      out.push(cur);
      cur = "";
      curW = 0;
    }
    cur += ch;
    curW += w;
  }
  if (cur !== "" || out.length === 0) out.push(cur);
  return out;
}
