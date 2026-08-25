import { describe, expect, test } from "bun:test";
import { mermaidToLines } from "../src/mermaid.ts";
import { render } from "../src/render/ansi.ts";

const plain = (src: string, width = 80) => render(src, { width, color: false, hyperlinks: false });
const fence = (body: string) => "```mermaid\n" + body + "\n```\n";
const flat = (body: string, width = 80) => {
  const lines = mermaidToLines(body, width);
  return lines ? lines.map((l) => l.spans.map((s) => s.text).join("").replace(/\s+$/, "")).join("\n") : null;
};

describe("mermaid flowcharts", () => {
  test("linear TD chain, exact", () => {
    expect(flat("graph TD\nA --> B")).toBe(
      ["┌───┐", "│ A │", "└───┘", "  │", "  │", "  ▼", "┌───┐", "│ B │", "└───┘"].join("\n"),
    );
  });

  test("labels, shapes, branch and merge", () => {
    const out = flat("graph TD\n  A[Start] --> B{ok?}\n  B -->|yes| C[Ship]\n  B -->|no| D[Fix]\n  D --> C");
    expect(out).not.toBeNull();
    expect(out!).toContain("Start");
    expect(out!).toContain("yes");
    expect(out!).toContain("no");
    expect(out!).toContain("╭"); // {ok?} renders rounded
    expect(out!).toContain("▼");
  });

  test("fan-out places siblings on one rank", () => {
    const out = flat("graph TD\nA --> B\nA --> C\nA --> D")!;
    const sibling = out.split("\n").find((l) => l.includes("│ B │"));
    expect(sibling).toContain("│ C │");
    expect(sibling).toContain("│ D │");
  });

  test("LR chain with labels renders on one box row", () => {
    const out = flat("graph LR\nA[App] -- go --> B[Server] --> C[Store]")!;
    expect(out).toContain("▶");
    expect(out).toContain("go");
    const boxRow = out.split("\n").find((l) => l.includes("App"));
    expect(boxRow).toContain("Server");
    expect(boxRow).toContain("Store");
  });

  test("long edges route around via a side lane", () => {
    const out = flat("graph TD\nA --> B\nB --> C\nA --> C")!;
    expect(out).toContain("├────┐"); // departs into the lane…
    expect(out).toContain("├────┘"); // …and rejoins at the target rank
  });

  test("chained and & syntax", () => {
    const out = flat("graph TD\nA --> B --> C\nA & B --> D");
    expect(out).not.toBeNull();
  });

  test("grouped LR architecture routes long and feedback edges responsively", () => {
    const body = [
      "flowchart LR",
      "subgraph Sky [Synthetic Sky Sensors]",
      "A[Aurora Probe] --> B[Borealis Queue]",
      "end",
      "subgraph Lab [Synthetic Research Lab]",
      "C[Comet Classifier] --> D[Deep Space Archive]",
      "end",
      "B --> C",
      "A --> D",
      "D --> B",
    ].join("\n");
    const narrow = flat(body, 90)!;
    expect(narrow).not.toBeNull();
    expect(narrow).toContain("Aurora Probe");
    expect(narrow).toContain("◀"); // TD fallback routes cycle-closing feedback from the side
    const wide = flat(body, 300)!;
    expect(wide).toContain("▲"); // LR feedback returns through a lane below the ranks
  });

  test("LR self-loop uses an outside feedback lane", () => {
    const out = flat("flowchart LR\nA[Asteroid Buffer] --> A", 80)!;
    expect(out).not.toBeNull();
    expect(out).toContain("▲");
  });

  test("fan-in from uneven-height siblings stays connected", () => {
    const out = flat([
      "flowchart TD",
      "A --> B[Short]",
      "A --> C[This node wraps onto two lines]",
      "B --> D[Target]",
      "C --> D",
    ].join("\n"), 100)!;
    expect(out).toContain("\n               ├─────┘\n               ▼");
  });
});

