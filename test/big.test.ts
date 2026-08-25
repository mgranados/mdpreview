import { describe, expect, test } from "bun:test";
import { blockText } from "../src/blockfont.ts";
import { GLYPHS } from "../src/blockfont-data.ts";
import { render } from "../src/render/ansi.ts";
import { detectBigMode } from "../src/term.ts";

const base = { width: 40, color: false, hyperlinks: false };

describe("big headings", () => {
  test("detection allowlists", () => {
    expect(detectBigMode({ KITTY_WINDOW_ID: "1" })).toBe("kitty");
    expect(detectBigMode({ TERM: "xterm-kitty" })).toBe("kitty");
    expect(detectBigMode({ TERM: "foot" })).toBe("kitty");
    expect(detectBigMode({ TERM_PROGRAM: "iTerm.app" })).toBe("dec");
    expect(detectBigMode({ TERM_PROGRAM: "WezTerm" })).toBe("dec");
    expect(detectBigMode({ WT_SESSION: "x" })).toBe("dec");
    // no protocol → the universal block-font fallback (Ghostty renders neither yet)
    expect(detectBigMode({ TERM_PROGRAM: "ghostty", TERM: "xterm-ghostty" })).toBe("blocks");
    expect(detectBigMode({ TERM_PROGRAM: "Apple_Terminal" })).toBe("blocks");
    expect(detectBigMode({})).toBe("blocks");
  });

  test("dec mode: DECDHL top/bottom pair with identical text", () => {
    const out = render("# Big\n", { ...base, big: "dec" });
    expect(out).toBe("\x1b#3Big\n\x1b#4Big\n" + "━".repeat(40));
  });

  test("kitty mode: OSC 66 scale 2 plus reserved row", () => {
    const out = render("# Big\n", { ...base, big: "kitty" });
    expect(out).toBe("\x1b]66;s=2;Big\x07\n\n" + "━".repeat(40));
  });

  test("off mode: unchanged fallback", () => {
    const out = render("# Big\n", { ...base, big: "off" });
    expect(out).toBe("Big\n" + "━".repeat(40));
  });

  test("long h1 wraps at half width, each line doubled", () => {
    const out = render("# alpha beta gamma delta epsilon\n", { ...base, big: "dec" });
    const lines = out.split("\n");
    // wrapped at 20 cells: two wrapped lines → four DECDHL rows + rule
    expect(lines.length).toBe(5);
    expect(lines[0]!.startsWith("\x1b#3")).toBe(true);
    expect(lines[1]!.startsWith("\x1b#4")).toBe(true);
    expect(lines[0]!.slice(3)).toBe(lines[1]!.slice(3));
    for (const l of lines.slice(0, 4)) expect(l.length - 3).toBeLessThanOrEqual(20);
  });

  test("h2 is never doubled", () => {
    const out = render("## Sub\n", { ...base, big: "dec" });
    expect(out).toBe("Sub\n" + "─".repeat(40));
  });

  test("blocks mode: cropped half-block rows + rule, wraps at block width", () => {
    // blank ascender/descender rows crop away: "Hi" needs 4 of the 5 frame rows
    const out = render("# Hi\n", { ...base, big: "blocks" });
    const lines = out.split("\n");
    expect(lines.length).toBe(5); // 4 font rows + rule
    expect(lines[0]).toContain("▄"); // cap tops
    expect(lines[1]).toContain("█");
    expect(lines[4]).toBe("━".repeat(40));
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(40);
    // h2 untouched in blocks mode too
    expect(render("## Sub\n", { ...base, big: "blocks" })).toBe("Sub\n" + "─".repeat(40));
  });

  test("blocks mode: true lowercase, descenders extend the crop", () => {
    // distinct case renders (5×10 has real lowercase, no small-caps substitute)
    expect(render("# hi\n", { ...base, big: "blocks" })).not.toBe(render("# HI\n", { ...base, big: "blocks" }));
    // g keeps its descender row; a bare x-height title crops tighter
    const g = render("# g\n", { ...base, big: "blocks" }).split("\n");
    const x = render("# x\n", { ...base, big: "blocks" }).split("\n");
    expect(g.length).toBeGreaterThan(x.length);
  });

  test("blocks mode: printable ASCII punctuation has visible glyphs", () => {
    const punctuation = Array.from({ length: 94 }, (_, i) => String.fromCharCode(i + 33)).filter(
      (ch) => !/[A-Za-z0-9]/.test(ch),
    );
    expect(punctuation).toHaveLength(32);
    for (const ch of punctuation) {
      expect(GLYPHS[ch]).toHaveLength(10);
      expect(GLYPHS[ch]!.some((row) => row.includes("X"))).toBe(true);
      expect(blockText(ch, 10).some((row) => row.trim() !== "")).toBe(true);
    }
    // A centered short hyphen reads as punctuation, not a full-cell rule.
    expect(blockText("-", 10).map((row) => row.trimEnd())).toEqual([" ▀▀▀"]);
  });

  test("styles survive in dec mode with color", () => {
    const out = render("# Big\n", { width: 40, color: true, hyperlinks: false, big: "dec" });
    expect(out).toContain("\x1b#3\x1b[1;38;5;117mBig\x1b[0m");
    expect(out).toContain("\x1b#4\x1b[1;38;5;117mBig\x1b[0m");
  });

  test("sgr wraps outside the OSC 66 payload in kitty mode", () => {
    const out = render("# Big\n", { width: 40, color: true, hyperlinks: false, big: "kitty" });
    expect(out).toContain("\x1b[1;38;5;117m\x1b]66;s=2;Big\x07\x1b[0m");
  });
});
