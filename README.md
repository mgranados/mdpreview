# mdpreview

Markdown, **preview** in your terminal — the way a browser would show
it, mapped to what a terminal can show. Zero dependencies

```
mdpreview README.md              # render
mdpreview --tui doc.md           # full-screen pager: j/k scroll, / search, q quit
mdpreview --tui --watch doc.md   # live preview, re-renders on save
```

![mdpreview rendering headings, lists, a quote, code, and a box-drawn table](https://raw.githubusercontent.com/mgranados/mdpreview/main/docs/showcase.png)

![scrolling a document whose images render as real pixels in the terminal](https://raw.githubusercontent.com/mgranados/mdpreview/main/docs/gallery.gif)

*Real pixels, in a terminal — `examples/gallery.md`, artworks via The Met Open Access.*

## Install

```
npm install -g @marttinn/mdpreview   # or try it first: npx @marttinn/mdpreview README.md
```

Requires [Node](https://nodejs.org) ≥ 18 — no other runtime, no
dependencies. The published package is plain JS; tested on Node 18, 20, 22,
and 25. (Running straight from a clone, `node src/main.ts`, needs Node ≥ 22.18
for built-in TypeScript; on older Node use `npm run build && node dist/main.js`.)

[Bun](https://bun.sh) ≥ 1.3.14 also works (`bunx @marttinn/mdpreview`) and
unlocks one extra: JPEG/WebP/GIF images decoded via `Bun.Image` — see
[Images](#images-by-runtime). A standalone binary can be built from a clone
with `bun run build:binary` → `./mdpreview`.

## What renders

- **Headings** become visual hierarchy: h1 draws **big** everywhere — true
  double-height glyphs where a protocol exists (iTerm2/WezTerm/xterm, kitty),
  a built-in pixel font in every other terminal
- **Images** render as real pixels (kitty/iTerm2 graphics, JPEG auto-transcoded)
  or as universal cell-art mosaics — including inside the pager (`--images`)
- **Tables** become box-drawn aligned grids; **links** clickable text (OSC 8);
  paragraphs reflow to your width
- **Mermaid** flowcharts (flattened subgraphs, long links, feedback cycles),
  responsive sequence diagrams (loop/alt frames, notes), pie charts, and git
  graphs draw as diagrams, laid out by mdpreview's own engine — no headless
  browser

## Zero dependencies

`"dependencies": {}` — parser, layout, renderer, diagrams, pixel font, and
PNG decoder are all in this repo, on the Node stdlib alone. Safe on untrusted
files: terminal-escape bytes are stripped at parse time.

## Images by runtime

| | PNG | JPEG / WebP / GIF |
|---|---|---|
| kitty / Ghostty (`--images=kitty`) | pixels | Node: placeholder · Bun: transcoded to PNG, pixels |
| iTerm2 / WezTerm (`--images=iterm`) | pixels | pixels (the terminal decodes) |
| everywhere else + `--tui` (`--images=ascii`) | cell art | Node: placeholder · Bun: cell art |

kitty's protocol is PNG-only and cell art needs decoded pixels; mdpreview
decodes PNG itself and, when running under Bun, uses `Bun.Image` for the other
formats. Under Node those degrade to the `[image: alt]` placeholder.

## Credits

- **Image rendering**: in kitty/Ghostty and iTerm2/WezTerm the *terminal* draws
  the real pixels — mdpreview base64-wraps the bytes in the terminal's graphics
  protocol ([kitty graphics](https://sw.kovidgoyal.net/kitty/graphics-protocol/),
  [iTerm2 inline images](https://iterm2.com/documentation-images.html)) and the
  terminal decodes them. PNGs are decoded in-repo (`node:zlib` + a spec
  unfilter) for the universal sextant cell-art fallback; under Bun,
  [`Bun.Image`](https://bun.sh/blog/bun-v1.4) additionally transcodes
  JPEG/WebP/GIF → PNG for kitty (which is PNG-only) and for cell art — still
  zero npm dependencies.
- **Big-heading font**: clR5×10 from the [Schumacher "clean" bitmap family](https://gitlab.freedesktop.org/xorg/font/schumacher-misc),
  © 1989 Dale Schumacher, freely redistributable. Embedded as generated bitmap
  data (`tools/make-blockfont.ts`), drawn as half-blocks with edge-collision
  kerning.
- **Example gallery** (`examples/gallery.md`): artworks by Sargent, Hokusai, Van Gogh,
  Bruegel, and Dürer via [The Met Open Access](https://www.metmuseum.org/about-the-met/policies-and-documents/open-access)
  (CC0), plus [NASA image library](https://images.nasa.gov) photos (public
  domain). Per-image credits inline in the file.

## License

[MIT](LICENSE)
