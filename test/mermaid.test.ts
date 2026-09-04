import { describe, expect, test } from "vitest";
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

  test("bidirectional edges draw arrowheads at both ends", () => {
    for (const edge of ["<-->", "<-.->", "<==>"]) {
      const out = flat(`flowchart LR\nA[Alpha Probe] ${edge} B[Beta Archive]`)!;
      expect(out).not.toBeNull();
      expect(out).toContain("◀");
      expect(out).toContain("▶");
    }
    const vertical = flat("flowchart TD\nA[Alpha Probe] <--> B[Beta Archive]")!;
    expect(vertical).toContain("▲");
    expect(vertical).toContain("▼");
  });

  test("dense flowcharts wrap long annotations and simplify inline HTML", () => {
    const body = [
      "flowchart LR",
      'Console["<b>Research Console</b><br/>Synthetic caller"]',
      'Gateway["<strong>Signal Gateway</strong><br/>Validate generated observations"]',
      'Archive[("<i>Sample Archive</i><br/>Synthetic records")]',
      "Gateway <--> Archive",
      'Console -->|"OBSERVATION REQUEST with generated sensor context, correlation metadata, and a deliberately long synthetic annotation"| Gateway',
      'Gateway -->|"SYNTHETIC RESULT with generated handles, a safe summary, and another deliberately long annotation"| Console',
    ].join("\n");
    const out = flat(body, 80)!;
    expect(out).not.toBeNull();
    expect(out).toContain("Research Console");
    expect(out).toContain("Sample Archive");
    expect(out).not.toMatch(/<\/?(?:b|strong|i)>/);
    expect(out.replace(/[^\p{L}]/gu, "")).toContain("deliberatelylongsyntheticannotation");
    expect(Math.max(...out.split("\n").map((line) => line.length))).toBeLessThanOrEqual(80);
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
      "A --> C[This node wraps onto two lines and then some more text]",
      "B --> D[Target]",
      "C --> D",
      "A --> E[Mid size label]",
      "E --> D",
    ].join("\n"), 55)!;
    // the bus runs under the whole rank, so the short siblings' strokes reach
    // it without crossing the tall box in between
    expect(out).toContain("└────────────────────┘"); // C's bottom border is intact
    expect(out).toContain("\n    └──────────────────┴───┬──────────────────┘\n                           ▼");
  });

  test("feedback labels ride the return bus instead of stacking over the next rank", () => {
    const out = flat("graph TD\nA --> B --> C\nC -- retry --> A")!;
    expect(out).toContain("│ retry");
    expect(out).not.toMatch(/retr\n/);
    const wide = flat("graph TD\nA --> B --> C[Comet Classifier]\nC -- retry --> A")!;
    expect(wide).toMatch(/└─+ retry ─+┘/);
  });

  test("feedback into a target with a sibling to its right enters from above", () => {
    const out = flat("graph TD\nA --> B\nA --> C\nB --> D\nC --> D\nD --> B")!;
    expect(out).toContain("│ B │   │ C │"); // no line drawn through C
    expect(out).toContain("├───────┼────┐"); // the lane joins B's entry on its own row
  });

  test("LR lanes reach the ranks through empty space, never through a stacked sibling", () => {
    const out = flat("flowchart LR\nA --> B\nA --> C\nB --> A")!;
    const rows = out.split("\n");
    const c = rows.findIndex((l) => l.includes("│ C │"));
    expect(rows[c - 1]).toMatch(/┌───┐$/);
    expect(rows[c + 1]).toMatch(/└───┘$/);
    expect(out).toContain("▼"); // B is topmost, so its feedback runs above the ranks
  });

  test("lanes sharing a node keep separate ports and labels", () => {
    const out = flat("flowchart LR\nA --> B\nB --> C\nA --> C\nC --> A")!;
    expect(out.match(/▲/g)).toHaveLength(2);
    expect(out).not.toContain("├"); // the two lanes never fuse
    expect(flat("flowchart LR\nA -->|retry| A")).toContain("└─┘ retry");
    expect(flat("graph LR\nA --> B --> C\nA -- skip --> C")).toContain("└────── skip ───────┘");
  });

  test("lane labels don't widen the rank gap or force the TD fallback", () => {
    const out = flat("flowchart LR\nA --> B\nB --> C\nB -->|a very long feedback label that inflates the gap| A", 40)!;
    expect(out).toContain("▲"); // still LR
    expect(out).toContain("│ A │────▶│ B │────▶│ C │");
    expect(out).toContain("a very long feedback label that");
  });

  test("an edge to a subgraph id degrades instead of inventing a node", () => {
    expect(flat("flowchart TD\nsubgraph Sky [Sky Sensors]\nA --> B\nend\nC --> Sky")).toBeNull();
  });

  test("long chains rank without recursion, whichever way they are declared", () => {
    const n = 6000;
    const lines = ["graph TD"];
    for (let i = n; i >= 1; i--) lines.push(`N${i} --> N${i + 1}`);
    const out = flat(lines.join("\n"), 40)!;
    expect(out).not.toBeNull();
    expect(out.split("\n").length).toBe(6 * n + 3);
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

  test("seven participants and nested branches fit the default terminal width", () => {
    const body = [
      "sequenceDiagram",
      "participant A as Aurora Sensor",
      "participant B as Borealis Queue",
      "participant C as Comet Router",
      "participant D as Deep Space Worker",
      "participant E as Eclipse Archive",
      "participant F as Flight Operator",
      "participant G as Ground Console",
      "B->>B: Classify generated signal",
      "alt Sample accepted",
      "F->>G: Review synthetic result",
      "else Sample needs changes",
      "F->>G: Update generated fixture",
      "alt Validation passed",
      "G-->>F: Show accepted result",
      "else Validation unavailable",
      "G-->>F: Show retry option",
      "end",
      "end",
    ].join("\n");
    const out = flat(body, 76)!;
    expect(out).not.toBeNull();
    expect(out).toContain(" alt Sample accepted ");
    expect(out).toContain(" else Validation unavailable ");
    expect(Math.max(...out.split("\n").map((line) => line.length))).toBeLessThanOrEqual(76);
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
    // the long token wraps beside its lifeline, never over a neighbour's
    expect(out.replace(/[\s│]/g, "")).toContain("SPECTROMETER_CALIBRATION_REQUIRED");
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

  test("layout measures every width exactly: no holes, no overflow", () => {
    const bodies = [
      "sequenceDiagram\nparticipant A\nparticipant B\nloop check\nA->>B: a fairly long message label here\nend",
      "sequenceDiagram\nparticipant A as Aaaaaaaaaaaa\nparticipant B as Bb Bb Bb Bb Bb\nparticipant C as Cc Cc Cc Cc Cc\nNote right of A: some longer note\nA->>B: hi",
      "sequenceDiagram\nparticipant A as Alpha Service\nparticipant B as Beta Service\nparticipant C as Gamma Service\nloop every tick\nA->>B: ping\nB-->>A: pong\nend\nA->>C: done",
      "sequenceDiagram\nbox Core\nparticipant A as Alpha\nparticipant B as Beta\nend\nparticipant C as Gamma\nA->>B: a fairly long message label that expands the gap\nB->>C: ok",
      "sequenceDiagram\nloop x\nA->>B: hi\nB->>B: a long self message on the last actor\nend",
      "sequenceDiagram\nA->>B: hi\nNote left of A: a note on the far left side\nalt the request is authenticated and the session is valid\nB-->>A: ok\nelse otherwise something else entirely happens\nB-->>A: no\nend",
    ];
    for (const body of bodies) {
      let fitFrom = -1;
      for (let w = 24; w <= 120; w++) {
        const out = flat(body, w);
        if (out === null) {
          expect(fitFrom).toBe(-1); // once it fits, wider must fit too
          continue;
        }
        if (fitFrom < 0) fitFrom = w;
        for (const line of out.split("\n")) expect(line.length).toBeLessThanOrEqual(w);
      }
      expect(fitFrom).toBeGreaterThan(0);
    }
  });

  test("participant boxes enclose every member, adjacent boxes keep apart", () => {
    // a box lists participants it groups, declared earlier or not
    const out = flat("sequenceDiagram\nparticipant A\nbox Core\nparticipant A\nparticipant B\nend\nA->>B: hi", 40)!;
    expect(out).toContain("│ │ A │    │ B │ │");
    expect(flat("sequenceDiagram\nparticipant A\nparticipant B\nbox Core\nparticipant A\nparticipant B\nend\nA->>B: hi")).not.toBeNull();
    const two = flat("sequenceDiagram\nbox Left\nparticipant A as Alpha\nend\nbox Right\nparticipant B as Beta\nparticipant C as Gamma\nend\nA->>B: hi\nB->>C: yo")!;
    expect(two).toContain("┌─ Left ────┐ ┌─ Right ─");
    // the colour token is mermaid's, not part of the title
    expect(flat("sequenceDiagram\nbox transparent Nebula Core\nparticipant A\nend\nA->>A: hi")).toContain("┌─ Nebula Core ─┐");
    expect(flat("sequenceDiagram\nbox rgb(33,66,99) Nebula Core\nparticipant A\nend\nA->>A: hi")).toContain("┌─ Nebula Core ─┐");
    // a title wider than the terminal wraps inside the frame instead of degrading
    const long = flat("sequenceDiagram\nbox This Is A Rather Long Group Label Indeed\nparticipant A\nend\nA->>A: hi", 40)!;
    expect(long).toContain("│ Indeed");
  });

  test("self-message labels wrap into their own gap, mirrored when the left has more room", () => {
    const body = [
      "sequenceDiagram",
      "participant A as Alpha Service",
      "participant B as Beta Service",
      "participant C as Gamma Service",
      "participant D as Delta Service",
      "D->>D: Reclassify the sample batch and notify everyone about it",
      "A->>B: hi",
    ].join("\n");
    const out = flat(body, 80)!;
    expect(out).toContain("Reclassify the"); // words, not 4-column shreds
    expect(out).toContain("▶│"); // the loop mirrored to the left of D
    for (const line of out.split("\n").slice(3)) expect(line).toMatch(/^\s+│/); // no label over A's lifeline
    // inside a frame the label stays inside the frame
    const rows = flat("sequenceDiagram\nloop x\nA->>B: hi\nB->>B: a long self message on the last actor\nend", 30)!.split("\n");
    const top = rows.findIndex((l) => l.includes(" loop x "));
    const bottom = rows.findIndex((l, i) => i > top && l.startsWith("└"));
    expect(bottom).toBeGreaterThan(top + 8); // the label wrapped into several rows
    for (const line of rows.slice(top + 1, bottom)) expect(line).toMatch(/│$/);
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
