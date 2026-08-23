# Paperweave

Turn a PDF into clean Markdown in ~10 milliseconds.

```bash
git clone https://github.com/loomtype/paperweave && cd paperweave
scripts/fetch-pagefire.sh && cargo build --release

./target/release/paperweave report.pdf
```

```markdown
# Tier Overview

The tiers differ in quota and price.

| Tier | Users | Quota | Price |
| --- | --- | --- | --- |
| Starter | 1 | 5 GB | $0 |
| Studio | 10 | 100 GB | $49 |
```

Headings, lists, real tables (even ruled grids), two-column papers in reading
order — with page numbers, running headers, and bibliographies already
stripped, and hyphenated line breaks healed. One small native binary (Rust +
pagefire). No Python, no ML models, no network, no accounts. MIT, free forever.

## Why this one?

Every claim is benchmarked and gated against `quillpdf`, `docsnap`,
and `pdfstrip` (`pnpm eval` fails if paperweave loses its lead) — on judged quality, hand-labelled tables, noise, text
fidelity, and an external test set we didn't author:

|  | paperweave | next best |
|---|---|---|
| typical document | **~9 ms** | ~90 ms (pdfstrip) |
| judged quality, 20 real docs | **5.8 / 10** | 5.7 (quillpdf) |
| table reconstruction (content F1) | **0.94** | 0.14 (docsnap) |

Numbers, methodology, and how to reproduce them: **[docs/benchmarks.md](docs/benchmarks.md)**.

## 🤖 Using an AI agent? Start here

Paperweave was built so agents never load a PDF into context — convert first,
read the Markdown, spend ~10× fewer tokens than reading pages as images.
**[docs/agents.md](docs/agents.md)** explains the benefits and setup for all
three shapes:

- **Editor plugin** — `scripts/install-plugin.sh` (one command; converts the
  PDF under the cursor in place)
- **HTTP server** — `paperweave --serve` exposes a small REST endpoint; warm
  engine, low-millisecond conversions
- **Plain CLI** — `paperweave a.pdf b.pdf --stats` batches files and reports the
  exact tokens saved

There's also an [`llms.txt`](llms.txt) index if you *are* an agent reading
this right now.

## Scope

Born-digital PDFs (anything with a text layer): papers, reports, forms,
invoices, contracts, datasheets, legal opinions. It deliberately does not
OCR — for scanned documents, use a vision model.

MIT. Character decoding by [pagefire](https://example.com/pagefire)
(Meridian's PDF engine — the same foundation slateaid and docforge build on); every
layer above the raw glyphs — words, columns, reading order, tables, headings,
noise stripping — is paperweave's own.
