import { expect } from "vitest";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const GOLDEN_DIR = join(import.meta.dirname, "golden");
const CORPUS_DIR = join(import.meta.dirname, "corpus");

export function corpusFiles(): { name: string; text: string }[] {
  return readdirSync(CORPUS_DIR)
    .filter((f) => f.endsWith(".md"))
    .sort()
    .map((f) => ({ name: f, text: readFileSync(join(CORPUS_DIR, f), "utf8") }));
}

// Compare `actual` against test/golden/<name>; UPDATE_GOLDEN=1 rewrites the file.
export function expectGolden(name: string, actual: string) {
  const path = join(GOLDEN_DIR, name);
  if (process.env.UPDATE_GOLDEN) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, actual);
    return;
  }
  let expected: string;
  try {
    expected = readFileSync(path, "utf8");
  } catch {
    throw new Error(`missing golden ${name} — run: UPDATE_GOLDEN=1 npm test`);
  }
  expect(actual).toBe(expected);
}
