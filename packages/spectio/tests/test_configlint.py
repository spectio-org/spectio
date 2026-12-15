"""Format and lint of an engine's config text (api §5.14; the contract's "Format and lint"):
the Snakemake profile checks against the stack fact sheet, the Nextflow runner's mapping of
`nextflow lint -o json` and `nextflow config` into diagnostics, the re-format of both, and one
run of the real Nextflow when the binary is there (`SPECTIO_NEXTFLOW`, or on the PATH)."""

import json
import subprocess
from pathlib import Path
from typing import Any

import pytest
import yaml

from spectio import configlint

PROFILE = """\
executor: slurm
jobs: 50
set-resources:
  star_align:
    mem_mb: 61440
    slurm_partition: htc
"""
ONE_LINE = "process { withName:'A' { memory = 1.GB } }\n"
SPIKE = Path(__file__).resolve().parents[3] / "spikes" / "engine-stack" / "smk-stack.json"


def done(status: int = 0, stdout: str = "", stderr: str = "") -> subprocess.CompletedProcess[str]:
    return subprocess.CompletedProcess([], status, stdout, stderr)


def report(
    errors: list[dict[str, Any]] | None = None, warnings: list[dict[str, Any]] | None = None
) -> str:
    return json.dumps({"errors": errors or [], "warnings": warnings or []})


def fake(lint_json: str, config_out: str = "", rewrite: str | None = None) -> configlint.Runner:
    """A `nextflow` that answers `lint_json` to the lint call (rewriting the file with
    `rewrite` when `-format` asks) and `config_out` to `nextflow config`."""

    def run(args: list[str]) -> subprocess.CompletedProcess[str]:
        if args[1] == "lint":
            if rewrite is not None:
                Path(args[-1]).write_text(rewrite, encoding="utf-8")
            return done(stdout=lint_json)
        return done(stdout=config_out)

    return run


