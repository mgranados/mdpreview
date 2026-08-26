import { expect, test } from "vitest";
import { spawn } from "node:child_process";
import { join } from "node:path";

const MAIN = join(import.meta.dirname, "..", "src", "main.ts");
import { render } from "../src/render/ansi.ts";
import { VERSION } from "../src/version.ts";
import { readFileSync } from "node:fs";

test("src/version.ts matches package.json (run: node tools/sync-version.mjs)", () => {
  const pkg = JSON.parse(readFileSync(join(import.meta.dirname, "..", "package.json"), "utf8"));
  expect(VERSION).toBe(pkg.version);
});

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
  const proc = spawn(process.execPath, [MAIN, "-"], { stdio: ["pipe", "pipe", "inherit"] });
  const chunks: Buffer[] = [];
  proc.stdout.on("data", (c: Buffer) => chunks.push(c));
  proc.stdin.end(big);
  await new Promise<void>((resolve, reject) => {
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))));
  });
  const out = Buffer.concat(chunks).toString("utf8");
  expect(out.length).toBeGreaterThan(100_000);
  expect(out.trimEnd().endsWith("END-MARKER")).toBe(true);
});
