import datetime
import json
import os
import re
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))
import scratch_clean as s  # noqa: E402

DAY = datetime.date(2026, 12, 28)
A, B, C, D = (c * 32 + "_" for c in "abcd")
RUNS = {k: "run_01" + k * 24 for k in "GRXBC"}  # green, red, unknown, no exit file, cancelled


@pytest.fixture
def root(tmp_path, monkeypatch):
    root = os.path.realpath(str(tmp_path / "spectio-t1"))
    monkeypatch.setattr(s, "ROOT", re.compile(re.escape(root)))
    for k, envs in {"G": [A], "R": [A, B], "X": [C]}.items():
        d = f"{root}/runs/{RUNS[k]}"
        os.makedirs(d + "/launch/.spectio"), os.makedirs(d + "/work/x")
        with open(d + "/launch/.spectio/head.out", "w") as f:
            f.writelines(f"Environment created (location: ../software-cache/conda/{e})\n" for e in envs)
        open(d + "/launch/.spectio/head.exit", "w").close()
    for e in (A, B, C, D):
        os.makedirs(f"{root}/software-cache/conda/{e}/conda-meta")
        open(f"{root}/software-cache/conda/{e}.env_setup_done", "w").close()
    return root


M = {"runs": {RUNS["G"]: "good", RUNS["R"]: "bad"}, "green": ["good"], "keep": []}


def left(root):
    return sorted(e for e in os.listdir(root + "/software-cache/conda") if e.endswith("_"))


def test_only_the_red_pipelines_own_environment_goes(root):
    assert s.clean(root, M, True, DAY) == 0
    assert left(root) == [A, C, D]  # shared with a green, of an unknown run, named by nobody
    assert not os.path.exists(f"{root}/software-cache/conda/{B}.env_setup_done")
    assert not os.path.exists(f"{root}/runs/{RUNS['R']}/work") and os.path.exists(f"{root}/runs/{RUNS['X']}/work")
    assert os.path.exists(f"{root}/runs/{RUNS['R']}/launch/.spectio/head.out")
    assert any(f.startswith("env-packages-") for f in os.listdir(root))


def test_without_apply_nothing_goes(root):
    s.clean(root, M, False, DAY)
    assert left(root) == [A, B, C, D] and os.path.exists(f"{root}/runs/{RUNS['R']}/work")


def test_a_kept_pipeline_keeps_its_environment(root):
    s.clean(root, dict(M, keep=["bad"]), True, DAY)
    assert B in left(root)


def start(root, run_id, age_h):
    os.makedirs(f"{root}/runs/{run_id}/launch/.spectio"), os.makedirs(f"{root}/runs/{run_id}/work")
    out = f"{root}/runs/{run_id}/launch/.spectio/head.out"
    open(out, "w").close()
    os.utime(out, (time.time() - age_h * 3600,) * 2)


def test_a_live_run_protects_every_environment(root):
    start(root, RUNS["B"], 1)
    s.clean(root, M, True, DAY)
    assert left(root) == [A, B, C, D] and os.path.exists(f"{root}/runs/{RUNS['B']}/work")


def test_an_old_or_recorded_run_without_exit_file_does_not_block(root):
    start(root, RUNS["B"], 100), start(root, RUNS["C"], 1)
    s.clean(root, dict(M, runs=dict(M["runs"], **{RUNS["C"]: "bad"})), True, DAY)
    assert left(root) == [A, C, D] and os.path.exists(f"{root}/runs/{RUNS['B']}/work")


def test_a_run_that_failed_before_its_start_does_not_block(root):
    os.makedirs(f"{root}/runs/run_01MAWHXNEKVP2BQG0QZ37RB2GM/.spectio")  # 2026-12-27, no launch folder
    assert not s.live(f"{root}/runs/run_01MAWHXNEKVP2BQG0QZ37RB2GM", {})


@pytest.mark.parametrize(("location", "goes"), [("x/bad.git", True), ("x/Good.git", False), ("", False), (None, False)])
def test_an_unrecorded_run_is_known_by_its_own_record(root, location, goes):
    os.makedirs(f"{root}/runs/{RUNS['X']}/.spectio")
    with open(f"{root}/runs/{RUNS['X']}/.spectio/run.json", "w") as f:
        json.dump({"workflow": {"location": location}}, f)
    s.clean(root, M, True, DAY)
    assert (C not in left(root)) == goes


def test_free_greens_spares_planned_pipelines_and_modules(root):
    s.clean(root, dict(M, free_greens=True, keep=["bad"]), True, DAY)
    assert left(root) == [A, B, C, D]  # A is shared with a planned pipeline
    d = f"{root}/r25/runs/{RUNS['B']}/launch/.spectio"
    os.makedirs(d)
    with open(d + "/head.out", "w") as f:
        f.write(f"software-cache/conda/{B}\n")
    s.clean(root, dict(M, free_greens=True), True, DAY)
    assert left(root) == [B, C, D]


def test_the_run_id_gives_the_start():
    assert datetime.date.fromtimestamp(s.started("run_01MAWEPDKP46VBRRPM8Q8FEJ3W")) == datetime.date(2026, 12, 27)


def test_a_link_stops_everything(root, tmp_path):
    os.makedirs(tmp_path / "mine"), os.rename(f"{root}/runs/{RUNS['R']}/work", f"{root}/old")
    os.symlink(tmp_path / "mine", f"{root}/runs/{RUNS['R']}/work")
    with pytest.raises(SystemExit):
        s.clean(root, M, True, DAY)
    assert left(root) == [A, B, C, D] and os.path.exists(f"{root}/runs/{RUNS['G']}/work")


def test_other_folders_and_late_dates_are_refused(root, tmp_path):
    for args in ((str(tmp_path), M, True, DAY), (root, M, True, datetime.date(2027, 1, 13))):
        with pytest.raises(SystemExit):
            s.clean(*args)
    assert not s.re.compile(r"/scratch/[a-z0-9_]+/spectio-[A-Za-z0-9_-]+").fullmatch("/scratch/me")
