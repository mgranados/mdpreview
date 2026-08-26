// --tui pager and --watch live preview. The pager is a pure state machine
// (Pager) so tests can feed keys and assert frames without a PTY; runTui is
// the thin raw-mode terminal glue around it.
import { statSync } from "node:fs";

export interface Doc {
  painted: string[]; // ANSI lines
  plain: string[]; // same lines, stripped — search + match display
}

const CSI_RE = /^\x1b\[[0-9;]*[A-Za-z~]/;

// Split an input chunk into key tokens, keeping CSI sequences whole.
export function parseKeys(s: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === "\x1b") {
      const m = CSI_RE.exec(s.slice(i));
      if (m) {
        out.push(m[0]);
        i += m[0].length;
        continue;
      }
    }
    out.push(s[i]!);
    i++;
  }
  return out;
}

export class Pager {
  top = 0;
  done = false;
  searching = false;
  input = "";
  query = "";
  matches: number[] = [];
  matchIdx = -1;

  doc: Doc;
  rows: number; // viewport height, status bar excluded
  cols: number;
  title: string;

  constructor(doc: Doc, rows: number, cols: number, title: string) {
    this.doc = doc;
    this.rows = rows;
    this.cols = cols;
    this.title = title;
  }

  private max(): number {
    return Math.max(0, this.doc.painted.length - this.rows);
  }

  private clamp() {
    this.top = Math.max(0, Math.min(this.top, this.max()));
  }

  // swap in a re-rendered document (resize, watch reload) keeping position
  reload(doc: Doc, rows: number, cols: number) {
    const frac = this.doc.painted.length ? this.top / this.doc.painted.length : 0;
    this.doc = doc;
    this.rows = rows;
    this.cols = cols;
    this.top = Math.round(frac * doc.painted.length);
    this.runSearch(false);
    this.clamp();
  }

  private runSearch(jump = true) {
    this.matches = [];
    this.matchIdx = -1;
    if (!this.query) return;
    const q = this.query.toLowerCase();
    this.doc.plain.forEach((l, i) => {
      if (l.toLowerCase().includes(q)) this.matches.push(i);
    });
    if (jump && this.matches.length) {
      const from = this.matches.findIndex((m) => m >= this.top);
      this.matchIdx = from === -1 ? 0 : from;
      this.top = this.matches[this.matchIdx]!;
      this.clamp();
    }
  }

  private nextMatch(dir: 1 | -1) {
    if (!this.matches.length) return;
    this.matchIdx = (this.matchIdx + dir + this.matches.length) % this.matches.length;
    this.top = Math.min(this.matches[this.matchIdx]!, this.max());
  }

  key(k: string) {
    if (this.searching) {
      if (k === "\r" || k === "\n") {
        this.query = this.input;
        this.searching = false;
        this.runSearch();
      } else if (k === "\x1b") {
        this.searching = false;
        this.input = "";
      } else if (k === "\x7f" || k === "\b") {
        this.input = this.input.slice(0, -1);
      } else if (k.length === 1 && k >= " ") {
        this.input += k;
      }
      return;
    }
    switch (k) {
      case "q":
      case "\x03":
        this.done = true;
        break;
      case "j":
      case "\x1b[B":
      case "\r":
        this.top++;
        break;
      case "k":
      case "\x1b[A":
        this.top--;
        break;
      case " ":
      case "f":
      case "\x1b[6~":
        this.top += this.rows;
        break;
      case "b":
      case "\x1b[5~":
        this.top -= this.rows;
        break;
      case "d":
        this.top += Math.floor(this.rows / 2);
        break;
      case "u":
        this.top -= Math.floor(this.rows / 2);
        break;
      case "g":
      case "\x1b[H":
        this.top = 0;
        break;
      case "G":
      case "\x1b[F":
        this.top = this.max();
        break;
      case "/":
        this.searching = true;
        this.input = "";
        break;
      case "n":
        this.nextMatch(1);
        break;
      case "N":
        this.nextMatch(-1);
        break;
    }
    this.clamp();
  }

  frame(): string {
    const out: string[] = [];
    const current = this.matchIdx >= 0 ? this.matches[this.matchIdx] : -1;
    for (let r = 0; r < this.rows; r++) {
      const i = this.top + r;
      if (i >= this.doc.painted.length) out.push("\x1b[2m~\x1b[0m\x1b[K");
      else if (i === current) out.push(`\x1b[7m${this.doc.plain[i]}\x1b[0m\x1b[K`);
      else out.push(`${this.doc.painted[i]}\x1b[K`);
    }
    out.push(this.status());
    return `\x1b[H${out.join("\r\n")}`;
  }

