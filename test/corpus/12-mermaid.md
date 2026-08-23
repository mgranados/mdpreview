# Diagrams

A flowchart with a decision, drawn by mdpreview's own layout engine:

```mermaid
graph TD
  A[Start] --> B{Is it good?}
  B -->|yes| C[Ship it]
  B -->|no| D[Fix it]
  D --> B2[Review] --> C
  A --> C
```

A left-to-right pipeline:

```mermaid
graph LR
  IN[Input] -- parse --> AST[AST] -- layout --> OUT[ANSI]
```

A sequence diagram:

```mermaid
sequenceDiagram
  autonumber
  participant S as Sam
  participant G as Google
  participant M as Microsoft
  S->>G: send "hi"
  G->>M: SMTP relay
  M-->>G: 250 OK
  M->>M: spam check
```

Outside the subset, the source stays honest:

```mermaid
stateDiagram-v2
  [*] --> Moving
```

## Wild-caught diagrams

From the [mermaid project's own README](https://github.com/mermaid-js/mermaid)
(MIT licensed) — the classic docs examples, as found in the wild.

```mermaid
flowchart LR

A[Hard] -->|Text| B(Round)
B --> C{Decision}
C -->|One| D[Result 1]
C -->|Two| E[Result 2]
```

```mermaid
sequenceDiagram
Alice->>John: Hello John, how are you?
loop HealthCheck
    John->>John: Fight against hypochondria
end
Note right of John: Rational thoughts!
John-->>Alice: Great!
John->>Bob: How about you?
Bob-->>John: Jolly good!
```

A pie chart and a git graph, straight from the same README:

```mermaid
pie
"Dogs" : 386
"Cats" : 85.9
"Rats" : 15
```

```mermaid
gitGraph
  commit
  commit
  branch develop
  checkout develop
  commit
  checkout main
  merge develop
```
