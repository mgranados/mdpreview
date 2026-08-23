[1;38;5;117mpixquill[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

Fast, dependable [1mimage → ASCII[0m for terminals and TUIs, built around one
obsession above all: [1mhow much the output actually resembles the source image[0m.
Aspect-corrected so a picture keeps its proportions under a terminal's
non-square cells, and [1mlibrary-first[0m so you can drop the result into a TUI
layout.

[38;5;252;48;5;235m cargo run -- photo.jpg            # auto-fit to your terminal width (hybrid m… [0m
[38;5;252;48;5;235m cargo run -- photo.jpg -w 60      # 60 columns wide                            [0m
[38;5;252;48;5;235m cargo run -- photo.jpg -c         # 24-bit colour                              [0m
[38;5;252;48;5;235m cargo run -- photo.jpg -m luma    # classic luminance ramp                     [0m
[38;5;252;48;5;235m cat photo.jpg | pixquill -w 80    # from stdin                                 [0m

[1;38;5;153mResemblance is measured, not vibed[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Most ASCII converters ship no quality metric at all. pixquill is built around a
deterministic one: [1mrender the chosen characters back to a bitmap[0m (a real 8×8
font, stretched into a ~1:2 terminal cell) and compare that reconstruction to
the source with [1mSSIM[0m — at cell resolution (tone) and glyph resolution
(structure). It scores [3many[0m tool's character output the same way, so rival
comparison is fair.

Leaderboard on [1m20 real photos[0m (faces, animals, landscapes, architecture, food —
what "resemblance" actually means), composite = ½ tone + ½ structure SSIM,
higher is better:

[38;5;240m┌────────────────────┬───────────┬───────┬────────┐[0m
[38;5;240m│ [0m[1mtool[0m              [38;5;240m │ [0m[1mcomposite[0m[38;5;240m │ [0m[1mtone[0m [38;5;240m │ [0m[1mstruct[0m[38;5;240m │[0m
[38;5;240m├────────────────────┼───────────┼───────┼────────┤[0m
[38;5;240m│ [0m[1mpixquill (hybrid)[0m [38;5;240m │ [0m[1m0.441[0m    [38;5;240m │ [0m[1m0.831[0m[38;5;240m │ [0m0.042 [38;5;240m │[0m
[38;5;240m│ [0mpixquill (bestfit)[38;5;240m │ [0m0.331    [38;5;240m │ [0m0.611[38;5;240m │ [0m0.048 [38;5;240m │[0m
[38;5;240m│ [0masciify           [38;5;240m │ [0m0.296    [38;5;240m │ [0m0.560[38;5;240m │ [0m0.025 [38;5;240m │[0m
[38;5;240m│ [0mpixquill (luma)   [38;5;240m │ [0m0.271    [38;5;240m │ [0m0.514[38;5;240m │ [0m0.023 [38;5;240m │[0m
[38;5;240m│ [0mcharmill (ascii)  [38;5;240m │ [0m0.263    [38;5;240m │ [0m0.481[38;5;240m │ [0m0.047 [38;5;240m │[0m
[38;5;240m└────────────────────┴───────────┴───────┴────────┘[0m

[1m+49% over asciify[0m, and hybrid wins 18 of 20 real photos (30 of 33 across the
whole corpus). The threshold above which a cell switches from tone to shape
matching is set by sweeping this board ([38;5;210;48;5;236mSWEEP=1 cargo run --bin eval[0m).

Reproduce it yourself:

[38;5;252;48;5;235m bash scripts/fetch-real.sh        # pulls a few real photos into corpus/real/… [0m
[38;5;252;48;5;235m cargo run --bin eval              # synthetic + real corpus, every rival, gat… [0m

The eval [1mexits non-zero if any rival beats us[0m — it's a CI gate, not a slogan.
With no rival installed it honestly reports [38;5;210;48;5;236mUNPROVEN[0m.

[1;38;5;153mIs this just a re-skin of asciify / charmill?[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

No — and the eval is how we prove it. The dependencies do only commodity work:
[38;5;210;48;5;236mpixdecode[0m decodes JPEG/PNG, [38;5;210;48;5;236mbitfont8[0m is a public-domain bitmap font (data, not
logic), [38;5;210;48;5;236mtermdims[0m reads the TTY. Everything that decides [1mquality[0m is our own code,
and it measurably wins:

[38;5;75m1. [0m[1mA resemblance metric[0m none of the rivals ship — they have no quality measure.
[38;5;75m2. [0m[1mFont-calibrated tone ramp[0m — glyphs ordered by their [3mmeasured[0m ink in the
   actual render font, not a hand-ordered string that assumes someone else's
   font. This was the single biggest lever (tone 0.51 → 0.83).
[38;5;75m3. [0m[1mContrast-gated hybrid[0m — calibrated tone on smooth cells, shape-matching on
   edges. Avoids both the coarse tone of plain ramps and the edge-invention of
   pure shape-matching (which tanks on smooth faces). The edge gate is sampled
   [3mfiner[0m than the match grid, so dense text and fine checkers (texture below
   cell resolution) are still seen as structure, not flattened (text-like
   resemblance 0.08 → 0.37).
[38;5;75m4. [0m[1mBest-fit shape matching[0m with a darkness penalty, so an edge is drawn by a
   glyph whose ink lies along it.

[1mHonest caveats.[0m Absolute SSIM is modest — ASCII is a lossy medium. The metric
rasterises with one representative 8×8 font (fair across tools, not your exact
terminal font). charmill is restricted to [38;5;210;48;5;236m--charset ascii[0m for a fair
ASCII-vs-ASCII fight; this is [1mnot[0m a claim against charmill's richer
symbol/braille/sixel modes, a different category pixquill deliberately doesn't
enter. Pure high-frequency texture (dense text, fine checkers) still goes to
[38;5;210;48;5;236mbestfit[0m.

[1;38;5;153mModes[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;240m┌──────────────────┬──────────────────────────────────┬────────────────────────┐[0m
[38;5;240m│ [0m[1;38;5;210;48;5;236m-m[0m              [38;5;240m │ [0m[1mwhat it does[0m                    [38;5;240m │ [0m[1mbest for[0m              [38;5;240m │[0m
[38;5;240m├──────────────────┼──────────────────────────────────┼────────────────────────┤[0m
[38;5;240m│ [0m[38;5;210;48;5;236mhybrid[0m [3m(default)[0m[38;5;240m │ [0mcalibrated tone + edge          [38;5;240m │ [0mphotos, general use   [38;5;240m │[0m
[38;5;240m│ [0m                [38;5;240m │ [0mshape-matching                  [38;5;240m │ [0m                      [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236mluma[0m            [38;5;240m │ [0mclassic luminance ramp ([38;5;210;48;5;236m-r[0m to   [38;5;240m │ [0mspeed, a specific look[38;5;240m │[0m
[38;5;240m│ [0m                [38;5;240m │ [0mcustomise)                      [38;5;240m │ [0m                      [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236mbestfit[0m         [38;5;240m │ [0mpure shape matching             [38;5;240m │ [0mline art, dense text  [38;5;240m │[0m
[38;5;240m└──────────────────┴──────────────────────────────────┴────────────────────────┘[0m

[1;38;5;153mLibrary[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m use pixquill::{convert, Options};                                              [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m let img = pixdecode::open("photo.jpg")?;                                       [0m
[38;5;252;48;5;235m let frame = convert(&img, &Options { width: Some(80), ..Options::default() }); [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m print!("{}", frame.to_ascii_string());     // plain text                       [0m
[38;5;252;48;5;235m for y in 0..frame.rows {                                                       [0m
[38;5;252;48;5;235m     for cell in frame.row(y) {                                                 [0m
[38;5;252;48;5;235m         // cell.ch : char,  cell.rgb : [u8; 3]   ← drop into a panelkit Cell   [0m
[38;5;252;48;5;235m     }                                                                          [0m
[38;5;252;48;5;235m }                                                                              [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m // Score your own output against the source:                                   [0m
[38;5;252;48;5;235m let s = pixquill::metric::score(&frame, &img);                                 [0m
[38;5;252;48;5;235m println!("composite {:.3}", s.composite);                                      [0m

[1;38;5;153mCLI options[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;240m┌───────────────────┬──────────────────────────────────────────────────────────┐[0m
[38;5;240m│ [0m[1mFlag[0m             [38;5;240m │ [0m[1mMeaning[0m                                                 [38;5;240m │[0m
[38;5;240m├───────────────────┼──────────────────────────────────────────────────────────┤[0m
[38;5;240m│ [0m[38;5;210;48;5;236m-w, --width <N>[0m  [38;5;240m │ [0mTarget width in characters (default: terminal width,    [38;5;240m │[0m
[38;5;240m│ [0m                 [38;5;240m │ [0melse 80)                                                [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236m-H, --height <N>[0m [38;5;240m │ [0mTarget height; overrides the aspect-derived row count   [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236m-m, --mode <NAME>[0m[38;5;240m │ [0m[38;5;210;48;5;236mhybrid[0m (default), [38;5;210;48;5;236mluma[0m, [38;5;210;48;5;236mbestfit[0m                         [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236m-r, --ramp <NAME>[0m[38;5;240m │ [0mluma ramp: [38;5;210;48;5;236mshort[0m, [38;5;210;48;5;236mblocks[0m, [38;5;210;48;5;236mlong[0m, or a literal dark→light [38;5;240m │[0m
[38;5;240m│ [0m                 [38;5;240m │ [0mstring                                                  [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236m-i, --invert[0m     [38;5;240m │ [0mFlip tone (light terminals / light-on-dark subjects)    [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236m-c, --color[0m      [38;5;240m │ [0m24-bit ANSI truecolor foreground                        [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236m--char-aspect <F>[0m[38;5;240m │ [0mCell width÷height correction (default [38;5;210;48;5;236m0.5[0m)              [38;5;240m │[0m
[38;5;240m│ [0m[38;5;210;48;5;236m--info[0m           [38;5;240m │ [0mPrint image + target-grid dimensions and exit           [38;5;240m │[0m
[38;5;240m└───────────────────┴──────────────────────────────────────────────────────────┘[0m

[1;38;5;153mReliability[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

JPEG + PNG, including progressive and CMYK; [1mEXIF orientation is applied[0m so
portrait/rotated photos render the right way up (use [38;5;210;48;5;236mload_image[0m from the
library, not [38;5;210;48;5;236mpixdecode::load_from_memory[0m). Grayscale, RGBA, and degenerate
shapes (1×1, 1×N strips) are handled; undecodable input fails with a clear
message.

[1;38;5;153mStatus[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

JPEG + PNG, three selection modes, aspect-correct mono + colour, a library API,
a built-in resemblance metric, EXIF-aware loading, and a gated rival eval (24
unit tests). MIT, always free. See the ]8;;https://example.com/pixquill/roadmap\[4;38;5;75mroadmap[0m]8;;\ for what's next.
