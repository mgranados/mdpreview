# studysprout

Typewell's teaching method, pointed at any topic you can practice from a keyboard.

The loop, borrowed from typewell.app: **generate → perform → measure per-atom → regenerate.**
A topic decomposes into small concepts, each with its own confidence score built from
your recent correctness + speed. Every session drills your current weakest concept,
mixed with ones you already know. New concepts unlock only when everything current is
green. Progress is a red→gray→green map. The **daily goal** (15/30/45/60/90 min,
set in /settings) is typewell-style: a barely-there meter that fills with your actual
answering time (AFK-capped per attempt), toasts when you cross it, and never stops you.

Two live topics:

- **python** — predict-the-output and write-the-code items. Grading is ground truth:
  your code (and every pool snippet) runs in a real interpreter.
- **vim** — a real vim process in your browser (xterm.js ↔ WebSocket ↔ node-pty),
  opened on a generated buffer with a task. Graded golf-style: final buffer diff
  against the target, plus keystrokes-used vs par.

## Run

```sh
pnpm install
pnpm start          # http://127.0.0.1:8787/practice
```

- `/practice?topic=python` · `/practice?topic=vim` — today's session
- `/map` — the per-concept confidence grid

## Develop

```sh
pnpm test           # vitest: engine, session bounds, live python, real-vim PTY harness
pnpm typecheck
pnpm validate-pool  # executes every python item + replays every vim solution through vim
```

`pnpm validate-pool --write` refreshes vim `par` values from the reference solutions.

## Layout

- `topics/*.md` — concept lists; order is the unlock order
- `pool/*.json` — exercises; every item is validated against ground truth before use
- `src/core/` — deterministic engine: grading, confidence, scheduler, unlocking, session
- `src/exec/` — the live harnesses: python subprocess executor, vim PTY session
- `vim/studysprout.vimrc` — controlled vim environment (no persistence, no terminal probes)
- `data/studysprout.db` — your attempts (SQLite, local only)

## Design notes

- The trust core (confidence math, scheduler, grading, session bounds) is deterministic
  and never calls a model.
- Execution sits behind an `Executor` interface and SQL is portable to a hosted SQLite — the
  eventual serverless edge path (edge functions + hosted SQLite + durable socket objects + a
  sandbox runtime) is an adapter swap.
- Next: the coach (`pnpm coach`) — a batch job over the local `llm` CLI that
  decomposes topic sources, generates pool items (validated by execution/replay before
  admission), and writes a daily focus note. Then streaks.
