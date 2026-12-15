"""Inspect's `inputs` (next-wave inputs K, 2026-12-08): the main input and its kind, the
alternatives of a `oneOf`, the genome preset, the references and the output, from the schema, the
effective defaults and the catalog entry's descriptor; and `_sheet_paths` needs `format: file-path`
(nanoseq's `protocol` has a `schema` key, survey §3.1)."""

import json
import shutil
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from spectio.catalog import parse_descriptor
from spectio_server.api import inputs
from spectio_server.api import workflows as wf

from .test_inspect_inputs import DATA, inspected

SEED = DATA / "catalog" / "mosaicatcher.inputs.yaml"


def group(name: str, props: dict[str, Any], **more: Any) -> dict[str, Any]:
    return {"$defs": {name: {"properties": props, **more}}}


def test_a_schema_key_without_file_path_is_no_sheet(tmp_path: Path) -> None:
    schema = group(
        "input_output_options",
        {
            "input": {"type": "string", "format": "file-path", "schema": "assets/in.json"},
            "protocol": {"type": "string", "format": "sample-type", "schema": "assets/p.json"},
        },
    )
    assert wf._sheet_paths(schema, "nextflow", tmp_path) == {"input": "assets/in.json"}


def test_nf_core_sheet_outdir_genome_and_references() -> None:
    schema = group(
        "input_output_options",
        {
            "input": {
                "type": "string",
                "format": "file-path",
                "schema": "assets/schema_input.json",
                "exists": True,
                "pattern": "^\\S+\\.csv$",
            },
            "outdir": {"type": "string", "format": "directory-path"},
        },
        required=["input", "outdir"],
    )
    schema["$defs"]["reference_genome_options"] = {
        "title": "Reference genome options",
        "properties": {
            "genome": {"type": "string"},
            "fasta": {"type": "string", "format": "file-path"},
            "star_index": {"type": "string", "format": "path"},
            "igenomes_ignore": {"type": "boolean"},
        },
    }
    genomes = {"genomes": {"value": {"GRCh38": {"fasta": "x"}, "GRCm39": {}}, "source": "config"}}
    found = inputs.detect(schema, "nextflow", genomes, {"input": {"type": "array"}})
    assert found["main"] == [
        {
            "key": "input",
            "kind": "sheet",
            "required": True,
            "exists": True,
            "pattern": "^\\S+\\.csv$",
            "label": None,
        }
    ]
    assert found["genome"] == {"key": "genome", "choices": ["GRCh38", "GRCm39"]}
    assert found["references"] == ["fasta", "star_index"]
    assert (found["outdir"], found["output"], found["alternatives"]) == ("outdir", "outdir", [])
    assert found["references_title"] == "Reference genome options"  # the group's own title
    # no `params.genomes` in the resolved config: the pipeline declares no preset, so none is
    # offered; `genome` stays a setting (Thomas, 2026-12-08)
    assert inputs.detect(schema, "nextflow", {}, {})["genome"] is None


def test_reference_like_inputs_are_not_omics_specific() -> None:
    """An imaging or ML pipeline: a "Models" group's file parameters are its reference data,
    titled as the pipeline titles them; a pipeline with none has no References card; a group
    named for something else is not reference data."""
    schema = group(
        "input_output_options",
        {"input": {"type": "string", "format": "directory-path"}},
    )
    schema["$defs"]["segmentation_models"] = {
        "title": "Models",
        "properties": {
            "model": {"type": "string", "format": "file-path", "pattern": "^\\S+\\.pt$"},
            "threshold": {"type": "number"},
        },
    }
    schema["$defs"]["imaging_options"] = {
        "properties": {"mask": {"type": "string", "format": "file-path"}},
    }
    found = inputs.detect(schema, "nextflow", {}, {})
    assert (found["references"], found["references_title"], found["genome"]) == (
        ["model"],
        "Models",
        None,
    )
    plain = group("input_output_options", {"input": {"type": "string", "format": "file-path"}})
    found = inputs.detect(plain, "nextflow", {}, {})
    assert (found["references"], found["references_title"], found["genome"]) == ([], None, None)


def test_a_preset_any_pipeline_declares() -> None:
    """`<p>` with a map `<p>s` in the resolved config is a preset, whatever its name."""
    schema = group("atlas_options", {"atlas": {"type": "string"}})
    found = inputs.detect(schema, "nextflow", {"atlass": {"value": {"allen": {}}}}, {})
    assert found["genome"] == {"key": "atlas", "choices": ["allen"]}


def test_one_of_two_inputs_is_two_branches() -> None:
    schema = {
        **group(
            "input_output_options",
            {
                "input": {"type": "string", "format": "file-path", "schema": "assets/s.json"},
                "input_fasta": {"type": "string", "format": "file-path"},
                "outdir": {"type": "string", "format": "directory-path"},
            },
        ),
        "oneOf": [{"required": ["input"]}, {"required": ["input_fasta"]}],
    }
    found = inputs.detect(schema, "nextflow", {}, {"input": {"items": {"type": "object"}}})
    assert found["alternatives"] == [["input"], ["input_fasta"]]
    assert [(m["key"], m["kind"], m["exists"]) for m in found["main"]] == [
        ("input", "sheet", False),
        ("input_fasta", "file", False),
    ]


