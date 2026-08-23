[1;38;5;117mglidekey[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

A radial keyboard built for gestures. Rest a finger anywhere on your half — a
pad blooms beneath it; slide toward a direction and the letter you're about to
type flares; glide back (or lift) to commit. Muscle memory lives in the sweeps,
not in hitting targets.

[1mStatus: proof of concept[0m — tune it, feel it, then decide. See
]8;;docs/inspiration.md\[4;38;5;75mdocs/inspiration.md[0m]8;;\ for the design brief (Meridian / Skylark / Orbit40 /
Petal48, arc8, spinwheel).

[38;5;75m• [0m[1mdrill[0m (top right) — type real phrases, green/red per letter, live WPM +
  accuracy
[38;5;75m• [0m[38;5;210;48;5;236mqwerty.html[0m — same keyboard with each hand's QWERTY letters instead of the
  frequency layout
[38;5;75m• [0mgear — pad shape (stick / corner fan / fixed ring), commit rule, radii, layout

[1;38;5;153mTry it[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m python3 -m http.server 8000                                                    [0m

Open [38;5;210;48;5;236mhttp://<host-ip>:8000[0m on a phone on the same Wi-Fi (or open [38;5;210;48;5;236mindex.html[0m
anywhere — it's one dependency-free file; mouse works too).

The gear (top right) tunes everything live: fan vs ring pad, commit rule
(glide-back / dwell / enter), radii, span, tilt.