def no_binary(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("SPECTIO_NEXTFLOW", raising=False)
    monkeypatch.setattr("spectio.configlint.shutil.which", lambda _: None)


# --- The fact sheet --------------------------------------------------------------------------


def test_the_sheet_is_the_spikes_copy() -> None:
    """`spectio/data/smk-stack.json` is the spike's sheet, copied verbatim."""
    if not SPIKE.exists():  # a wheel has the copy only
        pytest.skip("the spikes directory is not here")
    assert json.loads(SPIKE.read_text(encoding="utf-8")) == configlint._stack()


# --- Snakemake: the checks -------------------------------------------------------------------


def test_an_unknown_profile_key_is_an_error() -> None:
    found = configlint.lint("snakemake", "executor: slurm\nnot-a-real-key: 5\n")
    assert [(d.line, d.col, d.severity) for d in found] == [(2, 1, "error")]
    assert "not-a-real-key" in found[0].message and "exits 2" in found[0].message


def test_a_misspelt_resource_is_a_warning() -> None:
    """`slurm_partion` is a valid resource to Snakemake, and silently no `-p`: a warning that
    names the pinned plugin (spike §1.5)."""
    text = 'set-resources:\n  a:\n    mem_mb: 100\n    slurm_partion: "oops"\n'
    found = configlint.lint("snakemake", text)
    assert [(d.line, d.col, d.severity) for d in found] == [(4, 5, "warning")]
    assert "slurm_partion" in found[0].message
    assert "unknown to snakemake-executor-plugin-slurm 2.8.0" in found[0].message


def test_known_keys_and_resources_pass() -> None:
    assert configlint.lint("snakemake", PROFILE) == []
    listing = 'default-resources: ["mem_mb=1000", "tmpdir=/scratch/$USER"]\n'
    assert configlint.lint("snakemake", listing) == []


def test_a_default_resource_word_is_checked() -> None:
    text = 'default-resources:\n  - "mem_mb=1000"\n  - "slurm_partion=htc"\n'
    found = configlint.lint("snakemake", text)
    assert [(d.line, d.severity) for d in found] == [(3, "warning")]


def test_broken_yaml_is_an_error() -> None:
    found = configlint.lint("snakemake", "executor: [slurm\n")
    assert [d.severity for d in found] == ["error"]
    assert found[0].line >= 1


def test_a_profile_is_a_mapping() -> None:
    found = configlint.lint("snakemake", "- executor\n- slurm\n")
    assert [d.severity for d in found] == ["error"]
    assert "mapping" in found[0].message


def test_an_empty_profile_says_nothing() -> None:
    assert configlint.lint("snakemake", "") == []
    assert configlint.format("snakemake", "") == ("", [])


# --- Snakemake: the format -------------------------------------------------------------------


def test_format_reindents_and_keeps_comments() -> None:
    """A round trip: the YAML comes back with 2-space indentation, the same values, and its
    comments (Thomas, 2026-12-02: format must respect the user's text)."""
    text = "# the profile of star_align\n" + PROFILE.replace("  ", "    ")
    emitted, found = configlint.format("snakemake", text)
    assert "  star_align:\n    mem_mb: 61440\n    slurm_partition: htc\n" in emitted
    assert emitted.startswith("# the profile of star_align\n")
    assert yaml.safe_load(emitted) == yaml.safe_load(text)
    assert found == []


def test_format_leaves_a_text_with_an_error() -> None:
    text = "executor: slurm\nnot-a-real-key: 5\n"
    assert configlint.format("snakemake", text) == (text, configlint.lint("snakemake", text))


# --- Nextflow: the checks, with a fake runner ------------------------------------------------


def test_lint_maps_the_json_errors(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SPECTIO_NEXTFLOW", "/fake/nextflow")
    text = "process {\n  queue = 1\n}\n"
    lint_json = report(
        errors=[{"filename": "x.config", "startLine": 2, "startColumn": 3, "message": "boom"}],
        warnings=[{"filename": "x.config", "startLine": 3, "startColumn": 1, "message": "careful"}],
    )
    found = configlint.lint("nextflow", text, nextflow=fake(lint_json))
    assert [(d.line, d.col, d.end_col, d.severity, d.message) for d in found] == [
        (2, 3, 12, "error", "boom"),
        (3, 1, 2, "warning", "careful"),
    ]


def test_lint_maps_the_unrecognized_options(monkeypatch: pytest.MonkeyPatch) -> None:
    """`WARN: Unrecognized config option 'process.memroy'` is a warning on the line that names
    its last segment (spike §2.2)."""
    monkeypatch.setenv("SPECTIO_NEXTFLOW", "/fake/nextflow")
    said = "WARN: Unrecognized config option 'process.memroy'\nprocess {\n   memroy = '4 GB'\n}\n"
    text = "process {\n  memroy = 4.GB\n}\n"
    found = configlint.lint("nextflow", text, nextflow=fake(report(), said))
    assert [(d.line, d.col, d.severity) for d in found] == [(2, 3, "warning")]
    assert found[0].message == "Unrecognized config option 'process.memroy'"


def test_lint_reports_a_nextflow_that_died(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SPECTIO_NEXTFLOW", "/fake/nextflow")
    found = configlint.lint("nextflow", "a = 1\n", nextflow=fake(""))  # no JSON at all
    assert [d.severity for d in found] == ["error"]
    assert "nextflow lint failed" in found[0].message


def test_format_keeps_a_text_with_an_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SPECTIO_NEXTFLOW", "/fake/nextflow")
    text = "process { memory = }\n"
    runner = fake(report(errors=[{"startLine": 1, "startColumn": 20, "message": "bad syntax"}]))
    assert configlint.format("nextflow", text, nextflow=runner) == (
        text,
        configlint.lint("nextflow", text, nextflow=runner),
    )


def test_format_answers_the_file_nextflow_wrote(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SPECTIO_NEXTFLOW", "/fake/nextflow")
    rewritten = "process {\n    withName: A {\n        memory = 1.GB\n    }\n}\n"
    runner = fake(report(), rewrite=rewritten)
    emitted, found = configlint.format("nextflow", ONE_LINE, nextflow=runner)
    assert emitted == rewritten and found == []


def test_no_nextflow_is_nextflow_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    no_binary(monkeypatch)
    for call in (configlint.lint, configlint.format):
        with pytest.raises(configlint.NextflowMissing):
            call("nextflow", ONE_LINE)


# --- Nextflow: the real binary ---------------------------------------------------------------


@pytest.mark.skipif(
    configlint.nextflow_binary() is None, reason="no nextflow (set SPECTIO_NEXTFLOW, or its PATH)"
)
def test_the_real_nextflow_warns_and_formats() -> None:
    """The pinned Nextflow: `memroy` is an unrecognized option, not a lint error, and `-format`
    puts a one-line process on its lines (spike §2.1, §2.2)."""
    found = configlint.lint("nextflow", "process {\n  memroy = 4.GB\n}\n")
    assert [(d.line, d.severity) for d in found] == [(2, "warning")]
    assert "Unrecognized config option 'process.memroy'" in found[0].message
    emitted, diagnostics = configlint.format("nextflow", ONE_LINE)
    assert diagnostics == []
    assert "withName: A {" in emitted
    assert len(emitted.splitlines()) > 3  # one setting per line, re-indented
