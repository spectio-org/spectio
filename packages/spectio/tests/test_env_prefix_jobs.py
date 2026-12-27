"""The pre-build's cap stops every process of the pre-build before the engine starts.

Snakemake, head or job, builds what is missing with no lock, and removes an environment that
lacks its done flag (9.21.0, `workflow.py:1328-1339`, `deployment/conda.py:471-490`). A `conda`
left running by the cap therefore writes into the prefix the engine then builds again."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))  # importlib mode: tests are not on the path
from test_headscript import (  # the head script tests' fixture and stub engine
    bridges,  # noqa: F401
    run_head,
    snakemake_spec,
    stub_engine,
)

from spectio.runner import headscript

# The pre-build starts a `conda` that starts a worker which ignores SIGTERM, and never ends.
# The engine records which of the two still run when it starts.
STUB = """#!/bin/bash
case "$*" in
  *--conda-create-envs-only*)
    /bin/bash -c 'echo $$ > conda.pid
             /bin/bash -c "trap \\"\\" TERM; echo \\$\\$ > worker.pid; /bin/sleep 20; :"; :'
    exit 0;;
  *--list-rules*) exit 0;;
esac
for name in conda worker; do
  kill -0 "$(< $name.pid)" 2>/dev/null && echo "$name"
done > alive.out
exit 0
"""


def test_nothing_of_a_capped_prebuild_runs_beside_the_engine(
    home: Path,
    bridges: Path,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(headscript, "CONDA_PREBUILD_S", 3)
    spec = snakemake_spec(home, software_cache=home / "cache", software=["conda"])
    stub_engine(home / "bin", STUB)
    assert run_head(spec).returncode == 0
    assert (spec.engine_dir / "worker.pid").is_file()  # the pre-build got that far
    assert (spec.engine_dir / "alive.out").read_text() == ""
    log = (spec.launch_dir / ".spectio" / "head.out").read_text()
    assert "--conda-create-envs-only failed" in log and "no end after 3 s" in log