  private status(): string {
    const total = this.doc.painted.length;
    const bottom = Math.min(this.top + this.rows, total);
    let text: string;
    if (this.searching) {
      text = ` /${this.input}█`;
    } else {
      const pct = total ? Math.round((bottom / total) * 100) : 100;
      const where = `${this.top + 1}-${bottom}/${total} ${pct}%`;
      const found = this.query ? ` · ${this.matches.length ? `${this.matchIdx + 1}/${this.matches.length} for "${this.query}"` : `no match for "${this.query}"`}` : "";
      text = ` ${this.title} · ${where}${found} · j/k scroll · / search · q quit`;
    }
    if (text.length > this.cols) text = text.slice(0, this.cols);
    return `\x1b[7m${text.padEnd(this.cols)}\x1b[0m`;
  }
}

function writeOut(s: string): Promise<void> {
  return new Promise((resolve, reject) => {
    process.stdout.write(s, (err) => (err ? reject(err) : resolve()));
  });
}

export interface TuiOpts {
  title: string;
  render: (width: number, height: number) => Promise<Doc>;
  // when set, poll this file's mtime and reload the pager on change
  watchFile?: string;
}

export async function runTui(opts: TuiOpts): Promise<void> {
  const size = () => ({
    cols: process.stdout.columns || 80,
    rows: Math.max(2, (process.stdout.rows || 24) - 1),
  });

  let { cols, rows } = size();
  // stamp before the first render — a write during render must not be missed
  let watchStamp = opts.watchFile ? fileStamp(opts.watchFile) : "";
  const pager = new Pager(await opts.render(cols, rows), rows, cols, opts.title);

  await writeOut("\x1b[?1049h\x1b[?25l\x1b[2J");
  process.stdin.setRawMode?.(true);
  process.stdin.resume();

  const draw = () => writeOut(pager.frame());
  await draw();

  const rebuild = async () => {
    ({ cols, rows } = size());
    pager.reload(await opts.render(cols, rows), rows, cols);
    await writeOut("\x1b[2J");
    await draw();
  };

  const onResize = () => void rebuild();
  try {
    process.on("SIGWINCH", onResize);
  } catch {
    // resize events unavailable — fixed size it is
  }

  let watchTimer: ReturnType<typeof setInterval> | undefined;
  if (opts.watchFile) {
    watchTimer = setInterval(async () => {
      const m = fileStamp(opts.watchFile!);
      if (m !== watchStamp && m !== "") {
        watchStamp = m;
        await rebuild();
      }
    }, 300);
  }

  await new Promise<void>((resolve) => {
    const onData = (buf: Buffer) => {
      for (const k of parseKeys(buf.toString("utf8"))) {
        pager.key(k);
        if (pager.done) {
          process.stdin.off("data", onData);
          resolve();
          return;
        }
      }
      void draw();
    };
    process.stdin.on("data", onData);
  });

  if (watchTimer) clearInterval(watchTimer);
  try {
    process.off("SIGWINCH", onResize);
  } catch {}
  process.stdin.setRawMode?.(false);
  process.stdin.pause();
  await writeOut("\x1b[?25h\x1b[?1049l");
}

// mtime alone can miss same-instant rewrites (coarse timestamp granularity) —
// stamp on high-precision mtime AND size, freshly stat'ed every poll.
function fileStamp(path: string): string {
  try {
    const st = statSync(path);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return "";
  }
}

// --watch without --tui: clear + full redraw on every change. kitty image
// placements survive ESC[2J, so delete them explicitly before each frame.
export async function runWatch(file: string, kittyImages: boolean, render: () => Promise<string>): Promise<void> {
  const draw = async () => {
    const del = kittyImages ? "\x1b_Ga=d\x1b\\" : "";
    await writeOut(`\x1b[2J\x1b[H${del}${await render()}\n`);
  };
  // stamp BEFORE drawing: a write landing mid-render must trigger the next
  // poll (the draw is what tells the outside world we've read the file)
  let last = fileStamp(file);
  await draw();
  await new Promise<never>(() => {
    setInterval(async () => {
      const m = fileStamp(file);
      if (m !== last && m !== "") {
        last = m;
        await draw();
      }
    }, 300);
  });
}
