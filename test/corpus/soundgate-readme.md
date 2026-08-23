# Soundgate

Make any mic sound right on video calls — with numbers instead of vibes.

Two tools in one repo:

- **Soundgate** — a Mac menu bar app that boosts your mic live: gain + peak limiter + optional low cut and noise gate, routed so *every* app (Vidsync, Convene, Tape Notes, dictation) hears the improved signal.
- **soundgate** — a CLI that records and measures takes (loudness, noise floor, SNR, rumble, clipping) and ranks them, so every tuning decision is backed by a measurement.

## Install Soundgate (any Mac)

```sh
git clone git@github.com:harborsound/soundgate.git && cd soundgate
./app/install.sh
```

The script checks for Xcode Command Line Tools and Homebrew, installs the [LoopVoid](https://github.com/echoworks/loopvoid) virtual audio device if missing (needs your password; reboot once if it doesn't appear), builds Soundgate, and puts it in /Applications. Add it to Login Items to have it always available.

## Using Soundgate

Click the mic icon in the menu bar:

- **Start Boost** — takes the current default mic, applies the processing chain, and makes the boosted signal the system default input. Click again to stop and restore the original mic. First use asks for microphone permission.
- **Gain slider** (0 to +24 dB, 3 dB steps) — manual level. Applied live, so you can adjust mid-call.
- **Cut Rumble** — 90 Hz low cut; removes rumble (traffic, desk thumps, handling). Voice fundamentals live above it.
- **Mute Hiss in Pauses** — noise gate; drops the floor up to 12 dB *between* sentences only, opens in ~5 ms so speech is never clipped. Unlike vendor noise cancelling, it never touches samples while you speak.

While boosting, the menu bar icon turns into an orange mic with a live 3-segment level meter of what apps hear (green from -40 dB, yellow from -20, red near the ceiling or when the limiter is reducing gain), and the menu shows live `in` / `out` peak-meter bars — the gap between them is the applied gain made visible. Off = plain monochrome icon. The peak limiter (instant attack, ~40 ms release, -0.5 dBFS ceiling) guarantees the output never clips no matter the gain — when it engages, the out bar pegs into the red zone and its readout turns red; if that's constant, the gain is set higher than needed.

The "Soundgate" input device exists only while the boost runs — it appears in mic pickers (System Settings > Sound, Vidsync, etc.) at start and disappears at stop, so there is never a dead entry to select by mistake.

The chain: mic (pinned by hardware ID) → low cut → gate → gain → peak limiter → LoopVoid → set as default input. A watchdog verifies the output binding every second and a guardian restores a real mic if macOS ever strands the default input on LoopVoid.

## A worked example: Falcon Clip 2, tuned

The config this repo's takes converged on after A/B-measuring everything (10+ ranked takes in report.md):

- **Falcon Clip 2**: transmitter on the collar, **receiver volume 0, transmitter gain 0**, noise cancelling off, low cut off, 32-bit float off. The Falcon does nothing but capture.
- **Soundgate**: gain **+21**, low cut on, noise gate on. All processing happens here.

Result: -21 LUFS, true peak -3 dBFS, SNR 37 dB with the natural unprocessed voice character — "good for calls" (score 82).

Two findings worth generalizing to any mic:

1. **Hardware gain knobs can be the noise source.** The Falcon's +12/+12 added ~13 dB of its own noise: going 12/12 -> 0/0 dropped the voice 13 dB but the floor 26 dB (SNR 23 -> 44). If your mic has gain settings, A/B them at zero vs high with `soundgate record` before trusting them — supply the level in Soundgate instead, where the limiter and AGC protect it.
2. **Vendor noise cancelling trades voice texture for silence.** The Falcon's NC measured great (SNR 51) but sounded processed. The low cut + gate combo never touches samples during speech, and call apps run their own ML suppression anyway.

## Testing the tuning

The fast loop — no Tape Notes needed:

```sh
uv run soundgate record falcon__gate_on          # records 20s of what apps currently hear, scores it
# flip one toggle in the Soundgate menu, then:
uv run soundgate record falcon__gate_off
uv run soundgate                              # full ranked report of every take
```

`record` captures from the *default input*, so with boost on you measure the processed signal — exactly what a call gets. Change one variable per take, read the same ~20-second script at call volume, and include a deliberate 3-second pause (that's where the noise floor is measured) plus one louder sentence (that's what catches clipping).

## What the numbers mean

- **loudness** (integrated LUFS): overall voice level. Target around -18 for calls; below -26 people strain to hear you, above -12 you're overdriving the codec.
- **true peak**: hottest instant in the take. Keep at least 3 dB of headroom; at 0 dBFS you clipped. (With Soundgate the limiter holds peaks near its ceiling by design.)
- **noise floor**: how loud your "silence" is, measured in the speech band (300 Hz - 6 kHz) that call codecs transmit.
- **SNR**: speech-band voice minus noise floor. 50+ dB is clean; under 30 dB is audibly hissy.
- **rumble**: noise below 300 Hz (traffic, HVAC, handling). Call apps filter most of it; a big number means placement or environment trouble.
- **LRA**: loudness consistency across the take.

The score is loudness proximity to target (40) + SNR (35) + peak headroom (25).

## Analyzing existing files

```sh
uv run soundgate                    # analyze recordings/, write report.md
uv run soundgate some.m4a           # or specific files/dirs
uv run soundgate boost take.m4a     # loudness-normalize a recording to -18 LUFS
scripts/call-input-volume.sh       # raise macOS input gain for the current mic
```

Files follow `mic__variant.ext` naming (`falcon__gain2_vol50.m4a`); everything before `__` is the mic, the rest is your label.

## Diagnostics

The app logs every state change to `/tmp/soundgate.log`. The binary also has self-test modes:

```sh
Soundgate --test-engine        # full pipeline check: routing, pinning, acoustic-loop probe
Soundgate --probe LoopVoid    # play a tone into any device, measure 440 Hz at the mic
Soundgate --who-plays 30       # which processes produce audio output for 30s
Soundgate --list-devices       # devices, transport types, defaults
Soundgate --default-input X    # set default input by name prefix (recovery)
```

## Tests

```sh
uv run pytest                                      # analyzer test suite (synthetic fixtures)
./app/Soundgate.app/Contents/MacOS/Soundgate --test-engine   # audio pipeline gate
```

## Requirements

macOS 14+, ffmpeg (`brew install ffmpeg`) and [uv](https://docs.astral.sh/uv/) for the analyzer, LoopVoid 2ch for Soundgate (install.sh handles it).
