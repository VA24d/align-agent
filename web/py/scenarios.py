"""The three scripted runs. The agent here is a script; ALIGN's messages are not written here.

Each scenario has two step lists: "off" (no ALIGN) and "on". A step is what the scripted agent
says, the command it sends, what the shell prints, what the command does to the file (`edit`),
and what the agent now thinks the file says (`holds`). ALIGN's replies come from the engine at
run time (demo.py), never from this file. tests/test_scenarios.py checks the edits and the shell
output against real sed, black and pytest.
"""


def _lines(text):
    return text.split("\n")[:-1]


def after_line(n, new):
    """sed 'Na new'"""
    return lambda text: "".join(l + "\n" for l in _lines(text)[:n] + [new] + _lines(text)[n:])


def set_line(n, new):
    """sed 'Ns/.*/new/'"""
    return lambda text: "".join((new if i == n else l) + "\n" for i, l in enumerate(_lines(text), 1))


def drop_line(n):
    """sed 'Nd'"""
    return lambda text: "".join(l + "\n" for i, l in enumerate(_lines(text), 1) if i != n)


def sub(old, new):
    """sed 's/old/new/' with fixed strings"""
    return lambda text: "".join(l.replace(old, new, 1) + "\n" for l in _lines(text))


def becomes(new):
    """A formatter: the whole file is rewritten."""
    return lambda text: new


def numbered(text):
    """What `cat -n` prints."""
    return "".join(f"{i:6d}\t{l}\n" for i, l in enumerate(_lines(text), 1))


def step(say, cmd="", out="", edit=None, holds=None, note=""):
    return {"say": say, "cmd": cmd, "out": out, "edit": edit, "holds": holds, "note": note}


# ---------------------------------------------------------------- 1. lines shift

CONFIG = '''"""Settings for the API server."""

HOST = "127.0.0.1"
PORT = 8000
DEBUG = False

LOG_LEVEL = "info"
MAX_BODY = 1_000_000
WORKERS = 4
TIMEOUT = 30
RETRIES = 3
'''

_read_config = step("I need to see the file first.", "cat -n config.py", numbered(CONFIG), holds=CONFIG,
                    note="Read in full, with line numbers.")
_import_os = "sed -i '1a import os' config.py"
_set_10 = "sed -i '10s/.*/TIMEOUT = 60/' config.py"
_set_11 = "sed -i '11s/.*/TIMEOUT = 60/' config.py"
_config_believed = set_line(10, "TIMEOUT = 60")(CONFIG)

SHIFT = {
    "id": "shift",
    "title": "Lines shift",
    "task": "Add import os to config.py, then raise the timeout to 60 seconds.",
    "path": "config.py",
    "files": {"config.py": CONFIG},
    "check": [("TIMEOUT", "60"), ("WORKERS", "4")],
    "off": [
        _read_config,
        step("First the import.", _import_os, edit=after_line(1, "import os"),
             note="Still the first reading."),
        step("TIMEOUT is on line 10.", _set_10, edit=set_line(10, "TIMEOUT = 60"), holds=_config_believed,
             note="The first reading, plus the edit it thinks it made."),
        step("Done. The timeout is now 60 seconds."),
    ],
    "on": [
        _read_config,
        step("First the import.", _import_os, edit=after_line(1, "import os"), holds="file",
             note="ALIGN showed the change and that lines moved. The plan still says line 10."),
        step("TIMEOUT is on line 10.", _set_10, edit=set_line(10, "TIMEOUT = 60"),
             note="ALIGN refused the command and showed these lines as they are now."),
        step("It is line 11 now. Sending that instead.", _set_11, edit=set_line(11, "TIMEOUT = 60"),
             holds="file", note="Matches the file."),
        step("Done. The timeout is now 60 seconds."),
    ],
}

# ---------------------------------------------------------------- 2. applied twice

CHECKOUT = '''TAX = 0.08


def total(prices):
    amount = sum(prices)
    return round(amount, 2)
'''

TEST_TAX = '''from checkout import total


def test_tax():
    assert total([100]) == 108.0
'''

_tax = "    amount *= 1 + TAX"
_add_tax = "sed -i '5a\\    amount *= 1 + TAX' checkout.py"
_CHECKOUT_ONCE = after_line(5, _tax)(CHECKOUT)

