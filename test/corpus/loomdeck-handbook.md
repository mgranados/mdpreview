# Loomdeck Module Reference

## Overview

Loomdeck is a **collaborative knowledge-base** product built as a single monorepo. This handbook lists every published package under the `@loomdeck/` namespace, with a short description and a small set of tags for each.

Modules are grouped by the layer they belong to. For deeper detail on any package, open its `README.md` or the generated [API reference](https://example.com/loomdeck/api).

A few things worth knowing up front:

- Every package is versioned together and published from the `packages/` directory.
- Names follow the `@loomdeck/<name>` scheme, and the folder matches the unscoped name.
- Tags are informal *keywords* used by the internal package browser, separated by middots.
- When in doubt about where new code belongs, prefer the **lowest layer** that still makes sense.

See the [contributor guide](https://example.com/loomdeck/contributing) for setup and the [style notes](https://example.com/loomdeck/style) before opening a change.

---

## Foundation Libraries

The lowest layer: small, dependency-light packages that almost everything else imports.

### [@loomdeck/core](https://example.com/loomdeck/core)
Shared **types**, result helpers, and tiny utilities used across the whole codebase. Deliberately kept *free of side effects* so it can be imported anywhere; exposes `Result`, `Option`, and a handful of `assert` helpers.
`library` · `types` · `utils` · `zero-config`

### [@loomdeck/errors](https://example.com/loomdeck/errors)
A common set of **error classes** with stable codes, so services can map failures to responses consistently. Includes `NotFoundError`, `ValidationError`, and a `toResponse()` serializer that the API layer relies on.
`library` · `errors` · `http`

### [@loomdeck/config](https://example.com/loomdeck/config)
A small **configuration loader** that reads layered settings from files and environment variables, validates them against a schema, and returns a typed, *immutable* object. Fails fast with a readable message when a required key is missing.
`library` · `config` · `validation` · `env`

### [@loomdeck/auth](https://example.com/loomdeck/auth)
The **authentication and session** library: password hashing, token issue and verify, and middleware that attaches the current user to a request. Storage is pluggable through a simple `SessionStore` interface.
`library` · `auth` · `sessions` · `security`

### [@loomdeck/logger](https://example.com/loomdeck/logger)
Structured, **leveled logging** with request correlation ids and redaction of known-sensitive fields. Emits plain lines in development and *newline-delimited JSON* in production; call `logger.child()` to add scoped context.
`library` · `logging` · `observability`

---

## Interface Kit

Everything the web client renders: components, tokens, and the editing surface.

### [@loomdeck/ui](https://example.com/loomdeck/ui)
The shared **component library** — buttons, menus, dialogs, tabs, and layout primitives. Components are *unstyled by default* and pick up appearance from the theme package, so product teams compose rather than restyle.
`ui-kit` · `components` · `accessible` · `frontend`

### [@loomdeck/icons](https://example.com/loomdeck/icons)
A tree-shakeable **icon set** exported as individual components. Icons inherit `currentColor` and size from their container, and a `sprite` build is provided for pages that prefer a single request.
`ui-kit` · `icons` · `assets`

### [@loomdeck/theme](https://example.com/loomdeck/theme)
Design **tokens** — colors, spacing, radii, and type scales — exposed as CSS variables and a typed object. Ships **light** and **dark** palettes out of the box and a helper for defining *custom* brand themes.
`ui-kit` · `theming` · `tokens` · `css`

### [@loomdeck/editor](https://example.com/loomdeck/editor)
The **rich-text editor** behind every Loomdeck page: headings, lists, links, and inline formatting, with a clean document model. Content is stored as a portable tree and rendered read-only by the same package via `renderDocument()`.
`ui-kit` · `editor` · `richtext` · `frontend`

### [@loomdeck/forms](https://example.com/loomdeck/forms)
**Form** state, field binding, and validation built on the core schema helpers. Handles dirty tracking, async validators, and *field-level* error display so screens stay declarative.
`ui-kit` · `forms` · `validation`

---

## Data and Search

Persistence, indexing, and the pieces that keep clients in sync.

### [@loomdeck/db](https://example.com/loomdeck/db)
The **database access layer**: a thin, typed query builder over the connection pool with helpers for transactions and pagination. Intentionally *not* a full ORM — it favors explicit queries and readable SQL.
`data` · `database` · `sql` · `library`

### [@loomdeck/search](https://example.com/loomdeck/search)
The **full-text search index** for pages and comments. Tokenizes content, maintains an inverted index, and supports prefix and phrase queries; results carry highlighted snippets via `highlight()`.
`data` · `search` · `index` · `fulltext`

### [@loomdeck/cache](https://example.com/loomdeck/cache)
A small **caching layer** with a unified interface over in-memory and shared backends. Supports **TTL** expiry, tag-based invalidation, and a `getOrCompute()` helper that collapses duplicate concurrent loads.
`data` · `cache` · `performance`

### [@loomdeck/sync](https://example.com/loomdeck/sync)
The **offline sync engine** that reconciles local edits with the server. Queues changes while disconnected, replays them in order, and resolves conflicts with a *last-writer-wins* default that callers can override.
`data` · `sync` · `offline` · `realtime`

### [@loomdeck/blob](https://example.com/loomdeck/blob)
**File and attachment** storage: uploads, content-addressed keys, and signed URLs for download. The backend is pluggable, so local disk in development and object storage in production share one `BlobStore` interface.
`data` · `storage` · `files`

### [@loomdeck/migrations](https://example.com/loomdeck/migrations)
Ordered, reversible **schema migrations** with an `up` and `down` per step. Tracks applied versions in a metadata table and refuses to run out of order; the same runner powers the CLI's `migrate` command.
`data` · `database` · `migrations` · `tooling`

---

## Tooling and CLI

Developer-facing packages: the command line, checks, and build helpers.

### [@loomdeck/cli](https://example.com/loomdeck/cli)
The **command-line interface** for day-to-day work — scaffold a package, run migrations, and start the local stack. Subcommands are discovered from a registry, so adding one is *a single file*, and `loom --help` lists them all.
`tooling` · `cli` · `devtools`

### [@loomdeck/lint](https://example.com/loomdeck/lint)
The shared **linting rules** and formatting config applied across every package. Bundles the rule set, an ignore list, and a `loom lint --fix` entry point so the whole repo stays *consistent*.
`tooling` · `lint` · `quality`

### [@loomdeck/testkit](https://example.com/loomdeck/testkit)
**Testing utilities** — fixtures, a request helper, and matchers for the common shapes. Spins up an isolated database per suite and tears it down after, keeping tests **independent** and repeatable.
`tooling` · `testing` · `fixtures`

### [@loomdeck/build](https://example.com/loomdeck/build)
**Build orchestration** across the monorepo: it resolves the dependency graph, builds packages in order, and caches unchanged outputs. Wraps the underlying bundler behind a single `loom build` command.
`tooling` · `build` · `bundler`

### [@loomdeck/docs](https://example.com/loomdeck/docs)
The **documentation generator** that turns source comments and package `README` files into the browsable [docs site](https://example.com/loomdeck/docs). Produces static HTML and a search manifest the site loads on demand.
`tooling` · `docs` · `generator`

### [@loomdeck/mock](https://example.com/loomdeck/mock)
A **mock data generator** for local development and tests: deterministic *seeded* fixtures for users, pages, and comments. Handy for populating an empty database with `loom seed` before a demo.
`tooling` · `mock` · `fixtures` · `devtools`

---

## Conventions

A short list of habits that keep the monorepo predictable:

- Keep each package **focused** — one clear responsibility, a small public surface.
- Depend *downward* only: interface packages may use foundation ones, never the reverse.
- Export types alongside values so consumers get a single, coherent import.
- Write the package `README` first; the [docs site](https://example.com/loomdeck/docs) is generated from it.
- Prefer explicit code over clever abstractions, and leave a note when a shortcut is intentional.

For anything not covered here, the [contributor guide](https://example.com/loomdeck/contributing) is the source of truth.
