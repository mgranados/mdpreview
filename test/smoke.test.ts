import { expect, test } from "bun:test";
import { join } from "node:path";
import { render } from "../src/render/ansi.ts";

test("render returns a string", () => {
  const out = render("# hi\n", { width: 80, color: false, hyperlinks: false });
  expect(typeof out).toBe("string");
  expect(out.length).toBeGreaterThan(0);
});

// regression: output/input over the 64KB pipe buffer must not truncate —
// console.log of a big string into a pipe is cut when the process exits, and
// process.stdin's async iterator has its own 64KB gotcha. Both piped ways.
test("documents over 64KB survive the pipe in both directions", async () => {
  const big = "start of document\n\n" + "a paragraph of filler text\n\n".repeat(4000) + "END-MARKER\n";
  expect(big.length).toBeGreaterThan(100_000);
  const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "src", "main.ts"), "-"], {
    stdin: new TextEncoder().encode(big),
    stdout: "pipe",
  });
  const out = await new Response(proc.stdout).text();
  expect(out.length).toBeGreaterThan(100_000);
  expect(out.trimEnd().endsWith("END-MARKER")).toBe(true);
});