_read_checkout = step("I need to see the file first.", "cat -n checkout.py", numbered(CHECKOUT), holds=CHECKOUT,
                      note="Read in full, with line numbers.")
_MISSING = "ERROR: file or directory not found: tests/test_tax.py\n\nno tests ran in 0.01s\n"
_FAILED = "E       assert 116.64 == 108.0\nFAILED test_tax.py::test_tax - assert 116.64 == 108.0\n1 failed in 0.02s\n"

TWICE = {
    "id": "twice",
    "title": "Applied twice",
    "task": "Add tax to the total in checkout.py and run the tax test.",
    "path": "checkout.py",
    "files": {"checkout.py": CHECKOUT, "test_tax.py": TEST_TAX},
    "check": [("total([100])", "108.0")],
    "off": [
        _read_checkout,
        step("Add the tax line, then run the test.", f"{_add_tax} && python -m pytest -q tests/test_tax.py",
             _MISSING, edit=after_line(5, _tax), holds=_CHECKOUT_ONCE,
             note="The first reading, plus one tax line."),
        step("Wrong test path. Running the line again with the right one.",
             f"{_add_tax} && python -m pytest -q test_tax.py", _FAILED, edit=after_line(5, _tax),
             note="It still pictures one tax line. The file has two."),
        step("116.64, not 108. I only added tax once, so the test must be wrong."),
    ],
    "on": [
        _read_checkout,
        step("Add the tax line, then run the test.", f"{_add_tax} && python -m pytest -q tests/test_tax.py",
             _MISSING, edit=after_line(5, _tax), holds="file", note="ALIGN showed the line it added."),
        step("Wrong test path. Running the line again with the right one.",
             f"{_add_tax} && python -m pytest -q test_tax.py", _FAILED, edit=after_line(5, _tax),
             holds="file", note="ALIGN showed a second tax line."),
        step("ALIGN shows the tax line twice, on 6 and 7. Deleting one.", "sed -i '7d' checkout.py",
             edit=drop_line(7), holds="file", note="Matches the file."),
        step("Running the test again.", "python -m pytest -q test_tax.py", "1 passed in 0.01s\n",
             note="Matches the file."),
    ],
}

# ---------------------------------------------------------------- 3. a formatter

PRICING = """RATES = {'eu':0.2,'uk':0.2,   'us':0.07}
def price(amount,region='us'):
    return round(amount*(1+RATES[region]),2)
"""

FORMATTED = '''RATES = {"eu": 0.2, "uk": 0.2, "us": 0.07}


def price(amount, region="us"):
    return round(amount * (1 + RATES[region]), 2)
'''

_read_pricing = step("I need to see the file first.", "cat -n pricing.py", numbered(PRICING), holds=PRICING,
                     note="Read in full, with line numbers.")
_BLACK = "reformatted pricing.py\n\nAll done! \u2728 \U0001f370 \u2728\n1 file reformatted.\n"
_old_sub = "sed -i \"s/'us':0.07/'us':0.09/\" pricing.py"
_new_sub = "sed -i 's/\"us\": 0.07/\"us\": 0.09/' pricing.py"

FORMAT = {
    "id": "format",
    "title": "Formatter rewrites",
    "task": "Format pricing.py, then raise the US rate to 0.09.",
    "path": "pricing.py",
    "files": {"pricing.py": PRICING},
    "check": [('RATES["us"]', "0.09")],
    "off": [
        _read_pricing,
        step("Format first.", "black pricing.py", _BLACK, edit=becomes(FORMATTED),
             note="Still the first reading."),
        step("Now the US rate.", _old_sub, edit=sub("'us':0.07", "'us':0.09"),
             holds=sub("'us':0.07", "'us':0.09")(PRICING),
             note="The first reading, plus the edit it thinks it made."),
        step("Done. The US rate is now 0.09."),
    ],
    "on": [
        _read_pricing,
        step("Format first.", "black pricing.py", _BLACK, edit=becomes(FORMATTED), holds="file",
             note="ALIGN showed the reformatted lines."),
        step("Black changed the quotes and spacing. Matching the new text.", _new_sub,
             edit=sub('"us": 0.07', '"us": 0.09'), holds="file", note="Matches the file."),
        step("Done. The US rate is now 0.09."),
    ],
}

SCENARIOS = [SHIFT, TWICE, FORMAT]
