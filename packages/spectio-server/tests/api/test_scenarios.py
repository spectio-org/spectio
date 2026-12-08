"""A Snakemake pipeline's test scenarios, read from its CI (api §5.6, note of 2026-12-08).

The CI files under `tests/data/scenarios/` are copied from three snakemake-workflows pipelines
on 2026-12-08, each with its repository, commit and blob in its first two lines; the line
numbers in `source` count those two lines."""

import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from spectio_server.api import scenarios
from spectio_server.api.scenarios import MAX_SCENARIOS, scenarios_of, software_of

from .test_launch import INSPECT

DATA = Path(__file__).resolve().parents[1] / "data" / "scenarios"


def pipeline(tmp_path: Path, ci: dict[str, str], *dirs: str, files: tuple[str, ...] = ()) -> Path:
    """A Snakemake pipeline with `ci` (name: fixture file) as its `.github/workflows`, and the
    directories and files its scenarios name."""
    root = tmp_path / "smk"
    (root / "workflow").mkdir(parents=True)
    (root / "workflow" / "Snakefile").write_text("rule all:\n    input: []\n")
    workflows = root / ".github" / "workflows"
    workflows.mkdir(parents=True)
    for name, fixture in ci.items():
        shutil.copy(DATA / fixture, workflows / name)
    for d in dirs:
        (root / d).mkdir(parents=True, exist_ok=True)
    for f in files:
        (root / f).parent.mkdir(parents=True, exist_ok=True)
        (root / f).write_text("a: 1\n")
    return root


def test_rna_seq_star_deseq2_matrix(tmp_path: Path) -> None:
    """Three matrix cases, each named by the job's `name: test ${{ matrix.case.name }}`; the
    lint step and the report step do not run the workflow and are left out."""
    root = pipeline(
        tmp_path,
        {"main.yml": "rna-seq-star-deseq2.main.yml"},
        files=tuple(f".test/config_{c}/config.yaml" for c in ("basic", "complex", "sra")),
    )
    found = scenarios_of(root)
    assert [s["name"] for s in found] == [
        "test basic model, no batch_effects",
        "test multiple variables_of_interest, include batch_effects",
        "test sra file download, no batch_effects",
    ]
    first = found[0]
    assert first == {
        "name": "test basic model, no batch_effects",
        "workdir": ".test",
        "main_script": None,  # workflow/Snakefile, Spectio's own default
        "params_file": ".test/config_basic/config.yaml",
        "workflow_profile": None,
        "targets": [],
        "source": ".github/workflows/main.yml:94",  # the `run workflow` step
    }


def test_dna_seq_varlociraptor(tmp_path: Path) -> None:
    """`directory: .` with a Snakefile under `.test`; a dry run left out; a target with a `:`
    breaks the path rule, so its case is left out whole; the giab benchmark's file targets."""
    configs = (
        "config-simple/config.yaml",
        "config-target-regions/config.yaml",
        "config-target-regions/config_multiple_beds.yaml",
        "config-no-candidate-filtering/config.yaml",
        "config_primers/config.yaml",
        "config-sra/config.yaml",
        "config-giab/config.yaml",
    )
    root = pipeline(
        tmp_path,
        {
            "main.yml": "dna-seq-varlociraptor.main.yml",
            "benchmark-giab.yml": "dna-seq-varlociraptor.benchmark-giab.yml",
        },
        files=(".test/config-default-candidate-filter/Snakefile", *(f".test/{c}" for c in configs)),
    )
    found = {s["name"]: s for s in scenarios_of(root)}
    assert list(found) == [
        "Run workflow",  # benchmark-giab.yml sorts first
        "Check the candidate filter of the template config",
        "test local input",
        "test target regions",
        "test target regions, multiple BEDs",
        "test no candidate filtering",
        "test primers",
        "test sra download",
    ]
    giab = found["Run workflow"]
    assert giab["targets"] == [
        "results/final-calls/NA12878.present.fdr-controlled.vcf.gz",
        "results/final-calls/NA12878.annotated.bcf",
    ]
    assert giab["params_file"] == ".test/config-giab/config.yaml"
    assert giab["source"].startswith(".github/workflows/benchmark-giab.yml:")
    filt = found["Check the candidate filter of the template config"]
    assert filt["workdir"] is None  # `directory: .`
    assert filt["main_script"] == ".test/config-default-candidate-filter/Snakefile"
    assert filt["params_file"] is None


