#!/usr/bin/env node
import { readFileSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { text as streamText } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { type RenderOpts, renderAst } from "./render/ansi.ts";
import { detectBigMode, detectImageMode } from "./term.ts";
import { type LoadedImage, collectImageSrcs, prepareImage, sniffImage } from "./image.ts";
import { parseDocument } from "./parse.ts";
import { runTui, runWatch } from "./tui.ts";
import pkg from "../package.json" with { type: "json" };

const VERSION = pkg.version; // single source of truth; inlined at compile time

const USAGE = `mdpreview — markdown, rendered honestly in your terminal

usage: mdpreview [file.md ...]     render file(s)
       cat file.md | mdpreview    render stdin

  -t, --tui        full-screen pager: j/k scroll, space/b page, g/G ends,
                   / search then n/N, q quit; add --watch to live-reload
      --watch      re-render when the file changes (tmux-split live preview)
  -w, --width N    render width (default: terminal width)
      --no-color   plain output (also via NO_COLOR)
      --color      force color even when piped
      --images=M   image rendering: auto (default), kitty, iterm, ascii, off
                   auto picks kitty (kitty/Ghostty), iterm (iTerm2/WezTerm),
                   or ascii — universal sextant cell art, used everywhere
                   else and inside --tui
      --big=MODE   big h1 headings: auto (default), dec, kitty, blocks, off
                   auto: iTerm2/WezTerm/xterm get DECDHL double-height,
                   kitty/foot get OSC 66, everything else (Ghostty included)
                   gets the built-in block pixel font — bigger everywhere
  -v, --version    print version
  -h, --help       this help`;

interface Cli {
  files: string[];
  width?: number;
  color?: boolean;
  big: string;
  images: string;
  tui: boolean;
  watch: boolean;
}

interface Input {
  name: string;
  text: string;
}

function fail(message: string, code = 1): never {
  console.error(`mdpreview: ${message}`);
  process.exit(code);
}

function parseArgs(argv: string[]): Cli {
  const cli: Cli = { files: [], big: "auto", images: "auto", tui: false, watch: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "-v" || a === "--version") {
      console.log(`mdpreview ${VERSION}`);
      process.exit(0);
    } else if (a === "-h" || a === "--help") {
      console.log(USAGE);
      process.exit(0);
    } else if (a === "--no-color") cli.color = false;
    else if (a === "--color") cli.color = true;
    else if (a === "-w" || a === "--width") cli.width = Number(argv[++i]);
    else if (a.startsWith("--width=")) cli.width = Number(a.slice("--width=".length));
    else if (a === "--big") cli.big = "auto";
    else if (a.startsWith("--big=")) cli.big = a.slice("--big=".length);
    else if (a.startsWith("--images=")) cli.images = a.slice("--images=".length);
    else if (a === "-t" || a === "--tui") cli.tui = true;
    else if (a === "--watch") cli.watch = true;
    else if (a !== "-" && a.startsWith("-")) fail(`unknown option ${a}\n\n${USAGE}`, 2);
    else cli.files.push(a);
  }
  if (!["auto", "dec", "kitty", "blocks", "off"].includes(cli.big))
    fail(`--big must be auto, dec, kitty, blocks, or off (got ${cli.big})`, 2);
  if (!["auto", "kitty", "iterm", "ascii", "off"].includes(cli.images))
    fail(`--images must be auto, kitty, iterm, ascii, or off (got ${cli.images})`, 2);
  return cli;
}

// "auto" settings resolve against the terminal; piped output gets plain text.
function resolveOpts(cli: Cli): RenderOpts {
  const isTTY = process.stdout.isTTY === true;
  // piped stdout has no size — honor COLUMNS (Claude Code, tmux, scripts) before 80
  const envCols = Number(process.env.COLUMNS ?? "");
  return {
    width: cli.width && cli.width > 0 ? cli.width : (isTTY && process.stdout.columns) || (envCols > 0 && envCols) || 80,
    color: cli.color ?? (isTTY && !process.env.NO_COLOR),
    hyperlinks: isTTY,
    margin: 2, // page margin (see RenderOpts.margin)
    big: (cli.big === "auto" ? (isTTY ? detectBigMode() : "off") : cli.big) as RenderOpts["big"],
    images: (cli.images === "auto" ? (isTTY ? detectImageMode() : "off") : cli.images) as RenderOpts["images"],
  };
}

async function readInputs(files: string[]): Promise<Input[]> {
  if (files.length === 0 || (files.length === 1 && files[0] === "-")) {
    return [{ name: "<stdin>", text: await streamText(process.stdin) }];
  }
  const inputs: Input[] = [];
  for (const f of files) inputs.push({ name: f, text: await readInput(f) });
  return inputs;
}

async function readInput(f: string): Promise<string> {
  try {
    return await readFile(f, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    return fail(code === "ENOENT" ? `no such file: ${f}` : `cannot read ${f}${code ? ` (${code})` : ""}`);
  }
}

const isUrl = (s: string) => /^https?:\/\//.test(s);

// One fetch per URL per process — TUI resizes and watch reloads rebuild the
// loader and must not re-download. Failures cached too: a dead URL would
// otherwise stall every re-render for the full 3s timeout.
const remoteBytes = new Map<string, Uint8Array | null>();
async function fetchImage(url: string): Promise<Uint8Array | null> {
  const hit = remoteBytes.get(url);
  if (hit !== undefined) return hit;
  let out: Uint8Array | null = null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    if (res.ok) out = new Uint8Array(await res.arrayBuffer());
  } catch {
    // unreachable image → placeholder
  }
  remoteBytes.set(url, out);
  return out;
}

