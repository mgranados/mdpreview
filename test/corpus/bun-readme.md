# Bun

A shortened adaptation of the [Bun](https://bun.com) README (MIT licensed),
kept as a real-world corpus sample — mdpreview itself runs on Bun.

### [Read the docs →](https://bun.com/docs)

## What is Bun?

Bun is an all-in-one toolkit for JavaScript and TypeScript apps. It ships as a
single executable called `bun`.

At its core is the *Bun runtime*, a fast JavaScript runtime designed as **a
drop-in replacement for Node.js**. It's written in Zig and powered by
JavaScriptCore under the hood, dramatically reducing startup times and memory
usage.

```bash
bun run index.tsx             # TS and JSX supported out-of-the-box
```

The `bun` command-line tool also implements a test runner, script runner, and
Node.js-compatible package manager:

```bash
bun test                      # run tests
bun run start                 # run the `start` script in package.json
bun install <pkg>             # install a package
bunx cowsay 'Hello, world!'   # execute a package
```

## Install

Bun supports Linux (x64 & arm64), macOS (x64 & Apple Silicon), and Windows.

> **Linux users** — kernel version 5.6 or higher is strongly recommended, but
> the minimum is 5.1.

```sh
# with the install script (recommended)
curl -fsSL https://bun.com/install | bash

# with npm
npm install -g bun

# with Homebrew
brew tap oven-sh/bun
brew install bun
```

To upgrade to the latest version, run `bun upgrade`.

## Quick links

- **Runtime** — a fast Node.js-compatible JavaScript runtime.
  - [`bun run`](https://bun.com/docs/cli/run) — run a file or script
  - [TypeScript & JSX](https://bun.com/docs/runtime/jsx) — no config needed
  - [Web APIs](https://bun.com/docs/runtime/web-apis) — `fetch`, `WebSocket`, `ReadableStream`
- **Package manager** — a Node-compatible installer, up to 25× faster.
  - [`bun install`](https://bun.com/docs/cli/install)
  - [Workspaces](https://bun.com/docs/install/workspaces)
- **Bundler** — bundle for the browser, Bun, or Node.
  - [`Bun.build`](https://bun.com/docs/bundler)
- **Test runner** — a Jest-compatible runner with built-in mocks and snapshots.
  - [`bun test`](https://bun.com/docs/cli/test)

## Contributing

Refer to the [Development](https://bun.com/docs/project/development) guide to get
started. Bun is released under the MIT license.
