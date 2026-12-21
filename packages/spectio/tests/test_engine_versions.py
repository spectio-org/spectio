"""Several installed Snakemake versions per compute: the model and the launch check's proposal."""

from pathlib import Path

import pytest
from pydantic import ValidationError

from spectio import envfile
from spectio.computes import COMPUTES, Compute, EngineVersions
from spectio.runner.engines import propose_engine_version

OFFERED = ["9.27.2", "9.16.1"]


def pipeline(root: Path, rule: str) -> Path:
    (root / "workflow/rules").mkdir(parents=True)
    (root / "workflow/Snakefile").write_text('include: "rules/a.smk"\n')
    (root / "workflow/rules/a.smk").write_text(rule)
    return root


@pytest.mark.parametrize(
    "rule, proposed",
    [
        ("from scripts.resources import Resources\n", "9.16.1"),
        ("rule a:\n    shell: 'true'\n", None),  # the installed one parses it
        ('min_version("9.28")\n', None),  # no offered version does
        ("# from scripts.resources import Resources\n", None),
    ],
)
def test_engine_version_proposal(tmp_path: Path, rule: str, proposed: str | None) -> None:
    root = pipeline(tmp_path, rule)
    assert propose_engine_version(root, "9.27.2", OFFERED) == proposed


def test_engine_version_proposal_honours_min_version(tmp_path: Path) -> None:
    root = pipeline(tmp_path, 'min_version("9.26.1")\n')
    assert propose_engine_version(root, "9.16.1", OFFERED) == "9.27.2"


def test_engine_version_commands_survive_the_computes_file() -> None:
    versions = EngineVersions(snakemake=["9.16.1"], snakemake_cmds={"9.16.1": "/v/bin/snakemake"})
    compute = Compute(name="smk", executor="local", engine_versions=versions)
    written = envfile.render(None, [compute], "computes")
    assert envfile._parse(COMPUTES, written).entries == (compute,)


@pytest.mark.parametrize(
    "versions, cmds",
    [
        (["9.16.1"], {"9.16.1": "snakemake"}),  # not a path
        (["9.16.1"], {"9.16.1": "/v/snakemake\nrm"}),
        ([], {"9.16.1": "/v/snakemake"}),  # not listed
    ],
)
def test_engine_version_command_is_refused(versions: list[str], cmds: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        EngineVersions(snakemake=versions, snakemake_cmds=cmds)
