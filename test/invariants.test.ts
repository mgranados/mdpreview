import { describe, expect, test } from "bun:test";
import { parseDocument } from "../src/parse.ts";
import { layoutDocument, spansWidth } from "../src/layout.ts";
import { corpusFiles } from "./golden.ts";

// The soul of mdpreview, as a test: markdown syntax must never survive into
// rendered output — outside code, which reproduces its content verbatim.
const LEAKS: [string, RegExp][] = [
  ["ATX heading marker", /^\s*#{1,6}\s+\S/],
  ["strong delimiters", /\*\*\S[^*]*\*\*/],
  ["inline link syntax", /\[[^\]]+\]\([^)\s]+\)/],
  ["table delimiter row", /\|\s*:?-{2,}/],
  ["piped table row", /^\s*\|.+\|\s*$/],
  ["code fence", /^\s*(`{3,}|~{3,})/],
  ["blockquote marker", /^\s*>\s/],
];

describe("no-leak invariant", () => {
  for (const { name, text } of corpusFiles()) {
    test(name, () => {
      const lines = layoutDocument(parseDocument(text), 80);
      for (const line of lines) {
        if (line.kind === "code") continue;
        const visible = line.spans
          .filter((sp) => !sp.style.verbatim)
          .map((sp) => sp.text)
          .join("");
        for (const [what, re] of LEAKS) {
          if (re.test(visible)) throw new Error(`${what} leaked in ${name}: ${JSON.stringify(visible)}`);
        }
      }
      expect(true).toBe(true);
    });
  }
});

// Every corpus file, at narrow/normal/wide widths: no crash, no line overflow.
describe("width sweep", () => {
  for (const { name, text } of corpusFiles()) {
    test(name, () => {
      for (const width of [40, 80, 120]) {
        const lines = layoutDocument(parseDocument(text), width);
        for (const l of lines) {
          const w = spansWidth(l.spans);
          if (w > width) {
            throw new Error(`line overflows ${width} (got ${w}) in ${name}: ${JSON.stringify(l.spans.map((s) => s.text).join("")).slice(0, 120)}`);
          }
        }
      }
      expect(true).toBe(true);
    });
  }
});
