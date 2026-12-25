# ALIGN demo

A static page, meant to be served at `/align-agent/`. A scripted agent edits a file through a stale
view, with ALIGN off and then on, in three scenarios: lines shifted by an insertion, an edit applied
twice, and a file rewritten by a formatter.

The agent is a script (`py/scenarios.py`). Every ALIGN message comes from the engine in this
repository. `build.py` runs it and records the result, and "Run it live" runs the same source files
in the browser with Pyodide. A browser test checks that the two give the same bytes.

## Run it locally

You need Python 3.10 or later and Node 22. From `web/`:

```bash
npm ci
python3 build.py      # writes dist/
node serve.mjs        # http://127.0.0.1:4740/align-agent/
```

Set `PORT` to use another port. The page does not work when `dist/index.html` is opened as a file,
because it fetches its data.

## Tests

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/python -m unittest discover -s tests          # the script against real cat, sed, black, pytest
npx playwright install chromium firefox webkit
PORT=4740 npx playwright test                           # builds, serves, tests in three engines
```

The first command needs GNU sed (on macOS, `brew install gnu-sed`).

## Poster

```bash
python3 build.py && node poster.mjs     # poster.jpg, under 60 KB, from the running demo
```

## Publishing

`.github/workflows/demo-pages.yml` builds, tests and deploys `dist/` to GitHub Pages. It runs only
when started by hand, and Pages has to be set to "GitHub Actions" in the repository settings first.

## Things to know

- The live engine is `pyodide.asm.wasm.gz` plus four smaller files, about 6.4 MB. The page unpacks
  the `.gz` files itself. `pyodide.asm.mjs` (1.25 MB) relies on the host compressing JavaScript.
- The security policy allows only this site, plus `'wasm-unsafe-eval'` for Pyodide.
- The only key the page stores is `va:theme`, shared with the rest of the site.
- `?embed` leaves out the header, the introduction and the footer. The project's page on my site shows the demo in a
  frame that way.
- A change to the engine changes the recorded messages. The tests say which claims still hold.

## Licences

| Part | Licence |
| --- | --- |
| This demo and the ALIGN engine | Apache 2.0 (`../LICENSE`, `../NOTICE`) |
| Pyodide 314.0.8 | MPL 2.0 |
| CPython, inside Pyodide | PSF License 2 |
| Libraries compiled into Pyodide (zlib, bzip2, liblzma, zstd, Expat, libmpdec, libffi, mimalloc, musl) | their own, texts in `licences/` |
| Emscripten runtime, HACL*, inside Pyodide | MIT, full texts included |
| SQLite, inside Pyodide | public domain |
| Instrument Sans and Newsreader fonts | SIL OFL 1.1 |
| Playwright, for tests only | Apache 2.0 |
| black and pytest, for tests only | MIT |

The build writes the licences of what the page ships to `dist/licenses.txt`, linked from the footer.
