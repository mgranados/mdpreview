import { describe, expect, test } from "bun:test";
import { parseDocument } from "../src/parse.ts";
import { parseInline } from "../src/inline.ts";
import { corpusFiles, expectGolden } from "./golden.ts";

describe("AST goldens over the corpus", () => {
  for (const { name, text } of corpusFiles()) {
    test(name, () => {
      const ast = parseDocument(text);
      expectGolden(`ast/${name.replace(/\.md$/, ".json")}`, JSON.stringify(ast, null, 2) + "\n");
    });
  }
});

describe("terminal-escape safety", () => {
  const escapes = (s: string) => JSON.stringify(s).match(/\\u00(0[0-8bcef]|1[0-9a-f]|9[0-9a-f]|7f)/gi)?.length ?? 0;

  test("control bytes are stripped from every context, keeping \\t and \\n", () => {
    // ESC-based title-set + SGR + a bare form-feed and DEL, in text/heading/code
    const src = "# h\x1b[31m\x07\n\np \x1b]0;PWNED\x07 v\x0cf\x7fz\n\n```\ncode \x1b[2J\x1b]0;X\x07\n```\n";
    const out = JSON.stringify(parseDocument(src));
    expect(escapes(out)).toBe(0); // no C0/C1 control chars survive into the AST
    // structural whitespace and legitimate text are untouched
    expect(out).toContain("PWNED"); // the payload's letters remain, only the ESC/BEL are gone
    expect(parseDocument("a\tb\n")).toEqual([
      { type: "paragraph", children: [{ type: "text", text: "a    b" }] },
    ]);
  });

  test("accented and wide characters (> U+009F) pass through", () => {
    const ast = parseDocument("café — 日本語 🚀\n");
    expect(ast).toEqual([{ type: "paragraph", children: [{ type: "text", text: "café — 日本語 🚀" }] }]);
  });
});

describe("parser specifics", () => {
  test("heading levels and no-syntax content", () => {
    const ast = parseDocument("# One\n\n## Two **bold**\n");
    expect(ast).toEqual([
      { type: "heading", level: 1, children: [{ type: "text", text: "One" }] },
      {
        type: "heading",
        level: 2,
        children: [
          { type: "text", text: "Two " },
          { type: "strong", children: [{ type: "text", text: "bold" }] },
        ],
      },
    ]);
  });

  test("yaml frontmatter is skipped, hr documents are not", () => {
    const withFm = parseDocument("---\ntitle: x\ntags: [a, b]\n---\n\n# Real\n");
    expect(withFm).toEqual([{ type: "heading", level: 1, children: [{ type: "text", text: "Real" }] }]);
    // a document that opens with a genuine hr keeps it
    const hrDoc = parseDocument("---\n\nplain paragraph\n");
    expect(hrDoc[0]!.type).toBe("hr");
  });

  test("seven hashes is a paragraph", () => {
    const ast = parseDocument("####### nope\n");
    expect(ast[0]!.type).toBe("paragraph");
  });

  test("table shape", () => {
    const ast = parseDocument("| a | b |\n|:--|--:|\n| 1 | 2 |\n| 3 | 4 |\n");
    const t = ast[0]!;
    if (t.type !== "table") throw new Error("expected table");
    expect(t.align).toEqual(["left", "right"]);
    expect(t.header.length).toBe(2);
    expect(t.rows.length).toBe(2);
  });

  test("pipe-count mismatch is not a table", () => {
    const ast = parseDocument("| a | b | c |\n|---|---|\nx\n");
    expect(ast[0]!.type).toBe("paragraph");
  });

  test("nested list depth", () => {
    const ast = parseDocument("- a\n  - b\n    - c\n");
    const l1 = ast[0]!;
    if (l1.type !== "list") throw new Error("expected list");
    const l2 = l1.items[0]!.blocks[1]!;
    if (l2.type !== "list") throw new Error("expected nested list");
    const l3 = l2.items[0]!.blocks[1]!;
    expect(l3.type).toBe("list");
  });

  test("task items", () => {
    const ast = parseDocument("- [ ] open\n- [x] done\n- plain\n");
    const l = ast[0]!;
    if (l.type !== "list") throw new Error("expected list");
    expect(l.items.map((it) => it.checked)).toEqual([false, true, null]);
  });

  test("code fence preserves markdown verbatim", () => {
    const ast = parseDocument("```\n# not a heading\n**not bold**\n```\n");
    expect(ast).toEqual([{ type: "code", lang: "", text: "# not a heading\n**not bold**" }]);
  });

  test("unclosed fence swallows to EOF without crash", () => {
    const ast = parseDocument("```js\nlet x = 1;\n");
    expect(ast).toEqual([{ type: "code", lang: "js", text: "let x = 1;" }]);
  });

  test("hr beats list", () => {
    expect(parseDocument("- - -\n")[0]!.type).toBe("hr");
    expect(parseDocument("- item\n")[0]!.type).toBe("list");
  });

  test("inline: code span protects contents", () => {
    expect(parseInline("`**x**`")).toEqual([{ type: "code", text: "**x**" }]);
  });

  test("inline: link with nested brackets and title", () => {
    expect(parseInline('[a [b] c](https://e.com "t")')).toEqual([
      { type: "link", href: "https://e.com", children: [{ type: "text", text: "a [b] c" }] },
    ]);
  });

  test("inline: bare url trailing punctuation", () => {
    const r = parseInline("see https://example.com/x.");
    expect(r).toEqual([
      { type: "text", text: "see " },
      { type: "link", href: "https://example.com/x", children: [{ type: "text", text: "https://example.com/x" }] },
      { type: "text", text: "." },
    ]);
  });

  test("inline: snake_case untouched", () => {
    expect(parseInline("snake_case_word")).toEqual([{ type: "text", text: "snake_case_word" }]);
  });

  test("inline: hard vs soft breaks", () => {
    expect(parseInline("a  \nb")).toEqual([
      { type: "text", text: "a" },
      { type: "br", hard: true },
      { type: "text", text: "b" },
    ]);
    expect(parseInline("a\nb")).toEqual([
      { type: "text", text: "a" },
      { type: "br", hard: false },
      { type: "text", text: "b" },
    ]);
  });
});
