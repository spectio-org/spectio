"""The bare-`mem` note of `spectio check` (cli §7.2, inbox #238)."""

from pathlib import Path

import pytest

from spectio.check import check

SNAKEFILE = """\
rule bare:
    output: "a"
    resources:
        mem=50,
    shell: "touch {output}"

rule declared:
    output: "b"
    resources: mem=50, mem_mb=200
    shell: "touch {output}"
"""


def _pipeline(root: Path, snakefile: str = SNAKEFILE) -> Path:
    (root / "Snakefile").write_text(snakefile)
    return root


def _mem_notes(root: Path, engine_version: str | None) -> list[str]:
    report = check(root, engine_version=engine_version)
    return [n for n in report["notes"] if "bare `mem`" in n]


@pytest.mark.parametrize("version", ["9.17.0", "9.27.1", None])
def test_mem_warn_names_the_bare_rules(tmp_path: Path, version: str | None) -> None:
    [note] = _mem_notes(_pipeline(tmp_path), version)
    assert "bare (mem=50)" in note
    assert "declared" not in note
    assert "9.16.1" in note
    assert "MBG" not in note  # no unit evidence in this pipeline


@pytest.mark.parametrize("version", ["9.16.1", "8.30.0"])
def test_mem_warn_is_silent_before_9_17(tmp_path: Path, version: str) -> None:
    assert _mem_notes(_pipeline(tmp_path), version) == []


@pytest.mark.parametrize(
    "resources", ["mem=1024", "mem='50G'", "mem=lambda wc: 5", "mem_mb=50", "mem_gb=50"]
)
def test_mem_warn_is_silent_on_other_declarations(tmp_path: Path, resources: str) -> None:
    root = _pipeline(tmp_path, f"rule a:\n    resources: {resources}\n    shell: 'true'\n")
    assert _mem_notes(root, "9.27.1") == []


def test_mem_warn_quotes_the_shell_unit(tmp_path: Path) -> None:
    root = _pipeline(
        tmp_path,
        "rule sort:\n    resources: mem=64\n    shell:\n"
        '        """\n        samtools sort -m {resources.mem}G x\n        """\n',
    )
    [note] = _mem_notes(root, "9.27.1")
    assert "`{resources.mem}G` (Snakefile:5)" in note
    assert "MBG" in note


def test_mem_warn_quotes_the_cluster_file(tmp_path: Path) -> None:
    root = _pipeline(tmp_path)
    (root / "test").mkdir()
    (root / "test/cluster.json").write_text('{\n  "__default__": {"mem": "4G"}\n}\n')
    [note] = _mem_notes(root, "9.27.1")
    assert '`"mem": "4G"` (test/cluster.json:2)' in note
    assert "MBG" not in note
