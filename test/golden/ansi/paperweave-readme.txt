[1;38;5;117mPaperweave[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

Turn a PDF into clean Markdown in ~10 milliseconds.

[38;5;252;48;5;235m git clone https://github.com/loomtype/paperweave && cd paperweave              [0m
[38;5;252;48;5;235m scripts/fetch-pagefire.sh && cargo build --release                             [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m ./target/release/paperweave report.pdf                                         [0m

[38;5;252;48;5;235m # Tier Overview                                                                [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m The tiers differ in quota and price.                                           [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m | Tier | Users | Quota | Price |                                               [0m
[38;5;252;48;5;235m | --- | --- | --- | --- |                                                      [0m
[38;5;252;48;5;235m | Starter | 1 | 5 GB | $0 |                                                    [0m
[38;5;252;48;5;235m | Studio | 10 | 100 GB | $49 |                                                 [0m

Headings, lists, real tables (even ruled grids), two-column papers in reading
order — with page numbers, running headers, and bibliographies already stripped,
and hyphenated line breaks healed. One small native binary (Rust + pagefire). No
Python, no ML models, no network, no accounts. MIT, free forever.

[1;38;5;153mWhy this one?[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Every claim is benchmarked and gated against [38;5;210;48;5;236mquillpdf[0m, [38;5;210;48;5;236mdocsnap[0m, and [38;5;210;48;5;236mpdfstrip[0m
([38;5;210;48;5;236mpnpm eval[0m fails if paperweave loses its lead) — on judged quality,
hand-labelled tables, noise, text fidelity, and an external test set we didn't
author:

[38;5;240m┌───────────────────────────────────┬────────────┬───────────────────┐[0m
[38;5;240m│ [0m                                 [38;5;240m │ [0m[1mpaperweave[0m[38;5;240m │ [0m[1mnext best[0m        [38;5;240m │[0m
[38;5;240m├───────────────────────────────────┼────────────┼───────────────────┤[0m
[38;5;240m│ [0mtypical document                 [38;5;240m │ [0m[1m~9 ms[0m     [38;5;240m │ [0m~90 ms (pdfstrip)[38;5;240m │[0m
[38;5;240m│ [0mjudged quality, 20 real docs     [38;5;240m │ [0m[1m5.8 / 10[0m  [38;5;240m │ [0m5.7 (quillpdf)   [38;5;240m │[0m
[38;5;240m│ [0mtable reconstruction (content F1)[38;5;240m │ [0m[1m0.94[0m      [38;5;240m │ [0m0.14 (docsnap)   [38;5;240m │[0m
[38;5;240m└───────────────────────────────────┴────────────┴───────────────────┘[0m

Numbers, methodology, and how to reproduce them: ]8;;docs/benchmarks.md\[1;4;38;5;75mdocs/benchmarks.md[0m]8;;\.

[1;38;5;153m🤖 Using an AI agent? Start here[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Paperweave was built so agents never load a PDF into context — convert first,
read the Markdown, spend ~10× fewer tokens than reading pages as images.
]8;;docs/agents.md\[1;4;38;5;75mdocs/agents.md[0m]8;;\ explains the benefits and setup for all three shapes:

[38;5;75m• [0m[1mEditor plugin[0m — [38;5;210;48;5;236mscripts/install-plugin.sh[0m (one command; converts the PDF under
  the cursor in place)
[38;5;75m• [0m[1mHTTP server[0m — [38;5;210;48;5;236mpaperweave --serve[0m exposes a small REST endpoint; warm engine,
  low-millisecond conversions
[38;5;75m• [0m[1mPlain CLI[0m — [38;5;210;48;5;236mpaperweave a.pdf b.pdf --stats[0m batches files and reports the exact
  tokens saved

There's also an ]8;;llms.txt\[4;38;5;210;48;5;236mllms.txt[0m]8;;\ index if you [3mare[0m an agent reading this right now.

[1;38;5;153mScope[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Born-digital PDFs (anything with a text layer): papers, reports, forms,
invoices, contracts, datasheets, legal opinions. It deliberately does not OCR —
for scanned documents, use a vision model.

MIT. Character decoding by ]8;;https://example.com/pagefire\[4;38;5;75mpagefire[0m]8;;\ (Meridian's PDF engine — the same foundation
slateaid and docforge build on); every layer above the raw glyphs — words,
columns, reading order, tables, headings, noise stripping — is paperweave's own.
