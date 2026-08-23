// Dev tool: convert mdpreview's ANSI output (stdin) to an HTML page (stdout) so a
// render can be screenshotted and reviewed by eye. Handles exactly the escape
// subset mdpreview emits: SGR (1,2,3,4,9,38;5;n,48;5;n,0) and OSC 8 hyperlinks.

const BASIC = [
  "#000000", "#cc0000", "#4e9a06", "#c4a000", "#3465a4", "#75507b", "#06989a", "#d3d7cf",
  "#555753", "#ef2929", "#8ae234", "#fce94f", "#729fcf", "#ad7fa8", "#34e2e2", "#eeeeec",
];
const LEVELS = [0, 95, 135, 175, 215, 255];

function xterm(n: number): string {
  if (n < 16) return BASIC[n]!;
  if (n < 232) {
    const k = n - 16;
    const r = LEVELS[(k / 36) | 0]!;
    const g = LEVELS[((k / 6) | 0) % 6]!;
    const b = LEVELS[k % 6]!;
    return `rgb(${r},${g},${b})`;
  }
  const v = 8 + 10 * (n - 232);
  return `rgb(${v},${v},${v})`;
}

interface State {
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  fg: string | null;
  bg: string | null;
  href: string | null;
  big: boolean;
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function spanFor(text: string, st: State): string {
  const css: string[] = [];
  if (st.big) css.push("font-size:2em;line-height:1");
  if (st.bold) css.push("font-weight:bold");
  if (st.dim) css.push("opacity:.55");
  if (st.italic) css.push("font-style:italic");
  const deco: string[] = [];
  if (st.underline) deco.push("underline");
  if (st.strike) deco.push("line-through");
  if (deco.length) css.push(`text-decoration:${deco.join(" ")}`);
  if (st.fg) css.push(`color:${st.fg}`);
  if (st.bg) css.push(`background:${st.bg}`);
  let out = css.length ? `<span style="${css.join(";")}">${esc(text)}</span>` : esc(text);
  if (st.href) out = `<a href="${st.href}" style="color:inherit">${out}</a>`;
  return out;
}

// Bun.stdin, not process.stdin iteration — the latter truncates at 64KB on pipes
let input = await Bun.stdin.text();
// big-heading previews: DECDHL bottom halves are the top half repeated — drop
// them; render the ESC#3 top (or an OSC 66 payload) at 2em instead.
input = input.replace(/\x1b#4[^\n]*\n?/g, "").replace(/\x1b]66;[^;]*;([^\x07\x1b]*)\x07\n?/g, "\x1b#3$1\n");

const st: State = { bold: false, dim: false, italic: false, underline: false, strike: false, fg: null, bg: null, href: null, big: false };
let body = "";
const re =
  /\x1b\[([0-9;]*)m|\x1b]8;;([^\x1b]*)\x1b\\|\x1b#3|\x1b]1337;File=([^:]*):([A-Za-z0-9+/=]*)\x07|\x1b_G([^;]*);([A-Za-z0-9+/=]*)\x1b\\/g;
function emit(text: string) {
  // a big run ends at its line break
  while (st.big && text.includes("\n")) {
    const idx = text.indexOf("\n");
    body += spanFor(text.slice(0, idx), st) + "\n";
    st.big = false;
    text = text.slice(idx + 1);
  }
  body += spanFor(text, st);
}

// image previews: decode iTerm2 OSC 1337 and reassembled kitty _G payloads to <img>
function imgTag(b64: string, cols: number): string {
  const mime = b64.startsWith("/9j/") ? "image/jpeg" : b64.startsWith("R0lGOD") ? "image/gif" : "image/png";
  const w = cols > 0 ? `width:${(cols * 8.4).toFixed(0)}px;` : "";
  return `<img style="${w}display:block;image-rendering:auto" src="data:${mime};base64,${b64}">`;
}
let kittyBuf = "";
let kittyCols = 0;

let last = 0;
let m: RegExpExecArray | null;
while ((m = re.exec(input))) {
  if (m.index > last) emit(input.slice(last, m.index));
  last = re.lastIndex;
  if (m[0] === "\x1b#3") {
    st.big = true;
  } else if (m[3] !== undefined) {
    const w = /width=(\d+)/.exec(m[3]);
    body += imgTag(m[4] ?? "", w ? Number(w[1]) : 0);
  } else if (m[5] !== undefined) {
    const c = /(?:^|,)c=(\d+)/.exec(m[5]);
    if (c) kittyCols = Number(c[1]);
    kittyBuf += m[6] ?? "";
    if (!/(?:^|,)m=1(?:,|$)/.test(m[5])) {
      body += imgTag(kittyBuf, kittyCols);
      kittyBuf = "";
    }
  } else if (m[1] !== undefined) {
    const codes = m[1] === "" ? [0] : m[1].split(";").map(Number);
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i]!;
      if (c === 0) Object.assign(st, { bold: false, dim: false, italic: false, underline: false, strike: false, fg: null, bg: null });
      else if (c === 1) st.bold = true;
      else if (c === 2) st.dim = true;
      else if (c === 3) st.italic = true;
      else if (c === 4) st.underline = true;
      else if (c === 9) st.strike = true;
      else if (c === 38 && codes[i + 1] === 5) { st.fg = xterm(codes[i + 2]!); i += 2; }
      else if (c === 48 && codes[i + 1] === 5) { st.bg = xterm(codes[i + 2]!); i += 2; }
    }
  } else {
    st.href = m[2] === "" ? null : m[2]!;
  }
}
if (last < input.length) emit(input.slice(last));

console.log(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#14161a">
<pre style="margin:24px;font:14px/1.45 'SF Mono',Menlo,monospace;color:#d8dee9">${body}</pre>`);
