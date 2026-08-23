import { describe, expect, test } from "bun:test";
import { render } from "../src/render/ansi.ts";
import { parseDocument } from "../src/parse.ts";
import { layoutDocument, spansWidth } from "../src/layout.ts";

const plain = (src: string, width: number) => render(src, { width, color: false, hyperlinks: false });

describe("tables", () => {
  test("box-drawn grid, no pipes, measured columns", () => {
    const out = plain("| a | bee |\n|---|-----|\n| 1 | 2 |\n", 80);
    expect(out).toBe(
      [
        "┌─────┬─────┐",
        "│ a   │ bee │",
        "├─────┼─────┤",
        "│ 1   │ 2   │",
        "└─────┴─────┘",
      ].join("\n"),
    );
  });

  test("alignment: left, center, right", () => {
    const out = plain("| L | C | R |\n|:--|:-:|--:|\n| a | b | c |\n", 80);
    expect(out).toBe(
      [
        "┌─────┬─────┬─────┐",
        "│ L   │  C  │   R │",
        "├─────┼─────┼─────┤",
        "│ a   │  b  │   c │",
        "└─────┴─────┴─────┘",
      ].join("\n"),
    );
  });

  test("wide table shrinks and wraps cells to fit the width", () => {
    const src =
      "| one long header | two long header |\n|---|---|\n| some very long content that wraps | more very long content here |\n";
    const out = plain(src, 40);
    for (const line of out.split("\n")) expect(line.length).toBeLessThanOrEqual(40);
    expect(out).toContain("┌");
    expect(out.split("\n").length).toBeGreaterThan(5); // cells wrapped to multiple lines
  });

  test("header-only table renders", () => {
    const out = plain("| a | b |\n|---|---|\n", 80);
    expect(out).toContain("│ a   │ b   │");
    expect(out).toContain("└");
  });

  test("inline styles survive inside cells", () => {
    const out = plain("| x |\n|---|\n| **bold** stays |\n", 80);
    expect(out).toContain("bold stays");
    expect(out).not.toContain("**");
  });

  test("escaped pipe is content, not a cell split", () => {
    const out = plain("| a | b |\n|---|---|\n| x \\| y | z |\n", 80);
    expect(out).toContain("x | y");
  });

  test("extreme narrow width never overflows", () => {
    const src = "| aaaa | bbbb | cccc | dddd | eeee |\n|---|---|---|---|---|\n| 1 | 2 | 3 | 4 | 5 |\n";
    for (const width of [20, 24, 30]) {
      const lines = layoutDocument(parseDocument(src), width);
      for (const l of lines) expect(spansWidth(l.spans)).toBeLessThanOrEqual(width);
    }
  });
});
