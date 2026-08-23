// Terminal capability detection. Conservative allowlists: emitting a big-text
// escape a terminal doesn't render degrades badly (DECDHL → duplicated line,
// OSC 66 → swallowed text), so unknown terminals get "off", never a guess.

export type BigMode = "off" | "dec" | "kitty" | "blocks";

export function detectBigMode(env: Record<string, string | undefined> = process.env): BigMode {
  // kitty (and foot) render the text sizing protocol (OSC 66)
  if (env.KITTY_WINDOW_ID || env.TERM === "xterm-kitty" || env.TERM === "foot") return "kitty";
  // known DECDHL (double-height line) renderers
  const tp = env.TERM_PROGRAM ?? "";
  if (tp === "iTerm.app" || tp === "WezTerm") return "dec";
  if (env.WT_SESSION || env.XTERM_VERSION) return "dec";
  // everywhere else (Ghostty included — it renders neither protocol yet):
  // draw h1 with the built-in block pixel font, which needs no protocol
  return "blocks";
}

export type ImageMode = "off" | "kitty" | "iterm" | "ascii";

export function detectImageMode(env: Record<string, string | undefined> = process.env): ImageMode {
  if (env.KITTY_WINDOW_ID || env.TERM === "xterm-kitty") return "kitty";
  const tp = env.TERM_PROGRAM ?? "";
  // Ghostty implements the kitty graphics protocol
  if (tp === "ghostty" || env.TERM === "xterm-ghostty") return "kitty";
  if (tp === "iTerm.app" || tp === "WezTerm") return "iterm";
  // no pixel protocol → universal sextant cell art
  return "ascii";
}
