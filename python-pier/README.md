# Python Pier

An interactive Python course for UK secondary school pupils, set on a seaside pier. Sixteen stalls, 80 short jobs, a cheat sheet, and a free-play area with turtle graphics.

There is no build step and no server code. Open `index.html`, or upload this folder to any static web host.

- Python runs in the browser with [Skulpt](https://skulpt.org), which is bundled, so nothing loads from other sites. It covers the Python 3 used here plus `random`, `math`, `time` and `turtle`. It does not run packages such as pandas. Files that programs read and write are pretend ones that last for a single run.
- No accounts, no tracking. Progress is saved in the browser's local storage only.

| File | What it holds |
| --- | --- |
| `lessons.js` | The first eight stalls, prizes and beach programs. Edit this to change or add jobs. |
| `lessons-more.js` | Exam-style jobs, the eight harder stalls and the cheat sheet |
| `runner.js` | Runs Python, marks answers, explains errors in plain English |
| `scenes.js`, `scenes-more.js` | Pip the snake, the pier and the stall pictures |
| `app.js` | Pages, editor, console, progress |
| `tests/check.mjs` | Runs every job in a real browser: `node tests/check.mjs` (needs Playwright) |