def test_ids_glob_and_folder_kinds() -> None:
    ids = {"type": "string", "format": "file-path", "schema": "assets/ids.json"}
    assert inputs.kind_of(ids, {"items": {"type": "string"}}) == "ids"
    assert inputs.kind_of({"format": "file-path-pattern"}, None) == "glob"
    assert inputs.kind_of({"format": "directory-path"}, None) == "folder"
    assert inputs.kind_of({"type": "string"}, None, "data/*_{1,2}.fq") == "glob"
    # a legacy pipeline with no schema: `reads` holds a glob in its config
    legacy = {"reads": {"value": "data/ggal/*_{1,2}.fq", "source": "config"}}
    assert inputs.detect(None, "nextflow", legacy, {})["main"][0]["kind"] == "glob"


def test_snakemake_tables_pep_and_working_directory() -> None:
    sheets = {"samples": {"type": "object"}, "units": {"type": "object"}}
    found = inputs.detect({"properties": {"samples": {}, "units": {}}}, "snakemake", {}, sheets)
    assert [(m["key"], m["kind"]) for m in found["main"]] == [
        ("samples", "table"),
        ("units", "table"),
    ]
    assert (found["output"], found["outdir"]) == ("workdir", None)
    pep = {"pepfile": {"value": "config/pep/config.yaml", "source": "config"}}
    assert inputs.detect(None, "snakemake", pep, {})["main"][0]["kind"] == "pep"


def test_the_descriptor_speaks_where_no_schema_does() -> None:
    descriptor = parse_descriptor(SEED.read_text())
    defaults = {
        "references_data": {"value": {"hg38": {}, "hg19": {}, "T2T": {}}, "source": "config"}
    }
    found = inputs.detect(None, "snakemake", defaults, {}, descriptor)
    assert [(m["key"], m["kind"], m["label"]) for m in found["main"]] == [
        ("data_location", "folder", "Data folder")
    ]
    assert found["genome"] == {"key": "reference", "choices": ["hg38", "hg19", "T2T"]}
    assert (found["output"], found["samples_key"], found["source"]) == (
        "data_folder",
        "samples_to_process",
        "descriptor",
    )
    assert found["mode"]["key"] == "ashleys_pipeline" and found["first"][0] == "window"
    assert found["convention"] == "{sample}/{mode}/{cell}.*" and len(found["checks"]) == 1
    # the pipeline makes each .bai itself (index_input_bam), so the BAM mode declares none
    assert [c["index"] for c in found["mode"]["choices"]] == [None, None]


def test_inspect_answers_inputs_and_reads_the_catalog_descriptor(
    authed_client: TestClient, tmp_path: Path
) -> None:
    body = inspected(authed_client, DATA / "nfcore_like")
    assert body["inputs"]["main"][0]["key"] == "input" and body["inputs"]["outdir"] == "outdir"
    root = tmp_path / "mc"
    (root / "workflow").mkdir(parents=True)
    (root / "workflow" / "Snakefile").write_text('configfile: "config/config.yaml"\n')
    (root / "config").mkdir()
    (root / "config" / "config.yaml").write_text(
        "data_location: ''\nreference: hg38\nreferences_data:\n  hg38: {}\n  mm10: {}\n"
    )
    entry = {"name": "mc", "engine": "snakemake", "location": str(root), "inputs": SEED.read_text()}
    made = authed_client.post("/api/v1/catalog", json=entry)
    assert made.status_code == 201, made.text
    params = {"location": str(root), "catalog": "mc"}
    found = authed_client.get("/api/v1/workflows:inspect", params=params).json()["inputs"]
    assert found["main"][0]["key"] == "data_location" and found["genome"]["choices"] == [
        "hg38",
        "mm10",
    ]
    # another location, or no such entry: no descriptor, never a refusal
    other = shutil.copytree(root, tmp_path / "other")
    params = {"location": str(other), "catalog": "mc"}
    assert (
        authed_client.get("/api/v1/workflows:inspect", params=params).json()["inputs"]["source"]
        != "descriptor"
    )
    params = {"location": str(root), "catalog": "nope"}
    assert authed_client.get("/api/v1/workflows:inspect", params=params).status_code == 200


def test_a_bad_descriptor_is_refused_when_saved(authed_client: TestClient) -> None:
    entry = {"name": "bad", "engine": "snakemake", "location": "/srv/x", "inputs": "main: x\n"}
    found = authed_client.post("/api/v1/catalog", json=entry)
    assert found.status_code == 422 and "inputs.kind" in json.dumps(found.json())
