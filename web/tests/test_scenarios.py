"""The script is only honest if its shell is: every edit and every printed line is checked here
against real cat, sed, black and pytest, and every run against the real engine.

    python -m unittest discover -s web/tests
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
import warnings
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent
sys.dont_write_bytecode = True
sys.path[:0] = [str(WEB / "py"), str(WEB.parent)]

import demo  # noqa: E402
from scenarios import SCENARIOS  # noqa: E402

GNU_SED = shutil.which("gsed") or shutil.which("sed")


def setUpModule():
    # The engine leaves its lock file open until Python collects it; not this test's business.
    warnings.filterwarnings("ignore", category=ResourceWarning)


def sh(cmd, cwd):
    """Run one of the scripted commands for real, with GNU sed and this Python's black and pytest."""
    cmd = cmd.replace("sed ", f"{GNU_SED} ", 1) if cmd.startswith("sed ") else cmd
    cmd = cmd.replace("python -m pytest", f"'{sys.executable}' -m pytest -p no:cacheprovider")
    cmd = cmd.replace("black ", f"'{sys.executable}' -m black ", 1) if cmd.startswith("black ") else cmd
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTEST_DISABLE_PLUGIN_AUTOLOAD="1")
    return subprocess.run(cmd, shell=True, cwd=cwd, env=env, capture_output=True, text=True)


def seconds(text):
    return re.sub(r" in \d+\.\d+s", " in Xs", text)


class ScriptMatchesRealTools(unittest.TestCase):
    def test_each_step(self):
        self.assertIn("GNU sed", subprocess.run([GNU_SED, "--version"], capture_output=True, text=True).stdout,
                      "these commands are GNU sed (on macOS: brew install gnu-sed)")
        for scenario in SCENARIOS:
            for mode in ("off", "on"):
                with self.subTest(scenario=scenario["id"], mode=mode), tempfile.TemporaryDirectory() as root:
                    for name, text in scenario["files"].items():
                        Path(root, name).write_text(text)
                    path = Path(root, scenario["path"])
                    # the steps the demo really ran: a refused command never reaches the shell
                    for step, ran in zip(scenario[mode], demo.run(scenario, mode == "on")["steps"]):
                        if not step["cmd"] or ran["refusal"]:
                            continue
                        result = sh(step["cmd"], root)
                        self.assertEqual(path.read_text(), ran["file"], step["cmd"])
                        printed = seconds(result.stdout + result.stderr)
                        for line in seconds(step["out"]).splitlines():
                            self.assertIn(line, printed, step["cmd"])
                        if not step["out"]:
                            self.assertEqual(printed, "", step["cmd"])


class WhatTheEngineDid(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runs = {s["id"]: demo.scenario_data(s["id"]) for s in SCENARIOS}

    def test_off_ends_wrong_and_on_ends_right(self):
        for sid, data in self.runs.items():
            self.assertFalse(all(v["ok"] for v in data["off"]["verdict"]), sid)
            self.assertTrue(all(v["ok"] for v in data["on"]["verdict"]), sid)
            self.assertFalse(any(s["notice"] or s["refusal"] for s in data["off"]["steps"]), sid)

    def test_shifted_line_is_refused_once_then_accepted(self):
        steps = self.runs["shift"]["on"]["steps"]
        refused = [i for i, s in enumerate(steps) if s["refusal"]]
        self.assertEqual(len(refused), 1)
        self.assertIn("[STALE LINE NUMBERS]", steps[refused[0]]["refusal"])
        self.assertEqual(steps[refused[0]]["file"], steps[refused[0] - 1]["file"])  # it did not run
        self.assertIn("TIMEOUT = 60", steps[refused[0] + 1]["file"])

    def test_the_other_two_get_notices_and_no_refusal(self):
        for sid in ("twice", "format"):
            steps = self.runs[sid]["on"]["steps"]
            self.assertFalse(any(s["refusal"] for s in steps), sid)
            self.assertIn("[TAIL DIFF:", steps[1]["notice"], sid)

    def test_what_the_agent_is_said_to_know_matches_the_file(self):
        for sid, data in self.runs.items():
            for step in data["on"]["steps"]:
                if step["note"] == "Matches the file.":
                    self.assertEqual(step["holds"], step["file"], sid)


if __name__ == "__main__":
    unittest.main()
