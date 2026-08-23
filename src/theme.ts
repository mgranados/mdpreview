// One place for every color and style decision. fg/bg are raw SGR fragments.

export interface Style {
  bold?: boolean;
  dim?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  fg?: string;
  bg?: string;
  href?: string; // OSC 8 hyperlink target
  // inline code / code-block content: reproduces source verbatim, excluded from no-leak scans
  verbatim?: boolean;
}

export const theme = {
  h1: { bold: true, fg: "38;5;117" } as Style,
  h2: { bold: true, fg: "38;5;153" } as Style,
  h3: { bold: true } as Style,
  h4: { bold: true, dim: true } as Style,
  h1Rule: { fg: "38;5;60" } as Style,
  rule: { fg: "38;5;240" } as Style,
  link: { fg: "38;5;75", underline: true } as Style,
  inlineCode: { fg: "38;5;210", bg: "48;5;236", verbatim: true } as Style,
  codeBlock: { fg: "38;5;252", bg: "48;5;235", verbatim: true } as Style,
  codeLang: { fg: "38;5;244", dim: true } as Style,
  quoteBar: { fg: "38;5;242" } as Style,
  bullet: { fg: "38;5;75" } as Style,
  number: { fg: "38;5;75" } as Style,
  task: { fg: "38;5;77" } as Style,
  strike: { strike: true, dim: true } as Style,
  imagePlaceholder: { dim: true, italic: true } as Style,
  tableBorder: { fg: "38;5;240" } as Style,
  tableHeader: { bold: true } as Style,
  diagram: { fg: "38;5;110" } as Style,
  diagramLabel: { fg: "38;5;246", italic: true } as Style,
  // categorical palette for diagram series — pie slices and git-graph lanes
  palette: ["38;5;117", "38;5;210", "38;5;150", "38;5;179", "38;5;141", "38;5;208", "38;5;74", "38;5;168"],
};

// a foreground SGR fragment's background counterpart ("38;…" → "48;…")
export const bgOf = (fg: string): string => fg.replace("38;", "48;");

export function headingStyle(level: number): Style {
  if (level === 1) return theme.h1;
  if (level === 2) return theme.h2;
  if (level === 3) return theme.h3;
  return theme.h4;
}