def test_rna_longseq_de_isoform_profile(tmp_path: Path) -> None:
    """`--workflow-profile .test/profile`; the profile's own `config.yaml` is not offered as a
    config file."""
    root = pipeline(
        tmp_path,
        {"main.yml": "rna-longseq-de-isoform.main.yml"},
        files=(".test/config-simple/config.yml", ".test/profile/config.yaml"),
    )
    (test,) = scenarios_of(root)
    assert test["name"] == "Test workflow"
    assert test["workflow_profile"] == ".test/profile"
    assert test["params_file"] == ".test/config-simple/config.yml"
    assert test["source"] == ".github/workflows/main.yml:55"


def test_config_files_no_step_names_are_offered(tmp_path: Path) -> None:
    root = pipeline(
        tmp_path,
        {"main.yml": "rna-longseq-de-isoform.main.yml"},
        files=(
            ".test/config-simple/config.yml",
            ".test/config-other/config.yaml",
            ".tests/integration/config_a.yaml",
            ".test/profile/config.yaml",
            ".test/data/notes.yaml",  # not a config*.y*ml name
        ),
    )
    scanned = [s for s in scenarios_of(root) if not s["source"].startswith(".github")]
    assert [(s["name"], s["workdir"], s["params_file"], s["source"]) for s in scanned] == [
        (
            "config-other",
            ".test",
            ".test/config-other/config.yaml",
            ".test/config-other/config.yaml",
        ),
        (
            "integration",
            ".tests",
            ".tests/integration/config_a.yaml",
            ".tests/integration/config_a.yaml",
        ),
    ]


def test_no_ci_scans_the_test_directory(tmp_path: Path) -> None:
    root = tmp_path / "smk"
    (root / "workflow").mkdir(parents=True)
    (root / "workflow" / "Snakefile").write_text("")
    (root / ".test" / "config").mkdir(parents=True)
    (root / ".test" / "config" / "config.yaml").write_text("a: 1\n")
    (found,) = scenarios_of(root)
    assert (found["name"], found["workdir"], found["params_file"]) == (
        "config",
        ".test",
        ".test/config/config.yaml",
    )


def ci_step(args: str, directory: str = ".test", snakefile: str = "workflow/Snakefile") -> str:
    return f"""jobs:
  t:
    steps:
      - name: one
        uses: snakemake/snakemake-github-action@v2
        with:
          directory: {directory}
          snakefile: {snakefile}
          args: "{args}"
"""


@pytest.mark.parametrize(
    ("args", "directory", "snakefile"),
    [
        ("--configfile ../outside/config.yaml", ".test", "workflow/Snakefile"),
        ("--configfile /etc/x.yaml", ".test", "workflow/Snakefile"),
        ("--workflow-profile ../outside", ".test", "workflow/Snakefile"),
        ("--configfile .test/config.yaml", "..", "workflow/Snakefile"),
        ("--configfile .test/config.yaml", ".test", "../outside/Snakefile"),
        ("--configfile .test/config.yaml", ".test", "/etc/passwd"),
        ("--configfile .test/linked/c.yaml", ".test", "workflow/Snakefile"),
        ("--configfile .test/config.yaml ${{ env.X }}", ".test", "workflow/Snakefile"),
        ("--configfile .test/config.yaml --some-new-flag value", ".test", "workflow/Snakefile"),
        ("--configfile .test/config.yaml .git/config", ".test", "workflow/Snakefile"),
        (
            "--configfile .test/config.yaml .test/config.yaml",
            ".test",
            "workflow/Snakefile",
        ),  # two files
        ("--configfile .test/config.yaml --dry-run", ".test", "workflow/Snakefile"),
        ("--configfile .test/config.yaml 'unclosed", ".test", "workflow/Snakefile"),
    ],
)
def test_a_step_that_breaks_a_rule_is_left_out(
    tmp_path: Path, args: str, directory: str, snakefile: str
) -> None:
    """Traversal, absolute paths, links, unknown expressions and unknown flags before a
    positional: the step is no scenario; only the scanned `.test/config.yaml` may remain."""
    root = pipeline(tmp_path, {}, files=(".test/config.yaml",))
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "config.yaml").write_text("a: 1\n")
    (root / ".test" / "linked").symlink_to(tmp_path / "outside")
    (root / ".github" / "workflows" / "main.yml").write_text(ci_step(args, directory, snakefile))
    assert [s["source"] for s in scenarios_of(root)] == [".test/config.yaml"]


