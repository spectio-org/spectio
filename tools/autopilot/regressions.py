#!/usr/bin/env python3
"""Turn `REGRESSION <engine>/<pipeline>` lines (classify.py --append) into priority lots and one notification.

  python3 tests/pipelines/real/classify.py rows.json --append | python3 tools/autopilot/regressions.py [--dry-run]

For each regression: `.autopilot/queue.d/REGRESS-<slug>.yaml` (one lot, status proposed, priority high,
goal G3) and a brief under `$SPECTIO_BRIEFS/lots/regress-<slug>.md`. An existing lot file is left alone.
One macOS notification names the pipelines queued this time. `--dry-run` prints and writes nothing.
Needs pyyaml.
"""

from __future__ import annotations

import argparse
import datetime
import os
import re
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(os.environ.get("AUTOPILOT_ROOT") or Path(__file__).resolve().parents[2])
PROGRESS = "docs/progress/T1-corpus.md"


def parse(text: str) -> list[str]:
    """Pipeline keys of the REGRESSION lines, in order, without repeats."""
    keys = [m.group(1) for m in re.finditer(r"^REGRESSION (\S+)\s*$", text, re.M)]
    return list(dict.fromkeys(keys))


def slug(key: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", key.lower()).strip("-")


def brief_text(key: str, today: str) -> str:
    return f"""# Lot REGRESS-{slug(key)}: {key} was green and is not (regression, {today})

**Why.** G3: a green → red regression creates a priority lot. `classify.py --append` reported
`REGRESSION {key}`: that pipeline succeeded in the last collection that held it and does not now.

**Do.** Rerun that one pipeline through Spectio on the usual corpus setup (`tests/pipelines/real/`,
`needs: cluster`: run the login1 checks first). Classify the failure with `classify.py` (env, container,
spectio, pipeline, data). If the cause is Spectio's, fix it with a focused test; otherwise record it.

**Report.** Append one line to `{PROGRESS}`, the date last:
`Regression verdict {key}: <succeeded | failed class> on <YYYY-MM-DD>`.
"""


def lot_of(key: str, today: str) -> dict:
    s = slug(key)
    check = (
        f"awk -v d={today} 'index($0, \"Regression verdict {key}: \") == 1 {{ if ($NF >= d) ok = 1 }} "
        f"END {{ exit !ok }}' {PROGRESS}"
    )
    return {
        "lots": [
            {
                "id": f"REGRESS-{s}",
                "status": "proposed",
                "proposed_by": "regression",
                "priority": "high",
                "track": "T11",
                "goal": "G3",
                "brief": f"lots/regress-{s}.md",
                "route": "sonnet",
                "needs": ["cluster"],
                "exit_check": check,
                "max_usd": 3,
                "max_turns": 40,
                "writes": [PROGRESS],
            }
        ]
    }


def notify(message: str) -> None:
    msg = message.replace("\\", "\\\\").replace('"', '\\"')
    subprocess.run(
        ["osascript", "-e", f'display notification "{msg}" with title "Spectio autopilot"'],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=False,
    )


def run(text: str, root: Path, briefs: Path, dry_run: bool, today: str) -> list[str]:
    """Queue a lot per regression; returns the keys queued now (not those already queued)."""
    queued = []
    for key in parse(text):
        path = root / ".autopilot" / "queue.d" / f"REGRESS-{slug(key)}.yaml"
        if path.exists():
            print(f"exists  {path.name}")
            continue
        queued.append(key)
        if dry_run:
            print(f"would write {path}\n{yaml.safe_dump(lot_of(key, today), sort_keys=False)}")
            print(f"would write {briefs / 'lots' / f'regress-{slug(key)}.md'}")
            continue
        brief = briefs / "lots" / f"regress-{slug(key)}.md"
        brief.parent.mkdir(parents=True, exist_ok=True)
        brief.write_text(brief_text(key, today))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(yaml.safe_dump(lot_of(key, today), sort_keys=False))
        print(f"queued  {path.name}")
    if queued and not dry_run:
        notify("Regression (green to red): " + ", ".join(queued))
    return queued


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true", help="print what would be written, send nothing")
    args = ap.parse_args(argv)
    briefs = Path(os.environ.get("SPECTIO_BRIEFS") or ROOT.parent / "briefs")
    today = datetime.date.today().isoformat()
    run(sys.stdin.read(), ROOT, briefs, args.dry_run, today)
    return 0


if __name__ == "__main__":
    sys.exit(main())