describe("mermaid sequence diagrams", () => {
  test("messages, dashed replies, autonumber, self-message", () => {
    const out = flat(
      "sequenceDiagram\nautonumber\nparticipant A as Alice\nparticipant B as Bob\nA->>B: hello\nB-->>A: reply\nB->>B: think",
    )!;
    expect(out).toContain("Alice");
    expect(out).toContain("1. hello");
    expect(out).toContain("▶");
    expect(out).toContain("╌"); // dashed reply
    expect(out).toContain("◀");
    expect(out).toContain("3. think"); // self-message
  });

  test("many long participant and message labels wrap to terminal width", () => {
    const body = [
      "sequenceDiagram",
      "actor Hub as Observatory Controller",
      "actor Crew as Field Research Team",
      "participant Intake as Sensor Intake Gateway",
      "participant Filter as Signal Filter Engine",
      "participant Catalog as Specimen Catalog",
      "participant Archive as Cold Data Archive",
      "participant Relay as Orbital Relay Station",
      "participant Lab as Remote Analysis Laboratory",
      "participant Output as Research Results Portal",
      "Note over Intake,Output: SYNTHETIC SAMPLE RUN",
      "Output->>Relay: 1 · TRANSMIT · Batch QUARANTINED_FOR_REVIEW",
      "Relay->>Archive: 2 · STORE · Preserve generated fixture payload",
      "Archive-->>Hub: 3 · RESULT · Synthetic run complete",
    ].join("\n");
    const out = flat(body, 160)!;
    expect(out).not.toBeNull();
    expect(out).toContain("Observatory");
    expect(out).toContain("QUARANTIN"); // long tokens split instead of widening the canvas
    expect(out).toContain("╌");
    expect(Math.max(...out.split("\n").map((line) => line.length))).toBeLessThanOrEqual(160);
  });

  test("frames and long self-messages stay inside a compact canvas", () => {
    const body = [
      "sequenceDiagram",
      "participant A as Aurora Sensor Array",
      "participant B as Borealis Sampler",
      "participant C as Comet Classification Engine",
      "participant D as Deep Space Buffer",
      "participant E as Eclipse Research Archive",
      "participant F as Flight Results Console",
      "Note over A,F: GENERATED TELEMETRY EXERCISE",
      "loop periodic synthetic scan",
      "D->>D: Reclassify SPECTROMETER_CALIBRATION_REQUIRED sample batch",
      "D-->>A: Return generated observation summary",
      "end",
    ].join("\n");
    const out = flat(body, 96)!;
    expect(out).not.toBeNull();
    expect(out).toContain("SPECTROMETER");
    expect(out).toContain(" loop periodic synthetic scan ");
    expect(Math.max(...out.split("\n").map((line) => line.length))).toBeLessThanOrEqual(96);
  });

  test("participant boxes distinguish an external caller from a service group", () => {
    const body = [
      "sequenceDiagram",
      "participant Client as Aurora Client",
      "box Nebula Core",
      "participant Router as Orbit Router",
      "participant Catalog as Star Catalog",
      "participant Monitor as Signal Monitor",
      "participant Store as Comet Store",
      "end",
      "Client->>Router: Find waypoint",
      "Router->>Router: Validate request",
      "Router->>Catalog: Resolve waypoint",
      "Catalog->>Store: Find eligible star record",
      "Store-->>Catalog: Return catalog result",
      "alt Waypoint accepted",
      "Router->>Monitor: Record successful lookup",
      "else Waypoint blocked",
      "Router->>Monitor: Record waypoint issue",
      "end",
    ].join("\n");
    const out = flat(body, 180)!;
    expect(out).not.toBeNull();
    expect(out).toContain(" Nebula Core ");
    expect(out).toContain("Aurora Client");
    expect(out).toContain(" alt Waypoint accepted ");
    expect(out).toContain(" else Waypoint blocked ");
    expect(Math.max(...out.split("\n").map((line) => line.length))).toBeLessThanOrEqual(180);
  });
});

describe("mermaid sequence frames and notes", () => {
  test("loop frame wraps its messages with a labelled border", () => {
    const out = flat("sequenceDiagram\nA->>B: hi\nloop every day\nB->>B: tick\nend\nB-->>A: bye")!;
    expect(out).toContain(" loop every day ");
    const frameTop = out.split("\n").find((l) => l.includes("loop"));
    expect(frameTop).toContain("┌─");
    expect(out).toContain("└─"); // frame closes
  });

  test("alt/else renders a divider inside the frame", () => {
    const out = flat("sequenceDiagram\nalt happy\nA->>B: yes\nelse sad\nA->>B: no\nend")!;
    expect(out).toContain(" alt happy ");
    expect(out).toContain(" else sad ");
    expect(out).toContain("╌"); // the divider dashes
  });

  test("notes draw as boxes beside/over lifelines", () => {
    const right = flat("sequenceDiagram\nA->>B: hi\nNote right of B: Rational thoughts!")!;
    expect(right).toContain("Rational thoughts!");
    const over = flat("sequenceDiagram\nA->>B: hi\nNote over A,B: spans both")!;
    expect(over).toContain("spans both");
  });

  test("activations tolerated, unknown blocks still degrade", () => {
    expect(flat("sequenceDiagram\nA->>+B: hi\nactivate B\nB-->>-A: ok\ndeactivate B")).not.toBeNull();
    expect(flat("sequenceDiagram\nA->>B: hi\npar one\nend")).toBeNull();
    expect(flat("sequenceDiagram\nbox Group\nparticipant A\nA->>B: hi\nend")).toBeNull();
    expect(flat("sequenceDiagram\nA->>B: hi\nend")).toBeNull(); // unbalanced end
  });
});

