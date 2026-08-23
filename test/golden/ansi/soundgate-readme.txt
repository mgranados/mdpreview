[1;38;5;117mSoundgate[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

Make any mic sound right on video calls — with numbers instead of vibes.

Two tools in one repo:

[38;5;75m• [0m[1mSoundgate[0m — a Mac menu bar app that boosts your mic live: gain + peak limiter
  + optional low cut and noise gate, routed so [3mevery[0m app (Vidsync, Convene, Tape
  Notes, dictation) hears the improved signal.
[38;5;75m• [0m[1msoundgate[0m — a CLI that records and measures takes (loudness, noise floor, SNR,
  rumble, clipping) and ranks them, so every tuning decision is backed by a
  measurement.

[1;38;5;153mInstall Soundgate (any Mac)[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m git clone git@github.com:harborsound/soundgate.git && cd soundgate             [0m
[38;5;252;48;5;235m ./app/install.sh                                                               [0m

The script checks for Xcode Command Line Tools and Homebrew, installs the
]8;;https://github.com/echoworks/loopvoid\[4;38;5;75mLoopVoid[0m]8;;\ virtual audio device if missing (needs your password; reboot once if it
doesn't appear), builds Soundgate, and puts it in /Applications. Add it to Login
Items to have it always available.

[1;38;5;153mUsing Soundgate[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Click the mic icon in the menu bar:

[38;5;75m• [0m[1mStart Boost[0m — takes the current default mic, applies the processing chain, and
  makes the boosted signal the system default input. Click again to stop and
  restore the original mic. First use asks for microphone permission.
[38;5;75m• [0m[1mGain slider[0m (0 to +24 dB, 3 dB steps) — manual level. Applied live, so you can
  adjust mid-call.
[38;5;75m• [0m[1mCut Rumble[0m — 90 Hz low cut; removes rumble (traffic, desk thumps, handling).
  Voice fundamentals live above it.
[38;5;75m• [0m[1mMute Hiss in Pauses[0m — noise gate; drops the floor up to 12 dB [3mbetween[0m
  sentences only, opens in ~5 ms so speech is never clipped. Unlike vendor noise
  cancelling, it never touches samples while you speak.

While boosting, the menu bar icon turns into an orange mic with a live 3-segment
level meter of what apps hear (green from -40 dB, yellow from -20, red near the
ceiling or when the limiter is reducing gain), and the menu shows live [38;5;210;48;5;236min[0m / [38;5;210;48;5;236mout[0m
peak-meter bars — the gap between them is the applied gain made visible. Off =
plain monochrome icon. The peak limiter (instant attack, ~40 ms release, -0.5
dBFS ceiling) guarantees the output never clips no matter the gain — when it
engages, the out bar pegs into the red zone and its readout turns red; if that's
constant, the gain is set higher than needed.

The "Soundgate" input device exists only while the boost runs — it appears in
mic pickers (System Settings > Sound, Vidsync, etc.) at start and disappears at
stop, so there is never a dead entry to select by mistake.

The chain: mic (pinned by hardware ID) → low cut → gate → gain → peak limiter →
LoopVoid → set as default input. A watchdog verifies the output binding every
second and a guardian restores a real mic if macOS ever strands the default
input on LoopVoid.

[1;38;5;153mA worked example: Falcon Clip 2, tuned[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

The config this repo's takes converged on after A/B-measuring everything (10+
ranked takes in report.md):

[38;5;75m• [0m[1mFalcon Clip 2[0m: transmitter on the collar, [1mreceiver volume 0, transmitter gain[0m
  [1m0[0m, noise cancelling off, low cut off, 32-bit float off. The Falcon does
  nothing but capture.
[38;5;75m• [0m[1mSoundgate[0m: gain [1m+21[0m, low cut on, noise gate on. All processing happens here.

Result: -21 LUFS, true peak -3 dBFS, SNR 37 dB with the natural unprocessed
voice character — "good for calls" (score 82).

Two findings worth generalizing to any mic:

[38;5;75m1. [0m[1mHardware gain knobs can be the noise source.[0m The Falcon's +12/+12 added ~13
   dB of its own noise: going 12/12 -> 0/0 dropped the voice 13 dB but the floor
   26 dB (SNR 23 -> 44). If your mic has gain settings, A/B them at zero vs high
   with [38;5;210;48;5;236msoundgate record[0m before trusting them — supply the level in Soundgate
   instead, where the limiter and AGC protect it.
[38;5;75m2. [0m[1mVendor noise cancelling trades voice texture for silence.[0m The Falcon's NC
   measured great (SNR 51) but sounded processed. The low cut + gate combo never
   touches samples during speech, and call apps run their own ML suppression
   anyway.

[1;38;5;153mTesting the tuning[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

The fast loop — no Tape Notes needed:

[38;5;252;48;5;235m uv run soundgate record falcon__gate_on          # records 20s of what apps c… [0m
[38;5;252;48;5;235m # flip one toggle in the Soundgate menu, then:                                 [0m
[38;5;252;48;5;235m uv run soundgate record falcon__gate_off                                       [0m
[38;5;252;48;5;235m uv run soundgate                              # full ranked report of every t… [0m

[38;5;210;48;5;236mrecord[0m captures from the [3mdefault input[0m, so with boost on you measure the
processed signal — exactly what a call gets. Change one variable per take, read
the same ~20-second script at call volume, and include a deliberate 3-second
pause (that's where the noise floor is measured) plus one louder sentence
(that's what catches clipping).

[1;38;5;153mWhat the numbers mean[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;75m• [0m[1mloudness[0m (integrated LUFS): overall voice level. Target around -18 for calls;
  below -26 people strain to hear you, above -12 you're overdriving the codec.
[38;5;75m• [0m[1mtrue peak[0m: hottest instant in the take. Keep at least 3 dB of headroom; at 0
  dBFS you clipped. (With Soundgate the limiter holds peaks near its ceiling by
  design.)
[38;5;75m• [0m[1mnoise floor[0m: how loud your "silence" is, measured in the speech band (300 Hz -
  6 kHz) that call codecs transmit.
[38;5;75m• [0m[1mSNR[0m: speech-band voice minus noise floor. 50+ dB is clean; under 30 dB is
  audibly hissy.
[38;5;75m• [0m[1mrumble[0m: noise below 300 Hz (traffic, HVAC, handling). Call apps filter most of
  it; a big number means placement or environment trouble.
[38;5;75m• [0m[1mLRA[0m: loudness consistency across the take.

The score is loudness proximity to target (40) + SNR (35) + peak headroom (25).

[1;38;5;153mAnalyzing existing files[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m uv run soundgate                    # analyze recordings/, write report.md     [0m
[38;5;252;48;5;235m uv run soundgate some.m4a           # or specific files/dirs                   [0m
[38;5;252;48;5;235m uv run soundgate boost take.m4a     # loudness-normalize a recording to -18 L… [0m
[38;5;252;48;5;235m scripts/call-input-volume.sh       # raise macOS input gain for the current m… [0m

Files follow [38;5;210;48;5;236mmic__variant.ext[0m naming ([38;5;210;48;5;236mfalcon__gain2_vol50.m4a[0m); everything
before [38;5;210;48;5;236m__[0m is the mic, the rest is your label.

[1;38;5;153mDiagnostics[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

The app logs every state change to [38;5;210;48;5;236m/tmp/soundgate.log[0m. The binary also has
self-test modes:

[38;5;252;48;5;235m Soundgate --test-engine        # full pipeline check: routing, pinning, acous… [0m
[38;5;252;48;5;235m Soundgate --probe LoopVoid    # play a tone into any device, measure 440 Hz a… [0m
[38;5;252;48;5;235m Soundgate --who-plays 30       # which processes produce audio output for 30s  [0m
[38;5;252;48;5;235m Soundgate --list-devices       # devices, transport types, defaults            [0m
[38;5;252;48;5;235m Soundgate --default-input X    # set default input by name prefix (recovery)   [0m

[1;38;5;153mTests[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m uv run pytest                                      # analyzer test suite (syn… [0m
[38;5;252;48;5;235m ./app/Soundgate.app/Contents/MacOS/Soundgate --test-engine   # audio pipeline… [0m

[1;38;5;153mRequirements[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

macOS 14+, ffmpeg ([38;5;210;48;5;236mbrew install ffmpeg[0m) and ]8;;https://docs.astral.sh/uv/\[4;38;5;75muv[0m]8;;\ for the analyzer, LoopVoid 2ch
for Soundgate (install.sh handles it).
