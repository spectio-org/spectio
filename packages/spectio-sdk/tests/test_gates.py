"""The `gates` of `spectio.yml` (T12): what is accepted, and what is refused by name."""

from typing import Any

import pytest
from pydantic import ValidationError

from spectio_sdk.stages import SpectioFile, table_source


def a_file(**gate: Any) -> dict[str, Any]:
    check = {"id": "depth", "from": "table:multiqc/*.tsv#Sample:mean depth", "min": 10.0}
    return {
        "stages": [
            {"id": "qc", "name": "QC", "match": ["QC_*"], "gate": "qc_gate"},
            {"id": "align", "name": "Align", "match": ["ALIGN"]},
        ],
        "gates": {"qc_gate": {"title": "Read QC", "checks": [check], **gate}},
    }


def test_a_gate_is_read() -> None:
    found = SpectioFile.model_validate(a_file())
    (check,) = found.gates["qc_gate"].checks
    assert (check.min, check.max, check.severity) == (10.0, None, "block")
    assert table_source(check.source) == ("multiqc/*.tsv", "Sample", "mean depth")


def test_a_file_without_gates_reads_as_before() -> None:
    found = SpectioFile.model_validate({"stages": [{"id": "a", "name": "A", "match": ["A"]}]})
    assert found.gates == {} and found.stages[0].gate is None


@pytest.mark.parametrize(
    ("check", "said"),
    [
        ({"id": "c", "from": "table:a#k:v"}, "needs `min`"),
        ({"id": "c", "from": "table:a#k:v", "min": 2.0, "max": 1.0}, "above"),
        ({"id": "c", "from": "multiqc:star.x", "min": 1.0}, "must read table:"),
        ({"id": "c", "from": "table:/etc/x#k:v", "min": 1.0}, "stays under"),
        ({"id": "c", "from": "table:../x#k:v", "min": 1.0}, "stays under"),
        ({"id": "c", "from": "table:a#k:v", "min": float("nan")}, "finite"),
    ],
)
def test_a_bad_check_is_refused(check: dict[str, Any], said: str) -> None:
    with pytest.raises(ValidationError, match=said):
        SpectioFile.model_validate(a_file(checks=[check]))


def test_a_gate_and_its_stage_name_each_other() -> None:
    orphan = a_file()
    del orphan["stages"][0]["gate"]
    unknown = {**a_file(), "gates": {}}
    twice = a_file()
    twice["stages"][1]["gate"] = "qc_gate"
    for bad in (orphan, unknown, twice):
        with pytest.raises(ValidationError, match="gate"):
            SpectioFile.model_validate(bad)


def test_delete_temp_is_for_snakemake_with_gates() -> None:
    stage = {"id": "qc", "name": "QC", "match": ["qc"], "gate": "g"}
    gated = {"stages": [stage], "gates": {"g": {"title": "Good?"}}, "delete_temp": True}
    assert SpectioFile.model_validate(gated).delete_temp
    with pytest.raises(ValueError, match="Snakemake only"):
        SpectioFile.model_validate({**gated, "workflow": {"name": "x", "engine": "nextflow"}})
    with pytest.raises(ValueError, match="pipeline with gates"):
        SpectioFile.model_validate({"stages": [{**stage, "gate": None}], "delete_temp": True})