// Local paths resolve relative to the markdown file; everything is prefetched
// and prepared (decode/transcode per mode) up front — layout is synchronous.
async function makeImageLoader(docs: { name: string; srcs: string[] }[], mode: RenderOpts["images"]) {
  const docDir = (docName: string) => (docName === "<stdin>" ? process.cwd() : dirname(resolve(docName)));
  const remote = new Map<string, LoadedImage | null>();
  const local = new Map<string, LoadedImage | null>();
  if (mode === "kitty" || mode === "iterm" || mode === "ascii") {
    const urls = new Set<string>();
    const paths = new Set<string>();
    for (const d of docs) for (const s of d.srcs) (isUrl(s) ? urls.add(s) : paths.add(resolve(docDir(d.name), s)));
    // everything in parallel — decode/transcode wall time is the slowest
    // image, not the sum of all of them
    await Promise.all([
      ...[...urls].map(async (url) => {
        const bytes = await fetchImage(url);
        remote.set(url, bytes ? await prepareImage(sniffImage(bytes), mode) : null);
      }),
      ...[...paths].map(async (path) => {
        try {
          local.set(path, await prepareImage(sniffImage(new Uint8Array(readFileSync(path))), mode));
        } catch {
          local.set(path, null);
        }
      }),
    ]);
  }
  return (docName: string) => (src: string) => {
    if (isUrl(src)) return remote.get(src) ?? null;
    const path = resolve(docDir(docName), src);
    const pre = local.get(path);
    if (pre !== undefined) return pre;
    // not in the prepass (e.g. src appeared after parse) → sync best effort
    try {
      return sniffImage(new Uint8Array(readFileSync(path)));
    } catch {
      return null;
    }
  };
}

function banner(name: string, width: number): string {
  const bar = "═".repeat(Math.min(width, 60));
  return `\n${bar}\n ${name}\n${bar}\n`;
}

async function startTui(cli: Cli, opts: RenderOpts) {
  if (process.stdout.isTTY !== true || process.stdin.isTTY !== true) fail("--tui needs an interactive terminal");
  if (cli.files.length === 0 || cli.files.includes("-"))
    fail("--tui needs file arguments (not stdin — the keyboard uses it)");

  // pixel images and protocol big-headings interact badly with viewport
  // slicing — the pager uses the block font and cell-art images instead
  const shared: Partial<RenderOpts> = {
    big: opts.big === "dec" || opts.big === "kitty" ? "blocks" : opts.big,
    images: opts.images === "kitty" || opts.images === "iterm" ? "ascii" : opts.images,
  };
  const renderDoc = async (width: number) => {
    const painted: string[] = [];
    const plain: string[] = [];
    for (const f of cli.files) {
      // parsed once per render; the loader rebuild picks up new images on
      // --watch, and fetch/decode caches make it cheap on resize
      const ast = parseDocument(await readInput(f));
      const loaderFor = await makeImageLoader([{ name: f, srcs: collectImageSrcs(ast) }], shared.images);
      if (cli.files.length > 1) {
        painted.push(banner(f, width));
        plain.push(banner(f, width));
      }
      painted.push(renderAst(ast, { ...opts, ...shared, width, loadImage: loaderFor(f) }));
      plain.push(renderAst(ast, { ...opts, ...shared, width, color: false, hyperlinks: false, loadImage: loaderFor(f) }));
    }
    return { painted: painted.join("\n").split("\n"), plain: plain.join("\n").split("\n") };
  };

  await runTui({
    title: cli.files.join(" "),
    render: renderDoc,
    watchFile: cli.watch && cli.files.length === 1 ? cli.files[0] : undefined,
  });
}

async function main(argv: string[]) {
  const cli = parseArgs(argv);
  const opts = resolveOpts(cli);

  if (cli.tui) return startTui(cli, opts);

  if (cli.watch) {
    const file = cli.files.length === 1 && cli.files[0] !== "-" ? cli.files[0]! : fail("--watch needs exactly one file");
    return runWatch(file, opts.images === "kitty", async () => {
      const ast = parseDocument(await readInput(file));
      const loaderFor = await makeImageLoader([{ name: file, srcs: collectImageSrcs(ast) }], opts.images);
      return renderAst(ast, { ...opts, loadImage: loaderFor(file) });
    });
  }

  const inputs = await readInputs(cli.files);
  const docs = inputs.map((i) => ({ name: i.name, ast: parseDocument(i.text) }));
  const loaderFor = await makeImageLoader(
    docs.map((d) => ({ name: d.name, srcs: collectImageSrcs(d.ast) })),
    opts.images,
  );
  const out: string[] = [];
  for (const d of docs) {
    if (docs.length > 1) out.push(banner(d.name, opts.width));
    out.push(renderAst(d.ast, { ...opts, loadImage: loaderFor(d.name) }));
  }
  // process.stdout.write awaited to completion — NOT console.log (a large
  // write into a pipe is cut at the 64KB buffer when the process exits early)
  // EPIPE means the reader closed early (mdpreview … | head) — end quietly, not a crash
  process.stdout.on("error", (err: NodeJS.ErrnoException) => {
    if (err?.code === "EPIPE") process.exit(0);
    throw err;
  });
  await new Promise<void>((resolveWrite, reject) => {
    process.stdout.write(out.join("\n") + "\n", (err) => (err ? reject(err) : resolveWrite()));
  }).catch((err: NodeJS.ErrnoException) => {
    if (err?.code === "EPIPE") process.exit(0);
    throw err;
  });
}

// entry check: import.meta.main where the runtime has it (Bun, Node ≥ 24.2 —
// and the only thing that works inside a compiled Bun binary), else compare
// the resolved script path — the npm bin symlink is realpath'd on both sides
function isMain(): boolean {
  const meta = import.meta as ImportMeta & { main?: boolean };
  if (typeof meta.main === "boolean") return meta.main;
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) main(process.argv.slice(2));
