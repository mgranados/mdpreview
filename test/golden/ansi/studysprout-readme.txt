[1;38;5;117mstudysprout[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

Typewell's teaching method, pointed at any topic you can practice from a
keyboard.

The loop, borrowed from typewell.app: [1mgenerate → perform → measure per-atom →[0m
[1mregenerate.[0m A topic decomposes into small concepts, each with its own confidence
score built from your recent correctness + speed. Every session drills your
current weakest concept, mixed with ones you already know. New concepts unlock
only when everything current is green. Progress is a red→gray→green map. The
[1mdaily goal[0m (15/30/45/60/90 min, set in /settings) is typewell-style: a
barely-there meter that fills with your actual answering time (AFK-capped per
attempt), toasts when you cross it, and never stops you.

Two live topics:

[38;5;75m• [0m[1mpython[0m — predict-the-output and write-the-code items. Grading is ground truth:
  your code (and every pool snippet) runs in a real interpreter.
[38;5;75m• [0m[1mvim[0m — a real vim process in your browser (xterm.js ↔ WebSocket ↔ node-pty),
  opened on a generated buffer with a task. Graded golf-style: final buffer diff
  against the target, plus keystrokes-used vs par.

[1;38;5;153mRun[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m pnpm install                                                                   [0m
[38;5;252;48;5;235m pnpm start          # http://127.0.0.1:8787/practice                           [0m

[38;5;75m• [0m[38;5;210;48;5;236m/practice?topic=python[0m · [38;5;210;48;5;236m/practice?topic=vim[0m — today's session
[38;5;75m• [0m[38;5;210;48;5;236m/map[0m — the per-concept confidence grid

[1;38;5;153mDevelop[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m pnpm test           # vitest: engine, session bounds, live python, real-vim P… [0m
[38;5;252;48;5;235m pnpm typecheck                                                                 [0m
[38;5;252;48;5;235m pnpm validate-pool  # executes every python item + replays every vim solution… [0m

[38;5;210;48;5;236mpnpm validate-pool --write[0m refreshes vim [38;5;210;48;5;236mpar[0m values from the reference
solutions.

[1;38;5;153mLayout[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;75m• [0m[38;5;210;48;5;236mtopics/*.md[0m — concept lists; order is the unlock order
[38;5;75m• [0m[38;5;210;48;5;236mpool/*.json[0m — exercises; every item is validated against ground truth before
  use
[38;5;75m• [0m[38;5;210;48;5;236msrc/core/[0m — deterministic engine: grading, confidence, scheduler, unlocking,
  session
[38;5;75m• [0m[38;5;210;48;5;236msrc/exec/[0m — the live harnesses: python subprocess executor, vim PTY session
[38;5;75m• [0m[38;5;210;48;5;236mvim/studysprout.vimrc[0m — controlled vim environment (no persistence, no
  terminal probes)
[38;5;75m• [0m[38;5;210;48;5;236mdata/studysprout.db[0m — your attempts (SQLite, local only)

[1;38;5;153mDesign notes[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;75m• [0mThe trust core (confidence math, scheduler, grading, session bounds) is
  deterministic and never calls a model.
[38;5;75m• [0mExecution sits behind an [38;5;210;48;5;236mExecutor[0m interface and SQL is portable to a hosted
  SQLite — the eventual serverless edge path (edge functions + hosted SQLite +
  durable socket objects + a sandbox runtime) is an adapter swap.
[38;5;75m• [0mNext: the coach ([38;5;210;48;5;236mpnpm coach[0m) — a batch job over the local [38;5;210;48;5;236mllm[0m CLI that
  decomposes topic sources, generates pool items (validated by execution/replay
  before admission), and writes a daily focus note. Then streaks.
