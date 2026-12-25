# Python Pier

An interactive Python course for UK secondary school pupils, set on a seaside pier. Eight stalls, 32 short jobs, and a free-play area with turtle graphics.

There is no build step and no server code. Open `index.html`, or upload this folder to any static web host.

- Python runs in the browser with [Skulpt](https://skulpt.org), which is bundled, so nothing loads from other sites. It covers the Python 3 used here plus `random`, `math`, `time` and `turtle`. It does not run packages such as pandas.
- No accounts, no tracking. Progress is saved in the browser's local storage only.

| File | What it holds |
| --- | --- |
| `lessons.js` | All teaching content, prizes and beach programs. Edit this to change or add jobs. |
| `runner.js` | Runs Python, marks answers, explains errors in plain English |
| `scenes.js` | Pip the snake, the pier and the stall pictures |
| `app.js` | Pages, editor, console, progress |
| `tests/check.mjs` | Runs every job in a real browser: `node tests/check.mjs` (needs Playwright) |
