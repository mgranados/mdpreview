---
title: Marklens — a terminal markdown viewer
version: 1.0
license: MIT
tags: [markdown, cli, tui, terminal, images, diagrams]
homepage: https://example.com/marklens
---

# Marklens

**Marklens** renders a markdown file *as a document* in your terminal — the way a browser
would, mapped to what a terminal can actually do — rather than printing colorized source.
Headings become weighted, spaced titles; tables become box-drawn grids; images become pixels;
diagrams get drawn. It prints to stdout by default, with a pager and a live-reload mode on top.

> Marklens is for *reading*, not editing. Point it at a `README.md`, a changelog, or any
> document you would open in a browser, and read it where you already are — over SSH or in tmux.

## What it does

- Renders headings, lists, blockquotes, code blocks, and rules with real terminal styling —
  no stray `#` or `**` in the output.
- Draws GFM tables as aligned, content-measured grids.
- Displays inline images via terminal graphics protocols, with an ASCII-cell fallback when
  the terminal cannot show pixels.
- Draws simple diagrams from fenced blocks instead of showing their source.
- Follows [OSC 8 hyperlinks](https://example.com/docs/hyperlinks) so link text is clickable
  and the URL stays hidden, as in a browser.

## Install

Marklens ships as a single self-contained binary with no runtime dependencies.

```bash
brew install marklens                                  # Homebrew
curl -fsSL https://example.com/marklens/install.sh | sh  # or a release binary
marklens --version                                     # verify
```

## Usage

The common case is a single argument:

```bash
marklens README.md
```

You can also pipe markdown in, open the pager, or watch a file:

- `cat notes.md | marklens` — read from standard input.
- `marklens --tui CHANGELOG.md` — scrollable pager with search and `q` to quit.
- `marklens --watch draft.md` — re-render on every save while you edit elsewhere.
- Most editors can shell out too: in Vim, `:!marklens %` renders the buffer.

## Rendering

| Element      | Source form        | Rendered as                              |
| :----------- | :----------------- | ---------------------------------------: |
| Heading      | `# Title`          | bold, spaced, underlined — no `#`        |
| Emphasis     | `**bold** *em*`    | real ANSI bold and italic                |
| Link         | `[text](url)`      | clickable hyperlink, text only           |
| Table        | pipe-delimited     | box-drawn grid, columns aligned          |
| Blockquote   | `> quote`          | gutter bar with dimmed text              |
| Image        | `![alt](file)`     | inline pixels, or ASCII cells            |
| Code block   | fenced ``` ```     | tinted block, content verbatim           |

### Images

When the terminal advertises a graphics protocol, Marklens sends the image inline; otherwise
it falls back to shaded cells. Force a mode with `--images=pixels`, `--images=ascii`, or `off`.

### Diagrams

Fenced diagram blocks are laid out and drawn with box-drawing characters rather than
printed as code. Anything Marklens cannot parse degrades to a styled code block, never an error.

## Configuration

Marklens reads an optional config file and also accepts flags. Precedence is:

1. Command-line flags (highest).
2. Environment variables such as `NO_COLOR` and `COLUMNS`.
3. The config file at `~/.config/marklens/config.toml`.
4. Built-in defaults (lowest).

Useful flags include `--width <n>`, `--no-color`, and `--theme <name>` — see the
[configuration reference](https://example.com/marklens/config).

## Design notes

Marklens is a small pipeline: **parse → layout → render**.

- **Parse.** A hand-written parser turns the source into an abstract syntax tree covering
  a pragmatic CommonMark subset plus GFM tables, task lists, and strikethrough.
- **Layout.** The tree plus a target width produce styled line spans: wrapping, hanging
  indents, column measurement, and the blank-line spacing that stands in for margins.
- **Render.** A backend turns spans into escape sequences — ANSI color, image protocols
  chosen by terminal capability, and box-drawn diagrams. Keeping this stage separate lets
  one document target different terminals without re-parsing.

### Not yet supported

The following are on the roadmap but not in this release:

- Syntax highlighting inside code fences
- Sixel image output
- Reference-style and footnote links
- Additional diagram types
- Native Windows console support

## Contributing

Issues and pull requests are welcome — read the
[contributor guide](https://example.com/marklens/contributing) and run the test suite
before opening a change. Marklens is released under the **MIT license**.