describe("mermaid pie charts", () => {
  test("disc, flat colors, legend with values and percentages", () => {
    const out = flat('pie title Pets\n"Dogs" : 30\n"Cats" : 60\n"Rats" : 10')!;
    expect(out).toContain("Pets");
    expect(out).toContain("Dogs — 30 (30%)");
    expect(out).toContain("Cats — 60 (60%)");
    expect(out).toContain("█"); // solid slices — one flat color each
    expect(out).not.toContain("▓"); // never shade characters (tone shifts)
    expect(out).toContain("▌"); // subpixel wedge boundary reaches the center
  });

  test("zero total or bad entries degrade", () => {
    expect(flat('pie\n"a" : 0')).toBeNull();
    expect(flat("pie\nnot an entry")).toBeNull();
  });
});

describe("mermaid git graphs", () => {
  test("rails: lanes, fork drop, merge climb, ids under commits", () => {
    const out = flat("gitGraph\ncommit\ncommit id: \"Alpha\"\nbranch develop\ncheckout develop\ncommit\ncheckout main\nmerge develop")!;
    const rows = out.split("\n");
    expect(rows[0]).toContain("Alpha"); // first lane's ids sit ABOVE its rail
    expect(rows[0]).toMatch(/[0-9a-f]{4}/); // auto-generated hash ids
    expect(rows[1]).toContain("main");
    expect(rows[1]).toContain("\u25cf"); // commits railed
    expect(rows[1]).toContain("\u25c9"); // the merge node
    expect(rows[2]).toContain("\u2502"); // the gap rows hold only connectors
    expect(rows[4]).toContain("develop");
    expect(rows[4]).toContain("\u2514"); // fork drop corner on the develop row
    expect(rows[4]).toContain("\u2518"); // merge climb corner on the same row
    expect(rows[5]).toMatch(/[0-9a-f]{4}/); // later lanes' ids sit below
  });

  test("branch before commit, unknown checkout, self-merge degrade", () => {
    expect(flat("gitGraph\nbranch dev")).toBeNull();
    expect(flat("gitGraph\ncommit\ncheckout nope")).toBeNull();
    expect(flat("gitGraph\ncommit\nmerge main")).toBeNull();
  });
});

describe("degrade paths", () => {
  test("unsupported diagram types return null", () => {
    expect(flat("gantt\n  a : 1, 2")).toBeNull();
    expect(flat("stateDiagram-v2\n[*] --> Still")).toBeNull();
    expect(flat("graph TD\nsubgraph synthetic\nA --> B")).toBeNull(); // unclosed group
  });

  test("cycles route a feedback edge", () => {
    const out = flat("graph TD\nA --> B\nB --> A")!;
    expect(out).not.toBeNull();
    expect(out).toContain("◀");
  });

  test("wide LR rotates before an extremely narrow canvas degrades", () => {
    const body = "graph LR\nA[very long synthetic label here] --> B[another generated long label]";
    expect(flat(body, 30)).not.toBeNull();
    expect(flat(body, 15)).toBeNull();
  });

  test("degrade renders note + verbatim source, never an error", () => {
    const out = plain(fence("gantt\n  a : 1, 2"));
    expect(out).toContain("outside the renderable subset");
    expect(out).toContain("a : 1, 2");
  });

  test("no-leak and width hold for rendered diagrams", () => {
    const out = plain(fence("graph TD\nA[has **stars** ok] --> B"), 40);
    for (const line of out.split("\n")) expect(line.length).toBeLessThanOrEqual(40);
  });
});
