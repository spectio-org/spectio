"""A `oneOf`/`anyOf` of `required` choices counts as one `required` miss (api §5.12): nf-core/
demultiplex asks `input` or its `flowcell_*` trio, and its test profile sets `input`, so a launch
was refused with "not valid under any of the given schemas" while a source was not read."""

from typing import Any

import pytest

from spectio_server.api.problems import Invalid
from spectio_server.api.runs_write import _check_params
from spectio_server.api.workflows import Found

CHOICES: dict[str, Any] = {  # the demultiplex shape: one name or a trio of them
    "type": "object",
    "properties": {
        "input": {"type": "string"},
        "flowcell_id": {"type": "string"},
        "flowcell_samplesheet": {"type": "string"},
        "flowcell_path": {"type": "string"},
    },
    "oneOf": [{"required": ["input"]}, {"required": ["flowcell_id", "flowcell_samplesheet"]}],
}
MESSAGE = "needs one of: input; or flowcell_id, flowcell_samplesheet"
NESTED = {  # a oneOf inside the other one, every miss a `required` one
    "type": "object",
    "oneOf": [
        {"required": ["input"]},
        {"anyOf": [{"required": ["other"]}, {"required": ["third"]}]},
    ],
}


def found(schema: dict[str, Any]) -> Found:
    return Found([], "nextflow", "demultiplex", None, [], schema, "nextflow_schema.json")


def test_oneof_required_is_a_warning() -> None:
    """A `oneOf` whose branches all miss a `required` name is a warning while a defaults source
    could not be read (complete=False), its message naming the choices."""
    warnings = _check_params(found(CHOICES), {}, complete=False)
    assert [w["field"] for w in warnings] == ["params"]
    assert warnings[0]["message"] == MESSAGE
    assert _check_params(found(NESTED), {}, complete=False)[0]["message"] == (
        "needs one of: input; or other or third"
    )


def test_oneof_required_complete_is_a_refusal() -> None:
    """With the sources complete the same miss is a `422`, the message naming the choices."""
    with pytest.raises(Invalid) as raised:
        _check_params(found(CHOICES), {}, complete=True)
    assert raised.value.errors == [{"field": "params", "message": MESSAGE}]


def test_oneof_with_a_type_error_inside_is_a_refusal() -> None:
    """A branch that fails on its type, not on a `required` name, keeps the refusal."""
    schema = {
        **CHOICES,
        "oneOf": [
            CHOICES["oneOf"][0],
            {**CHOICES["oneOf"][1], "properties": {"flowcell_id": {"type": "string"}}},
        ],
    }
    with pytest.raises(Invalid):
        _check_params(found(schema), {"flowcell_id": 3}, complete=False)


def test_oneof_where_more_than_one_matches_is_a_refusal() -> None:
    """A `oneOf` that more than one branch matches has no context: it stays a refusal."""
    with pytest.raises(Invalid):
        _check_params(
            found(CHOICES),
            {"input": "x", "flowcell_id": "y", "flowcell_samplesheet": "z"},
            complete=False,
        )
