# glidekey

A radial keyboard built for gestures. Rest a finger anywhere on your half — a pad blooms beneath it; slide toward a direction and the letter you're about to type flares; glide back (or lift) to commit. Muscle memory lives in the sweeps, not in hitting targets.

**Status: proof of concept** — tune it, feel it, then decide. See [docs/inspiration.md](docs/inspiration.md) for the design brief (Meridian / Skylark / Orbit40 / Petal48, arc8, spinwheel).

- **drill** (top right) — type real phrases, green/red per letter, live WPM + accuracy
- `qwerty.html` — same keyboard with each hand's QWERTY letters instead of the frequency layout
- gear — pad shape (stick / corner fan / fixed ring), commit rule, radii, layout

## Try it

```
python3 -m http.server 8000
```

Open `http://<host-ip>:8000` on a phone on the same Wi-Fi (or open `index.html` anywhere — it's one dependency-free file; mouse works too).

The gear (top right) tunes everything live: fan vs ring pad, commit rule (glide-back / dwell / enter), radii, span, tilt.
