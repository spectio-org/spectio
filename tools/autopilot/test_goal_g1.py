"""Tests of goal_g1.py (goal G1 measured from the autopilot journal)."""

from __future__ import annotations

import json
import pathlib
import sys
from datetime import datetime

sys.path.insert(0, str(pathlib.Path(__file__).parent))  # pytest runs with --import-mode=importlib
import goal_g1

JOURNAL = """\
# Autopilot journal
- 07:42 an old free-text line about lot things
- 2026-12-15 23:00 lot T1-A (sonnet): failed, cost $1.0; FAIL exit_check: x (y): done
- 2026-12-16 01:00 lot T1-A-LAND2 (sonnet): done, cost $0.5
- 2026-12-16 02:00 lot T2-B (refract): done, cost $0.25
- 2026-12-16 03:00 lot T3-C (refract→sonnet: vpn down): failed, cost $2; FAIL docs
- 2026-12-16 03:00 lot T3-C (refract→sonnet: vpn down): track T3 paused, cost $0; two failed lots
- 2026-12-16 04:00 lot T3-C-FIX (sonnet): done, cost $1e-1
- 2026-12-16 05:00 lot steer (opus): steer (nothing ready), cost $9
- 2026-12-16 05:00 lot verify (sonnet): done, cost $9
- 2026-12-18 02:00 lot T4-D (opus): blocked, cost $3
"""

SINCE = datetime(2026, 12, 16)
UNTIL = datetime(2026, 12, 18, 12)


def report():
    return goal_g1.measure(JOURNAL, SINCE, UNTIL)


def test_first_try_counts_suffixed_lots_as_retries_of_their_base():
    # T2-B passed first; T1-A failed before --since, T3-C failed, T4-D blocked.
    assert report()["first_try"] == {"done": 1, "total": 4, "share": 0.25}


def test_refract_share_ignores_the_sonnet_fallback():
    assert report()["refract_share"] == {"refract": 1, "total": 4, "share": 0.25}


def test_windows_count_done_lots_and_complete_empty_ones():
    windows = report()["windows"]
    assert [(w["start"], w["done"], w["partial"]) for w in windows["list"]] == [
        ("2026-12-16 00:00", 3, False),
        ("2026-12-17 00:00", 0, False),
        ("2026-12-18 00:00", 0, True),
    ]
    assert windows["zero"] == 1  # the running window is not a failure yet


def test_cost_per_model_leaves_out_steer_and_verify():
    assert report()["cost_usd"] == {"opus": 3.0, "refract": 0.25, "sonnet": 2.6}


def test_empty_range_has_no_shares():
    empty = goal_g1.measure(JOURNAL, datetime(2027, 1, 1), datetime(2027, 1, 1))
    assert empty["first_try"]["share"] is None
    assert empty["windows"] == {"list": [], "zero": 0}


def test_cli_prints_json_and_table(tmp_path, capsys):
    journal = tmp_path / "journal.md"
    journal.write_text(JOURNAL, encoding="utf-8")
    args = ["--journal", str(journal), "--since", "2026-12-16", "--until", "2026-12-16"]
    assert goal_g1.main([*args, "--json"]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["until"] == "2026-12-17 00:00"  # a bare --until date includes that day
    assert out["windows"]["list"][0]["done"] == 3
    assert goal_g1.main(args) == 0
    assert "first try" in capsys.readouterr().out
