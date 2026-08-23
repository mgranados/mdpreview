import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Pager, parseKeys, type Doc } from "../src/tui.ts";

function doc(n: number): Doc {
  const plain = Array.from({ length: n }, (_, i) => `line ${i + 1}`);
  return { painted: plain.map((l) => `\x1b[1m${l}\x1b[0m`), plain };
}

const mk = (n = 100, rows = 10) => new Pager(doc(n), rows, 40, "test.md");

describe("pager state machine", () => {
  test("scrolling and clamping", () => {
    const p = mk();
    p.key("j");
    expect(p.top).toBe(1);
    p.key("\x1b[B");
    expect(p.top).toBe(2);
    p.key("k");
    p.key("\x1b[A");
    expect(p.top).toBe(0);
    p.key("k");
    expect(p.top).toBe(0); // clamped at top
    p.key(" ");
    expect(p.top).toBe(10);
    p.key("b");
    expect(p.top).toBe(0);
    p.key("d");
    expect(p.top).toBe(5);
    p.key("u");
    expect(p.top).toBe(0);
    p.key("G");
    expect(p.top).toBe(90); // 100 lines - 10 rows
    p.key("j");
    expect(p.top).toBe(90); // clamped at bottom
    p.key("g");
    expect(p.top).toBe(0);
  });

  test("q and ctrl-c quit", () => {
    const p = mk();
    p.key("q");
    expect(p.done).toBe(true);
    const p2 = mk();
    p2.key("\x03");
    expect(p2.done).toBe(true);
  });

  test("search jumps, n/N cycle and wrap", () => {
    const p = mk();
    for (const k of "/line 42\r") p.key(k);
    expect(p.top).toBe(41);
    expect(p.matches).toEqual([41]); // only "line 42" contains "line 42"
    for (const k of "/line 9\r") p.key(k); // matches line 9, 90..99
    expect(p.top).toBe(89); // wait — first match ≥ top(41) is line 90 at index 89
    p.key("n");
    expect(p.top).toBe(90);
    p.key("N");
    expect(p.top).toBe(89);
  });

  test("search input editing: backspace and escape", () => {
    const p = mk();
    p.key("/");
    for (const k of "abc") p.key(k);
    p.key("\x7f");
    expect(p.input).toBe("ab");
    p.key("\x1b");
    expect(p.searching).toBe(false);
    expect(p.top).toBe(0);
  });

  test("frame: viewport, erase codes, status bar, match inversion", () => {
    const p = new Pager(doc(100), 5, 70, "test.md");
    for (const k of "/line 42\r") p.key(k);
    const f = p.frame();
    expect(f.startsWith("\x1b[H")).toBe(true);
    expect(f).toContain("\x1b[7mline 42\x1b[0m"); // current match inverted, plain
    expect(f).toContain("\x1b[K");
    expect(f).toContain("test.md");
    expect(f).toContain('1/1 for "line 42"');
  });

  test("short document fills with ~ and status shows 100%", () => {
    const p = mk(3, 10);
    const f = p.frame();
    expect(f).toContain("\x1b[2m~\x1b[0m");
    expect(f).toContain("100%");
  });

  test("reload keeps proportional position", () => {
    const p = mk(100, 10);
    p.key("G");
    p.reload(doc(200), 10, 40);
    expect(p.top).toBe(180); // 90/100 → 180/200
  });
});

describe("key parsing", () => {
  test("CSI sequences stay whole", () => {
    expect(parseKeys("j\x1b[Bq\x1b[5~")).toEqual(["j", "\x1b[B", "q", "\x1b[5~"]);
    expect(parseKeys("\x1b")).toEqual(["\x1b"]);
  });
});

describe("--watch", () => {
  test("re-renders when the file changes", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mdpreview-watch-"));
    const file = join(dir, "doc.md");
    writeFileSync(file, "# Title\n\nFIRST-MARKER\n");
    const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "src", "main.ts"), "--watch", file], {
      stdout: "pipe",
    });
    // one continuous pump — racing reads against timers orphans a read()
    // whose resolved chunk is then silently dropped
    const reader = (proc.stdout as ReadableStream<Uint8Array>).getReader();
    let seen = "";
    const pump = (async () => {
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) seen += dec.decode(value);
      }
    })();
    const waitFor = async (needle: string, ms: number) => {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline && !seen.includes(needle)) {
        await new Promise((r) => setTimeout(r, 100));
      }
      return seen.includes(needle);
    };
    try {
      expect(await waitFor("FIRST-MARKER", 4000)).toBe(true);
      writeFileSync(file, "# Title\n\nSECOND-MARKER\n");
      expect(await waitFor("SECOND-MARKER", 4000)).toBe(true);
    } finally {
      proc.kill();
      await proc.exited;
      await pump.catch(() => {});
    }
  }, 12000);
});
