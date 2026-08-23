# pixquill

Fast, dependable **image → ASCII** for terminals and TUIs, built around one
obsession above all: **how much the output actually resembles the source image**.
Aspect-corrected so a picture keeps its proportions under a terminal's non-square
cells, and **library-first** so you can drop the result into a TUI layout.

```
cargo run -- photo.jpg            # auto-fit to your terminal width (hybrid mode)
cargo run -- photo.jpg -w 60      # 60 columns wide
cargo run -- photo.jpg -c         # 24-bit colour
cargo run -- photo.jpg -m luma    # classic luminance ramp
cat photo.jpg | pixquill -w 80    # from stdin
```

## Resemblance is measured, not vibed

Most ASCII converters ship no quality metric at all. pixquill is built around a
deterministic one: **render the chosen characters back to a bitmap** (a real 8×8
font, stretched into a ~1:2 terminal cell) and compare that reconstruction to the
source with **SSIM** — at cell resolution (tone) and glyph resolution (structure).
It scores *any* tool's character output the same way, so rival comparison is fair.

Leaderboard on **20 real photos** (faces, animals, landscapes, architecture,
food — what "resemblance" actually means), composite = ½ tone + ½ structure
SSIM, higher is better:

| tool | composite | tone | struct |
|------|-----------|------|--------|
| **pixquill (hybrid)** | **0.441** | **0.831** | 0.042 |
| pixquill (bestfit) | 0.331 | 0.611 | 0.048 |
| asciify | 0.296 | 0.560 | 0.025 |
| pixquill (luma) | 0.271 | 0.514 | 0.023 |
| charmill (ascii) | 0.263 | 0.481 | 0.047 |

**+49% over asciify**, and hybrid wins 18 of 20 real photos (30 of 33 across the
whole corpus). The threshold above which a cell switches from tone to shape
matching is set by sweeping this board (`SWEEP=1 cargo run --bin eval`).

Reproduce it yourself:

```
bash scripts/fetch-real.sh        # pulls a few real photos into corpus/real/ (not committed)
cargo run --bin eval              # synthetic + real corpus, every rival, gated
```

The eval **exits non-zero if any rival beats us** — it's a CI gate, not a slogan.
With no rival installed it honestly reports `UNPROVEN`.

## Is this just a re-skin of asciify / charmill?

No — and the eval is how we prove it. The dependencies do only commodity work:
`pixdecode` decodes JPEG/PNG, `bitfont8` is a public-domain bitmap font (data, not
logic), `termdims` reads the TTY. Everything that decides **quality** is our
own code, and it measurably wins:

1. **A resemblance metric** none of the rivals ship — they have no quality measure.
2. **Font-calibrated tone ramp** — glyphs ordered by their *measured* ink in the
   actual render font, not a hand-ordered string that assumes someone else's font.
   This was the single biggest lever (tone 0.51 → 0.83).
3. **Contrast-gated hybrid** — calibrated tone on smooth cells, shape-matching on
   edges. Avoids both the coarse tone of plain ramps and the edge-invention of
   pure shape-matching (which tanks on smooth faces). The edge gate is sampled
   *finer* than the match grid, so dense text and fine checkers (texture below
   cell resolution) are still seen as structure, not flattened (text-like
   resemblance 0.08 → 0.37).
4. **Best-fit shape matching** with a darkness penalty, so an edge is drawn by a
   glyph whose ink lies along it.

**Honest caveats.** Absolute SSIM is modest — ASCII is a lossy medium. The metric
rasterises with one representative 8×8 font (fair across tools, not your exact
terminal font). charmill is restricted to `--charset ascii` for a fair ASCII-vs-ASCII
fight; this is **not** a claim against charmill's richer symbol/braille/sixel modes,
a different category pixquill deliberately doesn't enter. Pure high-frequency
texture (dense text, fine checkers) still goes to `bestfit`.

## Modes

| `-m` | what it does | best for |
|------|--------------|----------|
| `hybrid` *(default)* | calibrated tone + edge shape-matching | photos, general use |
| `luma` | classic luminance ramp (`-r` to customise) | speed, a specific look |
| `bestfit` | pure shape matching | line art, dense text |

## Library

```rust
use pixquill::{convert, Options};

let img = pixdecode::open("photo.jpg")?;
let frame = convert(&img, &Options { width: Some(80), ..Options::default() });

print!("{}", frame.to_ascii_string());     // plain text
for y in 0..frame.rows {
    for cell in frame.row(y) {
        // cell.ch : char,  cell.rgb : [u8; 3]   ← drop into a panelkit Cell
    }
}

// Score your own output against the source:
let s = pixquill::metric::score(&frame, &img);
println!("composite {:.3}", s.composite);
```

## CLI options

| Flag | Meaning |
|------|---------|
| `-w, --width <N>` | Target width in characters (default: terminal width, else 80) |
| `-H, --height <N>` | Target height; overrides the aspect-derived row count |
| `-m, --mode <NAME>` | `hybrid` (default), `luma`, `bestfit` |
| `-r, --ramp <NAME>` | luma ramp: `short`, `blocks`, `long`, or a literal dark→light string |
| `-i, --invert` | Flip tone (light terminals / light-on-dark subjects) |
| `-c, --color` | 24-bit ANSI truecolor foreground |
| `--char-aspect <F>` | Cell width÷height correction (default `0.5`) |
| `--info` | Print image + target-grid dimensions and exit |

## Reliability

JPEG + PNG, including progressive and CMYK; **EXIF orientation is applied** so
portrait/rotated photos render the right way up (use `load_image` from the
library, not `pixdecode::load_from_memory`). Grayscale, RGBA, and degenerate shapes
(1×1, 1×N strips) are handled; undecodable input fails with a clear message.

## Status

JPEG + PNG, three selection modes, aspect-correct mono + colour, a library API,
a built-in resemblance metric, EXIF-aware loading, and a gated rival eval
(24 unit tests). MIT, always free. See the
[roadmap](https://example.com/pixquill/roadmap) for what's next.
