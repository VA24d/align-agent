"""Run a scripted scenario against the real ALIGN engine.

The same file runs when the demo is built (CPython) and in the browser (Pyodide). The engine is
called through `align_agent.writethrough.protocol.respond`, the JSON adapter any hook system uses.
"""

import json
import os
import shutil
import sys
import tempfile

from align_agent.writethrough.protocol import respond

from scenarios import SCENARIOS


def _write(root, rel, text, clock):
    path = os.path.join(root, rel)
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    # The engine notices changes by size and time. Set the time, so a fast run cannot hide one.
    os.utime(path, ns=(clock * 10**9, clock * 10**9))


def _read(root, rel):
    with open(os.path.join(root, rel), encoding="utf-8") as f:
        return f.read()


def _verdict(root, scenario):
    """What the file really gives, next to what the task asked for."""
    path = scenario["path"]
    env = {}
    exec(compile(_read(root, path), path, "exec"), env)  # our own scripted files only
    out = []
    for expr, want in scenario["check"]:
        try:
            got = repr(eval(expr, env))
        except NameError:
            got = "gone"
        out.append({"expr": expr, "want": want, "got": got, "ok": got == want})
    return out


def run(scenario, align):
    """The steps of one run, each with the file as it then stands and ALIGN's reply, if any."""
    base = tempfile.mkdtemp(prefix="align-demo-")
    try:
        root, state = os.path.join(base, "project"), os.path.join(base, "state")
        os.makedirs(root)
        clock = 1
        for rel, text in scenario["files"].items():
            _write(root, rel, text, clock)

        def hook(event, **kw):
            return respond({"event": event, "root": root, "session": "demo", "state_dir": state, **kw})

        if align:
            hook("start")
        path, held, steps = scenario["path"], None, []
        for s in scenario["on" if align else "off"]:
            clock += 1
            reply = hook("before", command=s["cmd"]) if align and s["cmd"] else {}
            refusal = reply.get("deny", "")
            out, notice = "", ""
            before = _read(root, path)
            if not refusal and s["cmd"]:
                out = s["out"]
                if s["edit"]:
                    _write(root, path, s["edit"](before), clock)
                if align:
                    notice = hook("after", command=s["cmd"], output=out).get("context", "")
            now = _read(root, path)
            if refusal:  # the refusal shows the lines a-b of the file as it stands
                held = _overlay(held, refusal)
            elif s["holds"] == "file":
                held = now
            elif s["holds"] is not None:
                held = s["holds"]
            steps.append({
                "say": s["say"], "cmd": s["cmd"], "out": out, "refusal": refusal, "notice": notice,
                "file": now, "changed": _changed(before, now), "holds": held or "", "note": s["note"],
            })
        return {"steps": steps, "verdict": _verdict(root, scenario)}
    finally:
        shutil.rmtree(base, ignore_errors=True)


def _overlay(held, refusal):
    lines = (held or "").split("\n")[:-1]
    for row in refusal.split("\n"):
        number, tab, text = row.partition("\t")
        if tab and number.strip().isdigit():
            n = int(number)
            lines += [""] * (n - len(lines))
            lines[n - 1] = text
    return "".join(l + "\n" for l in lines)


def _changed(before, after):
    """1-based numbers of the lines in `after` that this step wrote."""
    import difflib

    ops = difflib.SequenceMatcher(None, before.split("\n"), after.split("\n"), autojunk=False).get_opcodes()
    return [j + 1 for tag, _, _, j1, j2 in ops if tag != "equal" for j in range(j1, j2)]


def scenario_data(sid):
    s = next(s for s in SCENARIOS if s["id"] == sid)
    return {"id": s["id"], "title": s["title"], "task": s["task"], "path": s["path"],
            "start": s["files"][s["path"]], "off": run(s, False), "on": run(s, True)}


def scenario_json(sid):
    """Canonical text of one scenario, the thing the page compares byte for byte."""
    return json.dumps(scenario_data(sid), ensure_ascii=False, sort_keys=True, separators=(",", ":"))


if __name__ == "__main__":
    for s in SCENARIOS:
        print(scenario_json(s["id"]), file=sys.stdout)
