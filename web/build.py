#!/usr/bin/env python3
"""Build the demo into web/dist. Every ALIGN message on the page comes from running the engine here.

Needs `npm ci` in web/ first (Pyodide and the fonts are copied from node_modules).
"""

import gzip
import html
import io
import json
import os
import re
import shutil
import sys
import zipfile
from pathlib import Path
from string import Template

WEB = Path(__file__).resolve().parent
REPO = WEB.parent
DIST = WEB / "dist"
MODULES = WEB / "node_modules"

for name in [n for n in os.environ if n.startswith("ALIGN_")]:
    del os.environ[name]  # the engine reads these at import: build with its defaults
sys.dont_write_bytecode = True
sys.path[:0] = [str(WEB / "py"), str(REPO)]

import demo  # noqa: E402

# Pyodide files to publish: (file, how it is sent). "gz" files are compressed here, so the download
# is the same size on any server. "module" files are imported by the browser, not fetched by us.
PYODIDE = [("pyodide.mjs", "module"), ("pyodide.asm.mjs", "module"), ("pyodide.asm.wasm", "gz"),
           ("python_stdlib.zip", ""), ("pyodide-lock.json", "gz")]
FONTS = {"instrument-sans": "instrument-sans-latin-wght-normal", "newsreader": "newsreader-latin-wght-normal"}


def engine_zip():
    """The engine's own source files, unchanged, plus the scenario driver."""
    files = [(p, p.relative_to(REPO).as_posix()) for p in sorted((REPO / "align_agent" / "writethrough").rglob("*.py"))]
    files += [(REPO / "align_agent" / "__init__.py", "align_agent/__init__.py")]
    files += [(p, p.name) for p in sorted((WEB / "py").glob("*.py"))]
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        for path, name in files:
            info = zipfile.ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(info, path.read_bytes(), compresslevel=9)
    return out.getvalue()


def packed(data):
    return gzip.compress(data, 9, mtime=0)


def live_files():
    """Write the live engine and return the manifest of what the button downloads."""
    (DIST / "pyodide").mkdir()
    manifest = []
    for name, how in PYODIDE:
        data = (MODULES / "pyodide" / name).read_bytes()
        entry = {"url": f"pyodide/{name}"}
        if how == "gz":
            entry = {"url": f"pyodide/{name}.gz", "serves": f"pyodide/{name}"}
            data = packed(data)
        (DIST / entry["url"]).write_bytes(data)
        entry["bytes"] = len(data)
        if how == "module":
            entry["module"] = True
            entry["bytes"] = len(gzip.compress(data, 6))  # what a server that compresses sends
        manifest.append(entry)
    data = engine_zip()
    (DIST / "engine.zip").write_bytes(data)
    manifest.append({"url": "engine.zip", "bytes": len(data)})
    return manifest


def transcript(scenarios):
    """All six runs as plain HTML, for reading without JavaScript."""
    e = html.escape
    out = []
    for s in scenarios:
        out.append(f"<h2>{e(s['title'])}</h2><p>The task: {e(s['task'])}</p>")
        out.append(f"<p>The file before:</p><pre>{e(s['start'])}</pre>")
        for mode in ("off", "on"):
            out.append(f"<h3>With ALIGN {mode}</h3><ol>")
            for step in s[mode]["steps"]:
                out.append(f"<li><p>{e(step['say'])}</p>")
                if step["cmd"]:
                    out.append(f"<pre>$ {e(step['cmd'])}</pre>")
                if step["out"]:
                    out.append(f"<pre>{e(step['out'].rstrip())}</pre>")
                if step["refusal"]:
                    out.append(f"<p>ALIGN refused this command. It did not run.</p><pre>{e(step['refusal'])}</pre>")
                if step["notice"]:
                    out.append(f"<p>ALIGN added this to the output:</p><pre>{e(step['notice'])}</pre>")
                out.append("</li>")
            out.append("</ol>")
            last = s[mode]["steps"][-1]["file"]
            right = all(v["ok"] for v in s[mode]["verdict"])
            out.append(f"<p>The file at the end is {'right' if right else 'wrong'}:</p><pre>{e(last)}</pre>")
    return "\n".join(out)


