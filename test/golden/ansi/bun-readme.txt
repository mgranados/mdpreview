[1;38;5;117mBun[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

A shortened adaptation of the ]8;;https://bun.com\[4;38;5;75mBun[0m]8;;\ README (MIT licensed), kept as a real-world
corpus sample — mdpreview itself runs on Bun.

]8;;https://bun.com/docs\[1;4;38;5;75mRead the docs →[0m]8;;\

[1;38;5;153mWhat is Bun?[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Bun is an all-in-one toolkit for JavaScript and TypeScript apps. It ships as a
single executable called [38;5;210;48;5;236mbun[0m.

At its core is the [3mBun runtime[0m, a fast JavaScript runtime designed as [1ma drop-in[0m
[1mreplacement for Node.js[0m. It's written in Zig and powered by JavaScriptCore under
the hood, dramatically reducing startup times and memory usage.

[38;5;252;48;5;235m bun run index.tsx             # TS and JSX supported out-of-the-box            [0m

The [38;5;210;48;5;236mbun[0m command-line tool also implements a test runner, script runner, and
Node.js-compatible package manager:

[38;5;252;48;5;235m bun test                      # run tests                                      [0m
[38;5;252;48;5;235m bun run start                 # run the `start` script in package.json         [0m
[38;5;252;48;5;235m bun install <pkg>             # install a package                              [0m
[38;5;252;48;5;235m bunx cowsay 'Hello, world!'   # execute a package                              [0m

[1;38;5;153mInstall[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Bun supports Linux (x64 & arm64), macOS (x64 & Apple Silicon), and Windows.

[38;5;242m│ [0m[1mLinux users[0m — kernel version 5.6 or higher is strongly recommended, but the
[38;5;242m│ [0mminimum is 5.1.

[38;5;252;48;5;235m # with the install script (recommended)                                        [0m
[38;5;252;48;5;235m curl -fsSL https://bun.com/install | bash                                      [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m # with npm                                                                     [0m
[38;5;252;48;5;235m npm install -g bun                                                             [0m
[38;5;252;48;5;235m                                                                                [0m
[38;5;252;48;5;235m # with Homebrew                                                                [0m
[38;5;252;48;5;235m brew tap oven-sh/bun                                                           [0m
[38;5;252;48;5;235m brew install bun                                                               [0m

To upgrade to the latest version, run [38;5;210;48;5;236mbun upgrade[0m.

[1;38;5;153mQuick links[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;75m• [0m[1mRuntime[0m — a fast Node.js-compatible JavaScript runtime.
  [38;5;75m◦ [0m]8;;https://bun.com/docs/cli/run\[4;38;5;210;48;5;236mbun run[0m]8;;\ — run a file or script
  [38;5;75m◦ [0m]8;;https://bun.com/docs/runtime/jsx\[4;38;5;75mTypeScript & JSX[0m]8;;\ — no config needed
  [38;5;75m◦ [0m]8;;https://bun.com/docs/runtime/web-apis\[4;38;5;75mWeb APIs[0m]8;;\ — [38;5;210;48;5;236mfetch[0m, [38;5;210;48;5;236mWebSocket[0m, [38;5;210;48;5;236mReadableStream[0m
[38;5;75m• [0m[1mPackage manager[0m — a Node-compatible installer, up to 25× faster.
  [38;5;75m◦ [0m]8;;https://bun.com/docs/cli/install\[4;38;5;210;48;5;236mbun install[0m]8;;\
  [38;5;75m◦ [0m]8;;https://bun.com/docs/install/workspaces\[4;38;5;75mWorkspaces[0m]8;;\
[38;5;75m• [0m[1mBundler[0m — bundle for the browser, Bun, or Node.
  [38;5;75m◦ [0m]8;;https://bun.com/docs/bundler\[4;38;5;210;48;5;236mBun.build[0m]8;;\
[38;5;75m• [0m[1mTest runner[0m — a Jest-compatible runner with built-in mocks and snapshots.
  [38;5;75m◦ [0m]8;;https://bun.com/docs/cli/test\[4;38;5;210;48;5;236mbun test[0m]8;;\

[1;38;5;153mContributing[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Refer to the ]8;;https://bun.com/docs/project/development\[4;38;5;75mDevelopment[0m]8;;\ guide to get started. Bun is released under the MIT
license.