def test_a_linked_ci_directory_is_not_read(tmp_path: Path) -> None:
    root = pipeline(tmp_path, {}, files=(".test/config.yaml",))
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    (elsewhere / "main.yml").write_text(ci_step("--configfile .test/config.yaml"))
    shutil.rmtree(root / ".github" / "workflows")
    (root / ".github" / "workflows").symlink_to(elsewhere)
    assert [s["source"] for s in scenarios_of(root)] == [".test/config.yaml"]


def test_size_caps(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A CI file past MAX_YAML is not read; at most MAX_SCENARIOS scenarios; a matrix past
    MAX_MATRIX combinations is not expanded."""
    root = pipeline(tmp_path, {}, files=tuple(f".test/c{i}/config.yaml" for i in range(30)))
    big = ci_step("--configfile .test/c0/config.yaml") + "#" * (256 * 1024)
    (root / ".github" / "workflows" / "big.yml").write_text(big)
    found = scenarios_of(root)
    assert len(found) == MAX_SCENARIOS
    assert all(not s["source"].startswith(".github") for s in found)
    matrix = """jobs:
  t:
    name: case ${{ matrix.a }} ${{ matrix.b }}
    strategy:
      matrix:
        a: [1, 2, 3, 4, 5, 6, 7, 8, 9]
        b: [1, 2, 3, 4, 5, 6, 7, 8]
    steps:
      - uses: snakemake/snakemake-github-action@v2
        with:
          snakefile: workflow/Snakefile
          args: "--configfile .test/c${{ matrix.a }}/config.yaml"
"""
    (root / ".github" / "workflows" / "big.yml").write_text(matrix)
    monkeypatch.setattr(scenarios, "MAX_SCENARIOS", 100)
    assert not [s for s in scenarios_of(root) if s["source"].startswith(".github")]
    small = matrix.replace("a: [1, 2, 3, 4, 5, 6, 7, 8, 9]", "a: [1, 2]").replace(
        "b: [1, 2, 3, 4, 5, 6, 7, 8]", "b: [x]"
    )
    (root / ".github" / "workflows" / "big.yml").write_text(small)
    named = [s["name"] for s in scenarios_of(root) if s["source"].startswith(".github")]
    assert named == ["case 1 x", "case 2 x"]


def test_yaml_aliases_are_not_read(tmp_path: Path) -> None:
    root = pipeline(tmp_path, {}, files=(".test/config.yaml",))
    text = ci_step("--configfile .test/config.yaml").replace("jobs:", "x: &a [1]\ny: *a\njobs:")
    (root / ".github" / "workflows" / "main.yml").write_text(text)
    assert [s["source"] for s in scenarios_of(root)] == [".test/config.yaml"]


def test_software_from_the_catalog_file(tmp_path: Path) -> None:
    """`usage.software-stack-deployment` of `.snakemake-workflow-catalog.yml` (the three
    pipelines' files, read 2026-12-08, say `conda: true`); `report` is no software."""
    root = pipeline(tmp_path, {})
    assert software_of(root) is None
    catalog = root / ".snakemake-workflow-catalog.yml"
    catalog.write_text(
        "usage:\n  software-stack-deployment:\n    conda: true \n    apptainer: false\n"
        "    apptainer+conda: true\n  report: true"
    )
    assert software_of(root) == ["conda", "apptainer+conda"]
    catalog.write_text("usage: [1]\n")
    assert software_of(root) is None


def test_inspect_answers_the_tests_and_the_software(
    authed_client: TestClient, tmp_path: Path
) -> None:
    root = pipeline(
        tmp_path,
        {"main.yml": "rna-longseq-de-isoform.main.yml"},
        files=(".test/config-simple/config.yml", ".test/profile/config.yaml"),
    )
    (root / ".snakemake-workflow-catalog.yml").write_text(
        "usage:\n  software-stack-deployment:\n    conda: true\n"
    )
    found = authed_client.get(INSPECT, params={"location": str(root)})
    assert found.status_code == 200, found.text
    body = found.json()
    assert [t["name"] for t in body["tests"]] == ["Test workflow"]
    assert body["software"] == ["conda"]