# Pyodide 314.0.8 and what its pyodide.asm.wasm has compiled into it: (heading, file in web/licences).
BUNDLED = [
    ("Pyodide 314.0.8, Mozilla Public License 2.0.\nSource: https://github.com/pyodide/pyodide/tree/314.0.8",
     "mpl-2.0.txt"),
    ("CPython 3.14.2 and its standard library (inside Pyodide), Python Software Foundation License 2:", "psf.txt"),
    ("zlib 1.3.1:", "zlib.txt"),
    ("bzip2 and libbzip2 1.0.6:", "bzip2.txt"),
    ("XZ Utils (liblzma), 0BSD:", "xz.txt"),
    ("Zstandard (libzstd):", "zstd.txt"),
    ("Expat 2.7.3:", "expat.txt"),
    ("libmpdec (mpdecimal):", "mpdecimal.txt"),
    ("libffi:", "libffi.txt"),
    ("mimalloc:", "mimalloc.txt"),
    ("musl, the C library that Emscripten builds in:", "musl.txt"),
    ("SQLite: public domain. https://sqlite.org/copyright.html", None),
    ("Emscripten runtime, MIT or University of Illinois/NCSA licence.\n"
     "Licence text: https://github.com/emscripten-core/emscripten/blob/main/LICENSE", None),
    ("HACL* (the hash functions in CPython), MIT licence.\n"
     "Licence text: https://github.com/hacl-star/hacl-star/blob/main/LICENSE", None),
]


def licences():
    parts = [
        "ALIGN demo: licences of what this page ships.\n",
        "align-agent (the engine and this demo), Apache License 2.0:\n\n" + (REPO / "LICENSE").read_text(),
        (REPO / "NOTICE").read_text(),
    ]
    for heading, file in BUNDLED:
        parts.append(f"{heading}\n\n" + (WEB / "licences" / file).read_text(encoding="utf-8") if file else heading)
    for package in ("instrument-sans", "newsreader"):
        text = (MODULES / "@fontsource-variable" / package / "LICENSE").read_text()
        parts.append(f"{package} font, SIL Open Font License 1.1:\n\n{text}")
    return "\n\n----\n\n".join(parts)


def main():
    if not (MODULES / "pyodide").is_dir():
        sys.exit("web/node_modules is missing: run `npm ci` in web/ first")
    shutil.rmtree(DIST, ignore_errors=True)
    (DIST / "data").mkdir(parents=True)
    (DIST / "fonts").mkdir()

    scenarios = []
    for s in demo.SCENARIOS:
        text = demo.scenario_json(s["id"])
        (DIST / "data" / f"{s['id']}.json").write_text(text, encoding="utf-8")
        scenarios.append(json.loads(text))
    for name, file in FONTS.items():
        shutil.copy(MODULES / "@fontsource-variable" / name / "files" / f"{file}.woff2", DIST / "fonts" / f"{name}.woff2")
    for name in ("style.css", "tokens.css", "app.js", "theme-init.js", "favicon.png"):
        shutil.copy(WEB / "src" / name, DIST / name)
    live = live_files()
    (DIST / "licenses.txt").write_text(licences(), encoding="utf-8")

    size = sum(f["bytes"] for f in live)
    version = re.search(r'^version = "(.+)"', (REPO / "pyproject.toml").read_text(), re.M).group(1)
    radios = "\n".join(f'<label><input type="radio" name="scenario" value="{s["id"]}" /> {html.escape(s["title"])}</label>'
                       for s in scenarios)
    page = Template((WEB / "src" / "index.template.html").read_text()).substitute(
        manifest=json.dumps({"scenarios": [s["id"] for s in scenarios], "live": live}),
        version=version, scenarios=radios, transcript=transcript(scenarios), size=f"about {size / 1e6:.1f} MB")
    (DIST / "index.html").write_text(page, encoding="utf-8")
    print(f"built {DIST}: live engine download {size:,} bytes")


if __name__ == "__main__":
    main()
