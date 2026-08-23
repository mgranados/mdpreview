import { describe, expect, test } from "bun:test";
import { render } from "../src/render/ansi.ts";
import { corpusFiles, expectGolden } from "./golden.ts";

const OPTS = { width: 80, color: true, hyperlinks: true };

describe("ANSI render goldens at width 80", () => {
  for (const { name, text } of corpusFiles()) {
    test(name, () => {
      expectGolden(`ansi/${name.replace(/\.md$/, ".txt")}`, render(text, OPTS) + "\n");
    });
  }
});

describe("render specifics", () => {
  test("heading loses the hash and gains a rule", () => {
    const out = render("# Title\n", { width: 20, color: false, hyperlinks: false });
    expect(out).toBe("Title\n" + "━".repeat(20));
  });

  test("margin: indents every line inside width, blank line top and bottom", () => {
    const out = render("# Title\n\ntext\n", { width: 20, color: false, hyperlinks: false, margin: 2 });
    const lines = out.split("\n");
    expect(lines[0]).toBe(""); // top padding
    expect(lines[lines.length - 1]).toBe(""); // bottom padding
    expect(lines).toContain("  Title");
    expect(lines).toContain("  " + "━".repeat(16)); // rule spans width minus margins
    expect(lines).toContain("  text");
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(20);
  });

  test("margin: DECDHL double-width rows get a half-width indent", () => {
    const out = render("# Big\n", { width: 20, color: false, hyperlinks: false, margin: 2, big: "dec" });
    expect(out).toContain("\x1b#3 Big");
    expect(out).toContain("\x1b#4 Big");
  });

  test("paragraph reflows to width", () => {
    const out = render("one two three four five\n", { width: 10, color: false, hyperlinks: false });
    expect(out).toBe("one two\nthree four\nfive");
  });

  test("soft breaks reflow, hard breaks hold", () => {
    expect(render("a\nb\n", { width: 80, color: false, hyperlinks: false })).toBe("a b");
    expect(render("a  \nb\n", { width: 80, color: false, hyperlinks: false })).toBe("a\nb");
  });

  test("link renders text only, wrapped in OSC 8", () => {
    const out = render("[click here](https://e.com)\n", { width: 80, color: false, hyperlinks: true });
    expect(out).toBe("\x1b]8;;https://e.com\x1b\\click here\x1b]8;;\x1b\\");
  });

  test("no color, no hyperlinks → plain text", () => {
    const out = render("**bold** and [text](https://e.com)\n", { width: 80, color: false, hyperlinks: false });
    expect(out).toBe("bold and text");
  });

  test("nested bullets change glyph by depth", () => {
    const out = render("- a\n  - b\n    - c\n", { width: 80, color: false, hyperlinks: false });
    expect(out).toBe("• a\n  ◦ b\n    ▪ c");
  });

  test("ordered list numbers align right", () => {
    const out = render("9. nine\n10. ten\n", { width: 80, color: false, hyperlinks: false });
    expect(out).toBe(" 9. nine\n10. ten");
  });

  test("task boxes", () => {
    const out = render("- [ ] open\n- [x] done\n", { width: 80, color: false, hyperlinks: false });
    expect(out).toBe("☐ open\n☑ done");
  });

  test("blockquote gets a bar, not a marker", () => {
    const out = render("> quoted text\n", { width: 80, color: false, hyperlinks: false });
    expect(out).toBe("│ quoted text");
  });

  test("code block pads to width and keeps content verbatim", () => {
    const out = render("```\n# not a heading\n```\n", { width: 20, color: false, hyperlinks: false });
    expect(out).toBe(" # not a heading    ");
  });

  test("wrapped list item aligns under its text (hanging indent)", () => {
    const out = render("- alpha beta gamma delta\n", { width: 14, color: false, hyperlinks: false });
    expect(out).toBe("• alpha beta\n  gamma delta");
  });

  test("over-wide code lines truncate with a marker, never tear", () => {
    const wide = "A".repeat(60);
    const out = render("```\n" + wide + "\nshort\n```\n", { width: 40, color: false, hyperlinks: false });
    const lines = out.split("\n");
    expect(lines.length).toBe(2); // one line per source line — no wrap
    expect(lines[0]).toBe(" " + "A".repeat(37) + "… ");
    expect(lines[1]).toBe(" short" + " ".repeat(34));
  });

  test("long url hard-chunks instead of overflowing", () => {
    const url = "https://example.com/" + "x".repeat(100);
    const out = render(url + "\n", { width: 40, color: false, hyperlinks: false });
    for (const line of out.split("\n")) expect(line.length).toBeLessThanOrEqual(40);
  });
});
