# vocabforge

Streakwise for building a real vocabulary - a **local, single-user daily word ritual**.

Learning words is demoralizing by structure: an open loop where most of what you meet quietly
fades before you ever use it. vocabforge compresses it into a **bounded daily session** with a
guaranteed reward. The one principle: **the streak rewards you for showing up, not for a perfect
score.** You control the inputs - review a little, capture words you meet in the wild - so the
inputs earn the win.

One ritual fuses two halves most tools keep apart:

- a **spaced-repetition study deck** (definitions, example sentences), and
- a **word-capture pipeline** kept alive by an **agent** that classifies the snippets you forward it,
  drafts the example sentences, and *calmly* prompts for the reviews that keep the deck from going stale.

**Local only. Never deployed.** Single user, runs on your machine, your data stays in a SQLite
file. No accounts, no cloud, no telemetry.

## Stack

- **Python 3.12**, managed with [`uv`](https://docs.astral.sh/uv/)
- **FastAPI + Jinja + HTMX** (vendored, no build step) - a local web app you open in the browser
- **SQLite** via the stdlib, forward-only migrations
- The suggestion layer runs **fully on-device** via a local helper - no API tokens
- The trust core (streak math, spaced-repetition scheduling) is **deterministic** and never calls a model

## Run it

```sh
uv run vocabforge            # starts the server
# then open http://127.0.0.1:8000/today
```

Dev (auto-reload):

```sh
uv run uvicorn vocabforge.app:app --reload
```

## Test / lint

```sh
uv run pytest
uv run ruff check
```

## Status

Early but usable: FastAPI app, SQLite with a migration runner, and the daily
"Today" shell are in place. The capture pipeline, study deck, daily session, and
streaks are landing next — see the [roadmap](https://example.com/vocabforge/roadmap).
