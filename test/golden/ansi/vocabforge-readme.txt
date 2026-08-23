[1;38;5;117mvocabforge[0m
[38;5;60m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━[0m

Streakwise for building a real vocabulary - a [1mlocal, single-user daily word[0m
[1mritual[0m.

Learning words is demoralizing by structure: an open loop where most of what you
meet quietly fades before you ever use it. vocabforge compresses it into a
[1mbounded daily session[0m with a guaranteed reward. The one principle: [1mthe streak[0m
[1mrewards you for showing up, not for a perfect score.[0m You control the inputs -
review a little, capture words you meet in the wild - so the inputs earn the
win.

One ritual fuses two halves most tools keep apart:

[38;5;75m• [0ma [1mspaced-repetition study deck[0m (definitions, example sentences), and
[38;5;75m• [0ma [1mword-capture pipeline[0m kept alive by an [1magent[0m that classifies the snippets
  you forward it, drafts the example sentences, and [3mcalmly[0m prompts for the
  reviews that keep the deck from going stale.

[1mLocal only. Never deployed.[0m Single user, runs on your machine, your data stays
in a SQLite file. No accounts, no cloud, no telemetry.

[1;38;5;153mStack[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;75m• [0m[1mPython 3.12[0m, managed with ]8;;https://docs.astral.sh/uv/\[4;38;5;210;48;5;236muv[0m]8;;\
[38;5;75m• [0m[1mFastAPI + Jinja + HTMX[0m (vendored, no build step) - a local web app you open in
  the browser
[38;5;75m• [0m[1mSQLite[0m via the stdlib, forward-only migrations
[38;5;75m• [0mThe suggestion layer runs [1mfully on-device[0m via a local helper - no API tokens
[38;5;75m• [0mThe trust core (streak math, spaced-repetition scheduling) is [1mdeterministic[0m
  and never calls a model

[1;38;5;153mRun it[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m uv run vocabforge            # starts the server                               [0m
[38;5;252;48;5;235m # then open http://127.0.0.1:8000/today                                        [0m

Dev (auto-reload):

[38;5;252;48;5;235m uv run uvicorn vocabforge.app:app --reload                                     [0m

[1;38;5;153mTest / lint[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

[38;5;252;48;5;235m uv run pytest                                                                  [0m
[38;5;252;48;5;235m uv run ruff check                                                              [0m

[1;38;5;153mStatus[0m
[38;5;240m────────────────────────────────────────────────────────────────────────────────[0m

Early but usable: FastAPI app, SQLite with a migration runner, and the daily
"Today" shell are in place. The capture pipeline, study deck, daily session, and
streaks are landing next — see the ]8;;https://example.com/vocabforge/roadmap\[4;38;5;75mroadmap[0m]8;;\.
