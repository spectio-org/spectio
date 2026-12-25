"""`GET /workflows:inspect` and `POST /runs` (P1 Task 17, Assumption 2; G5 of P2 §10.6)."""

import errno
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
import yaml
from fastapi.testclient import TestClient
from sqlalchemy import select

from spectio import gitfetch
from spectio.config import Settings
from spectio.runner import loop
from spectio.runner.engines import EngineInfo
from spectio.runner.loop import LaunchPayload
from spectio.runner.rundir import read_run_manifest, run_paths
from spectio.runner.types import HeadReport, LaunchSpec
from spectio_server import app as app_mod
from spectio_server import mounts
from spectio_server.api import workflows as wf
from spectio_server.serve import start_text
from spectio_server.sink import StoreSink
from spectio_server.store.schema import (
    launches,
    run_inputs,
    runner_commands,
    runs,
    workflow_versions,
    workflows,
)
from spectio_server.store.writer import Writer

from .conftest import ENGINE_VERSIONS, client_for, git, settled

DATA = Path(__file__).resolve().parents[1] / "data"
INSPECT = "/api/v1/workflows:inspect"
RUNS = "/api/v1/runs"
PROTOCOL_FLAGS = [
    "-c",
    "protocol.allow=never",
    "-c",
    "protocol.https.allow=always",
    "-c",
    "protocol.ssh.allow=always",
]


def fields(response: Any) -> list[str]:
    assert response.status_code == 422, response.text
    body = response.json()
    assert body["type"] == "/problems/validation-failed"
    assert response.headers["content-type"].startswith("application/problem+json")
    return [e["field"] for e in body["errors"]]


def launch(client: TestClient, location: str, engine: str, **body: Any) -> Any:
    workflow = {"location": location, "engine": engine}
    if "revision" in body:
        workflow["revision"] = body.pop("revision")
    return client.post(RUNS, json={"workflow": workflow, "params": {}, **body})


def prepared(client: TestClient, response: Any, timeout: float = 30.0) -> dict[str, Any]:
    """Api §5.16: the run the `202` answered, read again until its preparation is done — its
    body, in whatever state that left it (`queued`, or `failed` on a check)."""
    run_id = response.json()["id"]
    deadline = time.monotonic() + timeout
    while True:
        found = client.get(f"{RUNS}/{run_id}")
        assert found.status_code == 200, found.text
        run: dict[str, Any] = found.json()
        if run["state"] != "preparing":
            return run
        assert time.monotonic() < deadline, f"run {run_id} still preparing after {timeout} s"
        time.sleep(0.02)


def launch_settled(client: TestClient, location: str, engine: str, **body: Any) -> Any:
    return settled(client, launch(client, location, engine, **body))


def refused(client: TestClient, response: Any, field: str) -> dict[str, Any]:
    """Api §5.16: a check the preparation refused — the run `failed` with `input_check`, the
    message naming the field as the `422` did."""
    run = prepared(client, response)
    assert run["state"] == "failed", run
    assert run["failure"]["class"] == "input_check", run["failure"]
    assert field in run["failure"]["message"], run["failure"]
    return run


def table(writer: Writer, t: Any) -> list[Any]:
    return writer.submit(lambda c: list(c.execute(select(t)).all())).result()


def pipeline(tmp_path: Path, *files: str, schema: str | None = None, to: str = "") -> Path:
    """A pipeline directory with these entry files and, optionally, a schema file at `to`."""
    root = tmp_path / "pipeline"
    for name in files:
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text("\n")
    root.mkdir(exist_ok=True)
    if schema is not None:
        (root / to).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(DATA / schema, root / to)
    return root


class FakeGit:
    """Records each git argv; a clone or a checkout leaves a Nextflow pipeline behind."""

    def __init__(self) -> None:
        self.calls: list[list[str]] = []

    def __call__(self, argv: list[str]) -> Any:
        assert isinstance(argv, list)
        self.calls.append(argv)
        if "clone" in argv:
            target = Path(argv[-1])
            target.mkdir(parents=True)
            (target / "main.nf").write_text("\n")
        return subprocess.CompletedProcess(argv, 0, "", "")


@pytest.fixture
def fake_git(monkeypatch: pytest.MonkeyPatch) -> FakeGit:
    fake = FakeGit()
    monkeypatch.setattr(wf, "run_git", fake)
    return fake


# --- Inspect ---------------------------------------------------------------------------------


def test_inspect_detects_engines(authed_client: TestClient, synthetic: Path) -> None:
    nf = authed_client.get(INSPECT, params={"location": str(synthetic / "nextflow")})
    assert nf.status_code == 200, nf.text
    body = nf.json()
    assert body["engine"] == "nextflow"
    assert body["engine_files"] == ["main.nf"]
    # its nf-core-style schema, four groups (P3-parD)
    assert body["schema_source"] == "nextflow_schema.json"
    groups = [g["title"] for g in body["schema"]["$defs"].values()]
    assert groups == ["Input/output options", "Scenario", "Failure injection", "Resources"]
    assert (body["name"], body["version"]) == ("spectio/synthetic-scenarios", "0.1.0")
    assert {"local", "slurm", "test", "fail_demo"} <= set(body["profiles"])
    # FU-P3-83: how many log lines each task writes, in both schemas
    verbosity = body["schema"]["$defs"]["scenario_options"]["properties"]["verbosity"]
    assert (verbosity["enum"], verbosity["default"]) == (["quiet", "normal", "loud"], "normal")
    assert body["engine_version"] == ENGINE_VERSIONS["nextflow"]
    assert body["engine_versions"] == ENGINE_VERSIONS  # UX-G2-04: the other engine's too
    assert (body["location"], body["revision"]) == (str(synthetic / "nextflow"), None)

    smk = authed_client.get(INSPECT, params={"location": str(synthetic / "snakemake")}).json()
    assert smk["engine"] == "snakemake"
    assert smk["engine_files"] == ["workflow/Snakefile"]
    assert smk["profiles"] == ["fail_demo", "local", "slurm"]
    assert smk["version"] is None  # Snakemake declares none [to be validated]
    assert smk["schema_source"] == "config.schema.yaml"  # workflow/schemas/ (P3-parD)
    assert [g["title"] for g in smk["schema"]["$defs"].values()] == groups
    smk_verbosity = smk["schema"]["$defs"]["scenario_options"]["properties"]["verbosity"]
    assert (smk_verbosity["enum"], smk_verbosity["default"]) == (verbosity["enum"], "normal")
    assert smk["engine_version"] == ENGINE_VERSIONS["snakemake"]


@pytest.mark.parametrize(
    ("schema", "to", "source", "group"),
    [
        ("nf_schema_defs.json", "nextflow_schema.json", "nextflow_schema.json", "$defs"),
        ("nf_schema_definitions.json", "nextflow_schema.json", "nextflow_schema.json", None),
        ("smk_config.schema.yaml", "config.schema.yaml", "config.schema.yaml", None),
        (
            "smk_config.schema.yaml",
            "workflow/schemas/config.schema.yaml",
            "config.schema.yaml",
            None,
        ),
    ],
)
def test_inspect_reads_schemas(
    authed_client: TestClient,
    tmp_path: Path,
    schema: str,
    to: str,
    source: str,
    group: str | None,
) -> None:
    root = pipeline(tmp_path, "main.nf", schema=schema, to=to)
    body = authed_client.get(INSPECT, params={"location": str(root)}).json()
    assert body["schema_source"] == source
    raw = (DATA / schema).read_text()
    assert body["schema"] == (json.loads(raw) if schema.endswith(".json") else yaml.safe_load(raw))
    groups = body["schema"].get("$defs") or body["schema"].get("definitions")
    if schema.startswith("nf_"):  # $defs (2020-12) and definitions (draft 7): two groups each
        assert [g["title"] for g in groups.values()] == ["Input/output", "Options"]
    else:
        assert body["schema"]["properties"]["chunks"]["type"] == "integer"


def test_inspect_infers_types_from_config(authed_client: TestClient, tmp_path: Path) -> None:
    root = pipeline(tmp_path, "Snakefile", schema="smk_config.yaml", to="config/config.yaml")
    body = authed_client.get(INSPECT, params={"location": str(root)}).json()
    assert body["schema_source"] == "inferred"
    props = body["schema"]["properties"]
    assert {k: v.get("type") for k, v in props.items()} == {
        "outdir": "string",
        "chunks": "integer",
        "scale": "number",
        "dry": "boolean",
        "samples": "array",
        "resources": "object",
        "nothing": None,
    }
    assert props["chunks"]["default"] == 0


@pytest.mark.parametrize(
    "location",
    ["./relative/dir", "pipeline", "/nonexistent/spectio/pipeline", "/etc/hostname", ""],
)
def test_inspect_refuses_relative_or_missing(authed_client: TestClient, location: str) -> None:
    assert fields(authed_client.get(INSPECT, params={"location": location})) == ["location"]


def test_inspect_needs_a_location(authed_client: TestClient) -> None:
    assert fields(authed_client.get(INSPECT)) == ["location"]


def test_inspect_ambiguous_engine_no_guess(authed_client: TestClient, tmp_path: Path) -> None:
    both = pipeline(tmp_path, "main.nf", "workflow/Snakefile")
    body = authed_client.get(INSPECT, params={"location": str(both)}).json()
    assert body["engine"] is None and body["engine_version"] is None
    assert body["engine_files"] == ["main.nf", "workflow/Snakefile"]  # "both found"
    neither = tmp_path / "empty"
    neither.mkdir()
    body = authed_client.get(INSPECT, params={"location": str(neither)}).json()
    assert body["engine"] is None and body["engine_files"] == []  # "neither found"
    assert body["engine_versions"] == ENGINE_VERSIONS


# --- Launch ----------------------------------------------------------------------------------


def test_an_edited_samplesheet_goes_with_the_launch_command(
    authed_client: TestClient, synthetic: Path, settings: Settings, writer: Writer
) -> None:
    """next-wave T4: a sheet edited as a table is carried by the launch command; its parameter
    names `samplesheet.csv`, which the runner writes into the launch directory."""
    text = "sample,fastq_1\nS01,/data/S01_R1.fastq.gz\n"
    response = launch(
        authed_client, str(synthetic / "nextflow"), "nextflow", samplesheets={"input": text}
    )
    assert response.status_code == 202, response.text
    assert response.json()["params"] == {"input": "samplesheet.csv"}
    prepared(authed_client, response)
    (leased,) = StoreSink(writer, settings.runs_root).lease_commands()
    payload = LaunchPayload.model_validate(leased.payload)
    assert payload.params == {"input": "samplesheet.csv"}
    assert payload.samplesheets["input"].file == "samplesheet.csv"
    assert payload.samplesheets["input"].text == text
    # Copy to a new launch sends the edited sheet again (2026-12-08)
    run_id = response.json()["id"]
    template = authed_client.get(f"/api/v1/runs/{run_id}:launch-template").json()
    assert template["samplesheets"] == {"input": text}
    assert template["params"]["input"] == "samplesheet.csv"
    big = launch(
        authed_client,
        str(synthetic / "nextflow"),
        "nextflow",
        samplesheets={"input": "x" * (1048576 + 1)},
    )
    assert big.status_code == 413  # the 1 MiB body cap comes first (FU-P3-17)
    bad = launch(authed_client, str(synthetic / "nextflow"), "nextflow", samplesheets={"../x": "a"})
    assert bad.status_code == 422 and "samplesheets" in fields(bad)


def test_launch_creates_run_and_command(
    authed_client: TestClient, synthetic: Path, settings: Settings, writer: Writer
) -> None:
    location = str(synthetic / "nextflow")
    response = launch(authed_client, location, "nextflow", profiles=["local"], params={"chunks": 2})
    assert response.status_code == 202, response.text
    assert response.json()["state"] == "preparing"
    assert response.headers["location"] == f"/api/v1/runs/{response.json()['id']}"
    assert response.json()["name"] == f"nextflow-{response.json()['id'][-6:]}"
    # the pipeline's own name and version come with the version, from the preparation (§5.16)
    run = prepared(authed_client, response)
    assert run["state"] == "queued"
    assert run["name"] == f"spectio/synthetic-scenarios-{run['id'][-6:]}"
    assert run["workflow"] == {
        "engine": "nextflow",
        "engine_version": None,
        "location": location,
        "name": "spectio/synthetic-scenarios",
        "version": "0.1.0",
        "revision": None,
        "commit": None,
        "main_script": None,  # main.nf (#351)
    }
    # the `202` answer keeps the launch's own parts, which the run body leaves out (§5.16)
    assert response.json()["workflow"]["workdir"] is None  # T1 issue 1
    assert response.json()["workflow"]["params_file"] is None
    assert response.json()["workflow"]["workflow_profile"] is None  # a scenario (2026-12-08)
    assert response.json()["workflow"]["targets"] is None
    assert (run["profiles"], run["params"]) == (["local"], {"chunks": 2})

    (row,) = table(writer, runs)
    assert (row.id, row.state, row.origin) == (run["id"], "queued", "ui")
    paths = run_paths(settings.runs_root, run["id"])
    assert (row.launch_dir, row.work_dir) == (str(paths.launch_dir), str(paths.work_dir))
    manifest = read_run_manifest(paths.run_dir)  # written before the rows (Assumption 21)
    assert (manifest.name, manifest.workflow.location) == (run["name"], location)
    assert (manifest.params, manifest.profiles) == ({"chunks": 2}, ["local"])
    (inputs,) = table(writer, run_inputs)
    assert (inputs.kind, inputs.content) == ("params", {"chunks": 2})
    (workflow,) = table(writer, workflows)
    assert (workflow.source, workflow.location, workflow.engine) == ("local", location, "nextflow")
    assert len(table(writer, workflow_versions)) == 1
    (launch_row,) = table(writer, launches)
    (command,) = table(writer, runner_commands)
    assert (command.kind, command.state, command.launch_id) == ("launch", "pending", launch_row.id)

    (leased,) = StoreSink(writer, settings.runs_root).lease_commands()  # what the runner gets
    assert leased.launch.engine == "nextflow"
    local = {
        "name": "local",
        "label": "This machine",
        "executor": "local",
        "compute": "local",
        "execution_profile": "local",
        "software_auto": True,  # the built-in chooses no software (minikube, 2026-12-07)
    }
    assert LaunchPayload.model_validate(leased.payload) == LaunchPayload.model_validate(
        {"location": location, "profiles": ["local"], "params": {"chunks": 2}, "environment": local}
    )


def test_launch_validates_params(
    authed_client: TestClient, tmp_path: Path, settings: Settings, writer: Writer
) -> None:
    client = client_for(settings, writer)
    client.app.state.target_engine = lambda name, argv: (  # type: ignore[attr-defined]
        0,
        '{"params": {}}',
        "",
    )  # the sources read: a `required` error stays a refusal (api §5.12)
    root = pipeline(tmp_path, "main.nf", schema="nf_schema_defs.json", to="nextflow_schema.json")
    bad = {"outdir": "results", "chunks": "x"}
    response = launch(client, str(root), "nextflow", params=bad)
    # a check the preparation refused: `failed`, the message naming the field (api §5.16)
    assert refused(client, response, "params.chunks")["failure"]["message"].startswith(
        "params.chunks: "
    )
    # `outdir` is required but has a schema default: the effective params carry it (api §5.12),
    # so the empty form launches and params.json keeps only what the form sent
    ok = launch(client, str(root), "nextflow")
    assert ok.status_code == 202, ok.text
    assert prepared(client, ok)["params"] == {}
    ok = launch(client, str(root), "nextflow", params={"outdir": "out", "chunks": 3})
    assert ok.status_code == 202, ok.text
    assert prepared(client, ok)["state"] == "queued"


def test_launch_required_errors_name_their_own_field(
    authed_client: TestClient, tmp_path: Path
) -> None:
    """Api §5.12: the field of a `required` error is `params.<its own missing name>`, not the
    first missing one."""
    root = pipeline(tmp_path, "main.nf")
    (root / "nextflow_schema.json").write_text(
        json.dumps(
            {"$schema": "https://json-schema.org/draft/2020-12/schema", "required": ["a", "b", "c"]}
        )
    )
    response = launch(authed_client, str(root), "nextflow")
    run = prepared(authed_client, response)
    assert run["state"] == "failed" and run["failure"]["class"] == "input_check", run["failure"]
    message = run["failure"]["message"]
    assert "params.a: 'a' is a required property" in message
    assert "params.b: 'b' is a required property" in message
    assert "params.c: 'c' is a required property" in message


def test_launch_draft7_schema(authed_client: TestClient, tmp_path: Path) -> None:
    root = pipeline(
        tmp_path, "main.nf", schema="nf_schema_definitions.json", to="nextflow_schema.json"
    )
    bad = {"outdir": "results", "fail_mode": "maybe"}
    assert refused(
        authed_client, launch(authed_client, str(root), "nextflow", params=bad), "params.fail_mode"
    )


def test_launch_engine_file_missing_422(authed_client: TestClient, synthetic: Path) -> None:
    response = launch(authed_client, str(synthetic / "nextflow"), "snakemake")
    assert refused(authed_client, response, "workflow.engine")["failure"]["message"] == (
        "workflow.engine: no Snakefile or workflow/Snakefile in this pipeline: "
        "is it a snakemake one?"
    )


def test_launch_snakemake_accepted(
    authed_client: TestClient, synthetic: Path, writer: Writer
) -> None:
    """Accepted here; the runner fails it `launch_error` while the logger plugin (P1 Task 7) is
    not in the bridges directory: the wheel bundles it with P1 Task 21."""
    location = str(synthetic / "snakemake")
    response = launch(authed_client, location, "snakemake", profiles=["local"])
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"
    two = launch(authed_client, location, "snakemake", profiles=["local", "slurm"])
    assert fields(two) == ["profiles"]  # a Snakemake launch takes one profile
    (workflow,) = table(writer, workflows)
    assert workflow.engine == "snakemake"


def test_launch_one_engine_per_location(authed_client: TestClient, tmp_path: Path) -> None:
    both = str(pipeline(tmp_path, "main.nf", "Snakefile"))
    ok = launch(authed_client, both, "nextflow")
    assert ok.status_code == 202
    assert prepared(authed_client, ok)["state"] == "queued"
    assert fields(launch(authed_client, both, "snakemake")) == ["workflow.engine"]


# --- The paths the containers do not see (built 2026-11-25, api §5.2) ------------------------


def without_site_binds(monkeypatch: pytest.MonkeyPatch) -> None:
    """No site configuration and no binds in the environment of this test's host."""
    monkeypatch.delenv("APPTAINER_BIND", raising=False)
    monkeypatch.delenv("SINGULARITY_BIND", raising=False)
    monkeypatch.setattr(mounts, "CONFIG_FILES", ("/nonexistent/apptainer.conf",))


def test_launch_snakemake_refuses_paths_the_containers_do_not_see(
    authed_client: TestClient, synthetic: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    without_site_binds(monkeypatch)
    params = {f"reads{i}": f"/shared/scratch/{i}.fastq" for i in range(7)}
    response = launch(authed_client, str(synthetic / "snakemake"), "snakemake", params=params)
    run = refused(authed_client, response, "allow_unmounted")
    assert run["failure"]["message"] == (
        "allow_unmounted: May not be visible in the containers: /shared/scratch/0.fastq,"
        " /shared/scratch/1.fastq, /shared/scratch/2.fastq, /shared/scratch/3.fastq,"
        " /shared/scratch/4.fastq, and 2 more. Add -B /shared to the Apptainer options of"
        " compute local, or confirm to launch anyway."
    )


def test_launch_snakemake_refusal_echoes_only_plain_paths(
    authed_client: TestClient, synthetic: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A path with a space is counted but never echoed nor suggested (SEC-mounts-01); the
    refusal says only what it can echo safely."""
    without_site_binds(monkeypatch)
    params = {"reads0": "/shared/scratch/0.fastq", "odd": "/x --writable-tmpfs/y"}
    response = launch(authed_client, str(synthetic / "snakemake"), "snakemake", params=params)
    run = refused(authed_client, response, "allow_unmounted")
    assert run["failure"]["message"] == (
        "allow_unmounted: May not be visible in the containers: /shared/scratch/0.fastq,"
        " and 1 more. Add -B /shared to the Apptainer options of compute local,"
        " or confirm to launch anyway."
    )


def test_launch_snakemake_pipeline_dir_is_visible(
    authed_client: TestClient, synthetic: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Snakemake binds the pipeline's directory itself: a path under it is never refused."""
    without_site_binds(monkeypatch)
    pipeline = synthetic / "snakemake"
    params = {"ref": str(pipeline / "resources" / "ref.fa")}
    response = launch(authed_client, str(pipeline), "snakemake", params=params)
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"


def test_launch_snakemake_allow_unmounted_launches(
    authed_client: TestClient, synthetic: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    without_site_binds(monkeypatch)
    response = launch(
        authed_client,
        str(synthetic / "snakemake"),
        "snakemake",
        params={"reads0": "/shared/scratch/0.fastq"},
        allow_unmounted=True,
    )
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"


def test_launch_snakemake_with_a_profile_is_not_checked(
    authed_client: TestClient, synthetic: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    without_site_binds(monkeypatch)  # the profile owns the software: no check beside it
    response = launch(
        authed_client,
        str(synthetic / "snakemake"),
        "snakemake",
        params={"reads0": "/shared/scratch/0.fastq"},
        profiles=["local"],
    )
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"


def test_launch_nextflow_is_not_checked(
    authed_client: TestClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    without_site_binds(monkeypatch)  # Nextflow mounts its own paths
    root = pipeline(tmp_path, "main.nf")
    response = launch(
        authed_client, str(root), "nextflow", params={"reads0": "/shared/scratch/0.fastq"}
    )
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"


def mylab(client: TestClient, compute: dict[str, Any]) -> None:
    """A local compute `mylab` with `compute`'s fields, and the profile of the same name."""
    body = {"name": "mylab", "label": "My lab", "executor": "local", **compute}
    assert client.post("/api/v1/computes", json=body).status_code == 201
    profile = {"name": "mylab", "compute": "mylab", "software": compute.get("software")}
    profile = {k: v for k, v in profile.items() if v is not None}
    assert client.post("/api/v1/execution-profiles", json=profile).status_code == 201


def test_launch_snakemake_without_apptainer_is_not_checked(
    authed_client: TestClient, synthetic: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    without_site_binds(monkeypatch)
    mylab(authed_client, {"software": ["conda"]})
    response = launch(
        authed_client,
        str(synthetic / "snakemake"),
        "snakemake",
        params={"reads0": "/shared/scratch/0.fastq"},
        execution_profile="mylab",
    )
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"


def test_launch_snakemake_sees_the_environment_binds(
    authed_client: TestClient, synthetic: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    without_site_binds(monkeypatch)
    mylab(authed_client, {"apptainer_args": "--bind=/shared/scratch"})
    response = launch(
        authed_client,
        str(synthetic / "snakemake"),
        "snakemake",
        params={"reads0": "/shared/scratch/0.fastq"},
        execution_profile="mylab",
    )
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"


@pytest.mark.parametrize(
    "body",
    [
        {"profiles": ["a,b"]},
        {"profiles": ["-x"]},
        {"name": "x\ny"},
        {"name": ""},
        {"surprise": 1},
    ],
)
def test_launch_refuses_bad_fields(
    authed_client: TestClient, synthetic: Path, body: dict[str, Any]
) -> None:
    response = launch(authed_client, str(synthetic / "nextflow"), "nextflow", **body)
    (field,) = fields(response)
    assert field.split(".")[0] == next(iter(body))


def test_launch_refuses_unknown_engine(authed_client: TestClient, synthetic: Path) -> None:
    assert fields(launch(authed_client, str(synthetic / "nextflow"), "cwl")) == ["workflow.engine"]


@pytest.mark.parametrize("location", ["/srv/a\x00b", "/srv/a\nb", "/srv/\x1b[2Ja", "/srv/a\x7f"])
def test_location_control_characters_refused(
    authed_client: TestClient, fake_git: FakeGit, location: str
) -> None:
    """SEC-P3T09-R5-05: NUL and control characters never reach the runner."""
    assert fields(launch(authed_client, location, "nextflow")) == ["workflow.location"]
    assert fields(authed_client.get(INSPECT, params={"location": location})) == ["location"]
    assert fake_git.calls == []


# --- Git (G5) --------------------------------------------------------------------------------


@pytest.mark.parametrize(
    "url",
    [
        "file:///srv/git/pipeline.git",
        "ext::sh -c touch% /tmp/pwned",
        "git://github.com/nf-core/rnaseq",
        "./pipelines/rnaseq",
        "../rnaseq.git",
        "https://user:token@github.com/nf-core/rnaseq",
        "git@github.com:nf-core/rnaseq.git",
        "https://github.com/nf-core/../../etc",
    ],
)
def test_git_url_refused_schemes(authed_client: TestClient, fake_git: FakeGit, url: str) -> None:
    assert fields(launch(authed_client, url, "nextflow", revision="v1")) == ["workflow.location"]
    response = authed_client.get(INSPECT, params={"location": url, "revision": "v1"})
    assert fields(response) == ["location"]  # UX-G2-14: Load reaches inspect first
    assert fake_git.calls == []


def test_git_clone_argv(authed_client: TestClient, fake_git: FakeGit, settings: Settings) -> None:
    url = "https://gitlab.example.org/lab/sub/pipeline.git"
    response = authed_client.get(INSPECT, params={"location": url, "revision": "v2.1"})
    assert response.status_code == 200, response.text
    clone, submodules = fake_git.calls
    target = settings.data_dir / "pipelines" / "gitlab.example.org" / "lab" / "sub" / "pipeline"
    assert clone[0] == "git" and clone[1:7] == PROTOCOL_FLAGS
    assert clone[7:] == ["clone", "--depth", "1", "--branch", "v2.1", "--", url, clone[-1]]
    assert Path(clone[-1]).parent == target  # a temporary name, renamed to the revision
    assert (target / "v2.1" / "main.nf").is_file()
    # T1 issue 7: the submodules are updated in the temporary clone, before the rename
    assert submodules[: 1 + len(gitfetch.SUBMODULE_FLAGS)] == ["git", *gitfetch.SUBMODULE_FLAGS]
    assert submodules[submodules.index("-C") + 1] == clone[-1]
    # shallow: nf-core/test-datasets, a submodule of snakemake-workflows/chipseq, did not clone
    # whole within GIT_TIMEOUT_S (T1 round 7)
    assert submodules[-6:] == ["submodule", "update", "--init", "--depth", "1", "--recursive"]


def test_git_submodules_fetch_https_and_refuse_file(
    authed_client: TestClient, fake_git: FakeGit
) -> None:
    """T1 issue 7: a submodule's `git@github.com:` and `ssh://` URLs are fetched over https (a
    host without a key cannot fetch them), and `file://` is refused."""
    response = authed_client.get(
        INSPECT, params={"location": "https://github.com/lab/pipeline", "revision": "v1"}
    )
    assert response.status_code == 200, response.text
    (submodules,) = [c for c in fake_git.calls if "submodule" in c]
    flags = submodules[1 : 1 + len(gitfetch.SUBMODULE_FLAGS)]
    assert "protocol.file.allow=never" in flags
    assert "url.https://github.com/.insteadOf=git@github.com:" in flags
    assert "url.https://.insteadOf=ssh://" in flags


def test_git_submodule_refused_shallow_is_fetched_whole(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A host that will not serve one commit shallowly (no fetch by SHA) gets the plain update:
    the shallow attempt first, then the whole submodule (T1 round 7)."""
    calls: list[list[str]] = []

    def git(argv: list[str]) -> Any:
        calls.append(argv)
        if "clone" in argv:
            Path(argv[-1]).mkdir(parents=True)
            (Path(argv[-1]) / "main.nf").write_text("\n")
            return subprocess.CompletedProcess(argv, 0, "", "")
        if "--depth" in argv:
            return subprocess.CompletedProcess(argv, 128, "", "error: no such remote ref")
        return subprocess.CompletedProcess(argv, 0, "", "")

    monkeypatch.setattr(wf, "run_git", git)
    response = authed_client.get(
        INSPECT, params={"location": "https://github.com/lab/pipeline", "revision": "v1"}
    )
    assert response.status_code == 200, response.text
    shallow, whole = [c for c in calls if "submodule" in c]
    assert "--depth" in shallow and "--depth" not in whole
    assert whole[-4:] == ["submodule", "update", "--init", "--recursive"]


def test_git_submodule_failure_names_the_submodule(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """T1 issue 7: a submodule that cannot be fetched is a launch error that names it, never
    git's own text (its stderr can quote a URL)."""

    def git(argv: list[str]) -> Any:
        if "clone" in argv:
            Path(argv[-1]).mkdir(parents=True)
            (Path(argv[-1]) / "main.nf").write_text("\n")
            return subprocess.CompletedProcess(argv, 0, "", "")
        return subprocess.CompletedProcess(
            argv,
            128,
            "",
            "fatal: Unable to find current revision in submodule path '.tests'\n"
            "fatal: see https://example.org/secret",
        )

    monkeypatch.setattr(wf, "run_git", git)
    response = authed_client.get(
        INSPECT, params={"location": "https://github.com/lab/pipeline", "revision": "v1"}
    )
    assert fields(response) == ["location"]
    said = response.json()["errors"][0]["message"]
    assert "'.tests'" in said and "https://example.org/secret" not in said


def test_git_commit_is_fetched(
    authed_client: TestClient, fake_git: FakeGit, monkeypatch: pytest.MonkeyPatch
) -> None:
    sha = "0123456789abcdef0123456789abcdef01234567"
    url = "https://github.com/lab/pipeline"

    def fetch(argv: list[str]) -> Any:
        fake_git.calls.append(argv)
        if "init" in argv:
            Path(argv[-1]).mkdir()
        if "checkout" in argv:
            (Path(argv[argv.index("-C") + 1]) / "main.nf").write_text("\n")
        return subprocess.CompletedProcess(argv, 0, "", "")

    monkeypatch.setattr(wf, "run_git", fetch)
    response = authed_client.get(INSPECT, params={"location": url, "revision": sha})
    assert response.status_code == 200, response.text
    checkouts = [argv for argv in fake_git.calls if "submodule" not in argv]
    verbs = [next(a for a in argv[7:] if a in ("init", "fetch", "checkout")) for argv in checkouts]
    assert verbs == ["init", "fetch", "checkout"]
    assert checkouts[1][-3:] == ["--", url, sha]
    assert all(argv[1:7] == PROTOCOL_FLAGS for argv in checkouts)
    assert fake_git.calls[-1][-6:] == [
        "submodule",
        "update",
        "--init",
        "--depth",
        "1",
        "--recursive",
    ]


@pytest.mark.parametrize("revision", ["--upload-pack=touch /tmp/x", "-b", "a..b", "v1\n", None])
def test_git_revision_not_an_option(
    authed_client: TestClient, fake_git: FakeGit, revision: str | None
) -> None:
    url = "https://github.com/nf-core/rnaseq"
    body = {} if revision is None else {"revision": revision}
    assert fields(launch(authed_client, url, "nextflow", **body)) == ["workflow.revision"]
    params = {"location": url, **body}
    assert fields(authed_client.get(INSPECT, params=params)) == ["revision"]
    assert fake_git.calls == []


def test_git_short_name(authed_client: TestClient, fake_git: FakeGit, writer: Writer) -> None:
    body = authed_client.get(INSPECT, params={"location": "nf-core/rnaseq", "revision": "3.14.0"})
    assert body.status_code == 200, body.text
    assert body.json()["location"] == "https://github.com/nf-core/rnaseq"
    assert fake_git.calls[0][-2] == "https://github.com/nf-core/rnaseq"
    response = launch(authed_client, "nf-core/rnaseq", "nextflow", revision="3.14.0")
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"
    assert len([c for c in fake_git.calls if "clone" in c]) == 1  # fetched once per revision
    (workflow,) = table(writer, workflows)
    assert (workflow.source, workflow.location) == ("git", "https://github.com/nf-core/rnaseq")
    (version,) = table(writer, workflow_versions)
    assert version.revision == "3.14.0"


@pytest.mark.parametrize("kind", ["symlink", "file"])
def test_git_cache_not_a_directory_is_refused(
    authed_client: TestClient,
    fake_git: FakeGit,
    settings: Settings,
    tmp_path: Path,
    kind: str,
) -> None:
    """#352: a `pipelines` under data_dir that is a symlink, or a file, is a 422 naming the
    setting, never a bare 500; nothing is fetched."""
    cache = settings.data_dir / "pipelines"
    if kind == "symlink":
        (tmp_path / "elsewhere").mkdir()
        cache.symlink_to(tmp_path / "elsewhere")
    else:
        cache.write_text("not a directory\n")
    params = {"location": "https://github.com/lab/pipeline", "revision": "v1"}
    response = authed_client.get(INSPECT, params=params)
    assert fields(response) == ["location"]
    detail = response.json()["detail"]
    assert "data_dir" in detail and str(cache) in detail
    gone = launch(authed_client, params["location"], "nextflow", revision="v1")
    assert gone.status_code == 202
    # api §5.16: the fetch that cannot be stored is the preparation's launch error, naming the
    # setting as the inspect route's 422 does
    run = prepared(authed_client, gone)
    assert run["state"] == "failed" and run["failure"]["class"] == "launch_error", run["failure"]
    assert "data_dir" in run["failure"]["message"] and str(cache) in run["failure"]["message"]
    assert fake_git.calls == []


def test_git_cache_part_that_is_a_file_is_named(
    authed_client: TestClient, fake_git: FakeGit, settings: Settings
) -> None:
    cache = settings.data_dir / "pipelines"
    cache.mkdir(mode=0o700)
    (cache / "github.com").write_text("not a directory\n")
    params = {"location": "https://github.com/lab/pipeline", "revision": "v1"}
    detail = authed_client.get(INSPECT, params=params)
    assert fields(detail) == ["location"]
    assert str(cache / "github.com") in detail.json()["detail"]
    assert fake_git.calls == []


def test_git_cache_not_private_is_refused_without_the_runs_root_wording(
    authed_client: TestClient, fake_git: FakeGit, settings: Settings
) -> None:
    (settings.data_dir / "pipelines").mkdir(mode=0o755)
    (settings.data_dir / "pipelines").chmod(0o755)
    params = {"location": "https://github.com/lab/pipeline", "revision": "v1"}
    response = authed_client.get(INSPECT, params=params)
    assert fields(response) == ["location"]
    detail = response.json()["detail"]
    assert "not usable by you" in detail and "runs root" not in detail


@pytest.mark.parametrize("code", [errno.ENOSPC, errno.EROFS, errno.EIO])
def test_git_cache_other_os_errors_stay_server_errors(
    authed_client: TestClient, monkeypatch: pytest.MonkeyPatch, code: int
) -> None:
    def broken(*args: Any, **kwargs: Any) -> Any:
        raise OSError(code, os.strerror(code))

    monkeypatch.setattr(wf, "private_dir", broken)
    params = {"location": "https://github.com/lab/pipeline", "revision": "v1"}
    with pytest.raises(OSError, match=os.strerror(code)):
        authed_client.get(INSPECT, params=params)


def test_git_location_fetched_once(
    authed_client: TestClient,
    git_repo: Path,
    settings: Settings,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))  # this test alone
    calls: list[list[str]] = []
    real = wf.run_git

    def recorded(argv: list[str]) -> Any:
        assert isinstance(argv, list)  # an argument list, never a shell string
        calls.append(argv)
        return real(argv)

    monkeypatch.setattr(wf, "run_git", recorded)
    url = git_repo.as_uri()
    inspected = authed_client.get(INSPECT, params={"location": url, "revision": "v1.0"})
    assert inspected.status_code == 200, inspected.text
    assert (inspected.json()["engine"], inspected.json()["version"]) == ("nextflow", "1.0")
    response = launch(authed_client, url, "nextflow", revision="v1.0")
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"
    (clone,) = [c for c in calls if "clone" in c]  # fetched once per revision
    assert "protocol.file.allow=always" in clone and "file" in url
    updated = [c for c in calls if "submodule" in c][-1]
    assert updated[-6:] == ["submodule", "update", "--init", "--depth", "1", "--recursive"]
    cloned = settings.data_dir / "pipelines" / "local" / Path(*git_repo.parts[1:]) / "v1.0"
    assert (cloned / "main.nf").is_file()
    (command,) = table(writer, runner_commands)
    assert command.payload["location"] == str(cloned)  # the runner launches the clone
    run_id = response.json()["id"]
    manifest = read_run_manifest(run_paths(settings.runs_root, run_id).run_dir)
    assert (manifest.workflow.location, manifest.workflow.revision) == (url, "v1.0")


def test_git_fetch_failure_names_the_field(
    authed_client: TestClient, git_repo: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))
    url = git_repo.as_uri()
    response = authed_client.get(INSPECT, params={"location": url, "revision": "v9.9"})
    assert fields(response) == ["revision"]  # no such tag or branch
    gone = (git_repo.parent / "gone").as_uri()
    assert fields(authed_client.get(INSPECT, params={"location": gone, "revision": "v1"})) == [
        "location"
    ]


# --- Local-only mode (inbox #86) ------------------------------------------------------------


def test_api_absent_off_local(settings: Settings, writer: Writer, synthetic: Path) -> None:
    slurm = settings.model_copy(update={"executor": "slurm"})
    client = client_for(slurm, writer)
    response = client.get(INSPECT, params={"location": str(synthetic / "nextflow")})
    assert response.status_code == 404
    assert "spectio init --local" in response.json()["detail"]
    assert launch(client, str(synthetic / "nextflow"), "nextflow").status_code == 404
    assert table(writer, runs) == []


def test_api_absent_on_shared_host(
    settings: Settings, writer: Writer, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(app_mod, "shared_host", lambda: "sinfo on PATH")
    assert settings.executor == "local"
    client = client_for(settings, writer)
    response = client.get(INSPECT, params={"location": "/srv/pipeline"})
    assert response.status_code == 404
    assert "sinfo on PATH" in response.json()["detail"]
    assert "spectio init --local" in response.json()["detail"]
    no_api = client.app.state.no_api  # type: ignore[attr-defined]
    text = start_text(settings, "login1", "alice", no_api, "http://127.0.0.1:1/auth/link#t")
    assert "sinfo on PATH" in text and "spectio init --local" in text


class RecordingLauncher:
    """Starts nothing: records the spec the runner would hand to a launcher."""

    def __init__(self) -> None:
        self.specs: list[LaunchSpec] = []

    def submit(self, spec: LaunchSpec) -> str:
        self.specs.append(spec)
        return "1.1"

    def poll(self, ids: list[str]) -> dict[str, HeadReport]:
        return {i: HeadReport("running", i, None, None, False, None) for i in ids}

    def cancel(self, native_id: str, grace_s: int = 60) -> None: ...

    def adopt(self, launch: Any) -> HeadReport:
        raise AssertionError("nothing to adopt")

    def forget(self, ids: Any) -> None: ...


def test_launch_reaches_the_runner(
    authed_client: TestClient,
    synthetic: Path,
    settings: Settings,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The `launch` command the endpoint writes is one the runner loop starts (P1 Task 9)."""
    monkeypatch.setattr(loop, "check_engine", lambda engine, cmd: EngineInfo("nextflow", "26.10.4"))
    location = synthetic / "nextflow"
    response = launch(authed_client, str(location), "nextflow", profiles=["local"])
    assert response.status_code == 202, response.text
    assert prepared(authed_client, response)["state"] == "queued"
    launcher = RecordingLauncher()
    loop.RunnerLoop(StoreSink(writer, settings.runs_root), launcher, settings).tick()
    (spec,) = launcher.specs
    assert (spec.run_id, spec.location, spec.profiles) == (
        response.json()["id"],
        location,
        ["local"],
    )
    (row,) = table(writer, runs)
    assert row.state == "running"  # the head report of the started head


# --- Untrusted pipeline files (SEC-P3T17-03, SEC-P3T17-04) -----------------------------------


_N = (wf.MAX_FILE - 40) // 2


@pytest.mark.parametrize(
    "tail",
    [
        "'" + "\\'" * _N,
        '"' + '\\"' * _N + "\\",  # a lone final backslash defeated the `\\Z` alternative
        "profiles {\n" + "a" * (2 * _N) + "\n}",  # a long word rescanned from each character
    ],
    ids=["single-quotes", "trailing-backslash", "profiles-word"],
)
def test_inspect_unterminated_strings_linear(
    authed_client: TestClient, tmp_path: Path, tail: str
) -> None:
    """A 1 MiB nextflow.config built to make the tokenizer or the profiles scan quadratic."""
    root = pipeline(tmp_path, "main.nf")
    text = "manifest { name = 'x' }\n" + tail
    assert len(text) <= wf.MAX_FILE
    (root / "nextflow.config").write_text(text)
    started = time.monotonic()
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert time.monotonic() - started < 1, "the tokenizer is not linear"
    assert response.status_code == 200, response.text
    assert response.json()["name"] == "x"


@pytest.mark.parametrize("ref", ["file", "http://127.0.0.1:1/x"])
def test_launch_schema_remote_ref_not_fetched(
    authed_client: TestClient, tmp_path: Path, ref: str
) -> None:
    """A `$ref` in the pipeline's schema is never retrieved: no local file, no request."""
    secret = tmp_path / "secret.json"
    secret.write_text(json.dumps({"enum": ["TOP-SECRET-VALUE"]}))
    target = secret.as_uri() if ref == "file" else ref
    root = pipeline(tmp_path, "main.nf")
    schema = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {"x": {"$ref": target}},
    }
    (root / "nextflow_schema.json").write_text(json.dumps(schema))
    started = time.monotonic()
    response = launch(authed_client, str(root), "nextflow", params={"x": "a"})
    assert time.monotonic() - started < 5  # the `202` answers at once (api §5.16)
    run = refused(authed_client, response, "params")
    assert "TOP-SECRET-VALUE" not in run["failure"]["message"]


def test_inspect_symlink_out_of_tree_not_read(
    authed_client: TestClient,
    tmp_path: Path,
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A Git clone whose schema and config files are symlinks out of the tree: none of them is
    read, so none of the target's bytes reaches the response (SEC-P3T17-05)."""
    monkeypatch.setattr(wf, "GIT_SCHEMES", ("https", "ssh", "file"))
    secrets_dir = tmp_path / "elsewhere"
    secrets_dir.mkdir()
    token = secrets_dir / "hosts.json"
    token.write_text(json.dumps({"oauth_token": "gho_SECRET"}))
    (secrets_dir / "config.yaml").write_text("oauth_token: gho_SECRET\n")
    (secrets_dir / "nextflow.config").write_text("manifest { name = 'gho_SECRET' }\n")
    repo = tmp_path / "repos" / "lab" / "links"
    clone = settings.data_dir / "pipelines" / "local" / Path(*repo.parts[1:]) / "v1"

    def rel(target: Path, link: str) -> str:  # relative to where the link sits in the clone
        return os.path.relpath(target, (clone / link).parent)

    links = {
        "nextflow.config": rel(secrets_dir / "nextflow.config", "nextflow.config"),
        "nextflow_schema.json": str(token),  # absolute
        "config.schema.yaml": rel(token, "config.schema.yaml"),
        "workflow/schemas/config.schema.yaml": str(token),
        "config/config.yaml": rel(secrets_dir / "config.yaml", "config/config.yaml"),
    }
    repo.mkdir(parents=True)
    (repo / "main.nf").write_text("\n")
    for name, target in links.items():
        (repo / name).parent.mkdir(parents=True, exist_ok=True)
        (repo / name).symlink_to(target)
    git("init", "-q", "-b", "main", cwd=repo)
    git("add", ".", cwd=repo)
    git("commit", "-q", "-m", "links", cwd=repo)
    git("tag", "v1", cwd=repo)

    response = authed_client.get(INSPECT, params={"location": repo.as_uri(), "revision": "v1"})
    assert (clone / "config" / "config.yaml").read_text().startswith("oauth_token")  # it escapes
    assert "gho_SECRET" not in response.text
    assert response.status_code == 200, response.text  # the links count as absent
    assert response.json()["schema_source"] == "none"


def test_inspect_symlinked_directory_not_followed(
    authed_client: TestClient, tmp_path: Path
) -> None:
    """A `config` or `profiles` directory or an entry file that is a symlink out of the tree
    is not followed (SEC-P3T17-05, SEC-P3T17-08)."""
    outside = tmp_path / "outside"
    (outside / "secretproj").mkdir(parents=True)
    (outside / "secretproj" / "config.yaml").write_text("\n")
    (outside / "config.yaml").write_text("oauth_token: gho_SECRET\n")
    (outside / "main.nf").write_text("\n")
    root = pipeline(tmp_path, "Snakefile")
    (root / "config").symlink_to(outside)
    (root / "profiles").symlink_to(outside)
    (root / "main.nf").symlink_to(outside / "main.nf")
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["schema_source"] == "none"
    assert "gho_SECRET" not in response.text
    assert body["engine_files"] == ["Snakefile"] and body["profiles"] == []
    refused = launch(authed_client, str(root), "nextflow")
    # api §5.16: the entry file is checked by the preparation; a symlinked one is not read
    assert refused.status_code == 202
    run = prepared(authed_client, refused)
    assert run["state"] == "failed" and run["failure"]["class"] == "input_check", run["failure"]
    assert "workflow.engine" in run["failure"]["message"]


def test_inspect_symlinked_profile_not_listed(authed_client: TestClient, tmp_path: Path) -> None:
    """A profile directory or its config.yaml that is a symlink is not a profile."""
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "config.yaml").write_text("\n")
    root = pipeline(tmp_path, "Snakefile", "profiles/local/config.yaml")
    (root / "profiles" / "linked").symlink_to(outside)
    (root / "profiles" / "file").mkdir()
    (root / "profiles" / "file" / "config.yaml").symlink_to(outside / "config.yaml")
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 200, response.text
    assert response.json()["profiles"] == ["local"]


def _fake_checks(monkeypatch: pytest.MonkeyPatch, found: dict[str, str | None]) -> list[str]:
    checks: list[str] = []

    def check(engine: str, cmd: str | None = None) -> EngineInfo:
        checks.append(engine)
        version = found[engine]
        if version is None:
            raise OSError("not on PATH")
        return EngineInfo(f"/bin/{engine}", version)

    monkeypatch.setattr(wf, "check_engine", check)
    return checks


def test_engine_versions_are_checked_once_per_ttl_not_on_every_inspect(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """FU-P3-109: each check is a login shell (and a JVM for Nextflow), about a second or more
    per inspect; the versions are kept for `ttl_s`, then checked again (an engine upgrade shows)."""
    checks = _fake_checks(monkeypatch, {"nextflow": "26.10.4", "snakemake": "9.1.0"})
    now = [100.0]
    versions = wf.EngineVersions(settings, ttl_s=60, clock=lambda: now[0], spawn=lambda f: f())
    first = versions()
    assert versions() == first == {"nextflow": "26.10.4", "snakemake": "9.1.0"}
    assert sorted(checks) == ["nextflow", "snakemake"]
    now[0] += 61
    versions()
    assert sorted(checks) == ["nextflow", "nextflow", "snakemake", "snakemake"]


def test_stale_engine_versions_return_at_once_and_refresh_in_the_background(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """CR-P3FU109-01: a stale answer is returned as is; the check runs off the request thread,
    one refresh at a time. `warm` fills the answer at server start."""
    checks = _fake_checks(monkeypatch, {"nextflow": "26.10.4", "snakemake": "9.1.0"})
    now = [100.0]
    spawned: list[Callable[[], None]] = []
    versions = wf.EngineVersions(settings, ttl_s=60, clock=lambda: now[0], spawn=spawned.append)
    versions.warm()
    assert len(spawned) == 1 and checks == []
    spawned.pop()()  # the warm-up thread
    assert sorted(checks) == ["nextflow", "snakemake"]
    now[0] += 61
    checks.clear()
    assert versions() == {"nextflow": "26.10.4", "snakemake": "9.1.0"}  # the old answer
    assert versions() == {"nextflow": "26.10.4", "snakemake": "9.1.0"}
    assert checks == [] and len(spawned) == 1  # no check on this thread, one refresh only
    spawned.pop()()
    assert sorted(checks) == ["nextflow", "snakemake"]
    assert versions() == {"nextflow": "26.10.4", "snakemake": "9.1.0"} and spawned == []


def test_engine_version_check_never_holds_the_process_exit() -> None:
    """`spectio serve` stopped by SIGTERM while a check runs (a JVM or a login shell under load)
    exits at once: the checks run on daemon threads, which the interpreter does not join, where
    a ThreadPoolExecutor's workers held the exit until the check ended
    (`test_sigterm_stops_cleanly`, FU-P3-108c)."""
    script = (
        "import os, sys, time\n"
        "from spectio_server.api import workflows as wf\n"
        # one write a line: two threads' print() calls interleave (CR-161S8-04)
        "wf.EngineVersions._one = lambda self, e: (\n"
        "    os.write(1, (e + '\\n').encode()), time.sleep(60))\n"
        "wf.EngineVersions(None).warm()\n"
        "sys.stdin.readline()\n"  # the parent saw both checks start
    )
    proc = subprocess.Popen(
        [sys.executable, "-c", script], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    )
    try:
        assert proc.stdout is not None and proc.stdin is not None
        assert sorted(proc.stdout.readline().strip() for _ in range(2)) == ["nextflow", "snakemake"]
        proc.stdin.write("\n")
        proc.stdin.flush()
        assert proc.wait(10) == 0
    finally:
        proc.kill()
        proc.wait()


def test_a_failed_engine_check_is_kept_only_briefly(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """CR-P3FU109-03: an engine not found (a timeout, a module not loaded yet) is checked again
    after `failed_ttl_s`, not after the full `ttl_s`."""
    found: dict[str, str | None] = {"nextflow": None, "snakemake": "9.1.0"}
    checks = _fake_checks(monkeypatch, found)
    now = [100.0]
    versions = wf.EngineVersions(
        settings, ttl_s=300, failed_ttl_s=10, clock=lambda: now[0], spawn=lambda f: f()
    )
    assert versions() == {"nextflow": None, "snakemake": "9.1.0"}
    found["nextflow"] = "26.10.4"
    now[0] += 11
    versions()  # stale: the refresh runs (inline here)
    assert versions() == {"nextflow": "26.10.4", "snakemake": "9.1.0"}
    assert len(checks) == 4


def test_inspect_error_quotes_no_file_content(authed_client: TestClient, tmp_path: Path) -> None:
    """SEC-161S3-04: PyYAML's message quotes the failing line; the 422 does not."""
    root = tmp_path / "pipe"
    (root / "config").mkdir(parents=True)
    (root / "Snakefile").write_text("rule all:\n    input: []\n")
    (root / "config" / "config.yaml").write_text('token: "hunter2\n')
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 422 and "not JSON or YAML" in response.text
    assert "hunter2" not in response.text


@pytest.mark.parametrize(
    ("text", "said"),
    [
        ("a: !!timestamp foo\n", "a value this server does not read"),
        ("a: !!bool foo\n", "a value this server does not read"),
        ("a: !!int ''\n", "a value this server does not read"),
        ("a: !!float '_'\n", "a value this server does not read"),
        ('a: "\\ud800"\n', "a string escape that is not Unicode text"),
        (
            "a: !!int TOKEN-abc123\n",
            "not JSON or YAML this server reads",
        ),  # int()'s message quotes the value
    ],
)
def test_inspect_refuses_bad_values_with_a_422(
    authed_client: TestClient, tmp_path: Path, text: str, said: str
) -> None:
    """SEC-161S5-01, -02, -03: a bad explicit tag or a lone surrogate is a 422, never a 500,
    and a constructor's message, which quotes the file, is not shown."""
    root = tmp_path / "pipe"
    (root / "config").mkdir(parents=True)
    (root / "Snakefile").write_text("rule all:\n    input: []\n")
    (root / "config" / "config.yaml").write_text(text)
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 422 and said in response.text
    assert "TOKEN" not in response.text


def test_inspect_refuses_a_lone_surrogate_in_a_json_schema(
    authed_client: TestClient, tmp_path: Path
) -> None:
    """SEC-161S5-02: through JSON too, the response could not be encoded: a 422."""
    root = tmp_path / "pipe"
    root.mkdir()
    (root / "main.nf").write_text("workflow {}\n")
    (root / "nextflow_schema.json").write_text('{"title": "\\ud800"}')
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 422 and "not Unicode text" in response.text


def test_large_config_gives_no_form_but_launches(authed_client: TestClient, tmp_path: Path) -> None:
    """CR-161S5-01, CR-161S6-01, -02, CR-161S7-01, -02: a config.yaml over 256 KiB, over 1 MiB,
    not UTF-8 past 256 KiB, past the token budget or nested past 64 levels infers no form, as
    with no config, and the pipeline launches; a schema that large is still refused."""
    root = tmp_path / "pipe"
    (root / "config").mkdir(parents=True)
    (root / "Snakefile").write_text("rule all:\n    input: []\n")
    config = root / "config" / "config.yaml"
    deep = "".join("  " * i + f"k{i}:\n" for i in range(100)) + "  " * 100 + "1\n"
    for raw in (
        "".join(f"k{i}: {i}\n" for i in range(30000)).encode(),  # about 290 KiB
        b"# padding\n" * 120000,  # about 1.2 MiB
        b"\xff" * (300 * 1024),  # not UTF-8, checked for size first
        ("samples: [" + "1," * 100000 + "1]\n").encode(),  # 200 KiB, past the token budget
        deep.encode(),  # 100 levels
    ):
        config.write_bytes(raw)
        body = authed_client.get(INSPECT, params={"location": str(root)}).json()
        assert body["schema_source"] == "none" and body["engine"] == "snakemake"
        ok = launch(authed_client, str(root), "snakemake")
        assert ok.status_code == 202
        assert prepared(authed_client, ok)["state"] == "queued"
    (root / "config.schema.yaml").write_text("# padding\n" * 30000)
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 422
    assert "config.schema.yaml is larger than 262144 bytes" in response.text


@pytest.mark.parametrize("rel", ["config.schema.yaml", "workflow/schemas/config.schema.yaml"])
def test_empty_schema_is_no_schema(authed_client: TestClient, tmp_path: Path, rel: str) -> None:
    """A schema file with no content (kGWASflow's `## TODO` stub) declares no parameters: the
    pipeline is found and launches, as without the file."""
    root = tmp_path / "pipe"
    (root / rel).parent.mkdir(parents=True)
    (root / "Snakefile").write_text("rule all:\n    input: []\n")
    (root / rel).write_text("## TODO Update config.schema.yaml\n")
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 200
    assert response.json()["schema_source"] == "none"


@pytest.mark.parametrize("content", ["- a\n- b\n", "just text\n"])
def test_empty_schema_check_still_refuses_list_or_scalar(
    authed_client: TestClient, tmp_path: Path, content: str
) -> None:
    root = tmp_path / "pipe"
    root.mkdir()
    (root / "Snakefile").write_text("rule all:\n    input: []\n")
    (root / "config.schema.yaml").write_text(content)
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 422 and "config.schema.yaml is not a mapping" in response.text


def test_token_budget_bounds_deep_bursts(authed_client: TestClient, tmp_path: Path) -> None:
    """SEC-161S5-04: 63-deep flow bursts up to 256 KiB stop at the token budget, fast."""
    burst = "[" * 63 + "1" + "]" * 63
    root = tmp_path / "pipe"
    root.mkdir()
    (root / "Snakefile").write_text("rule all:\n    input: []\n")
    (root / "config.schema.yaml").write_text(f"- {burst}\n" * 1900)
    start = time.monotonic()
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert time.monotonic() - start < 4
    assert response.status_code == 422 and "more than 131072 YAML tokens" in response.text


@pytest.mark.parametrize(
    "rel", ["nextflow_schema.json", "config.schema.yaml", "workflow/schemas/config.schema.yaml"]
)
def test_deep_schema_is_a_422(authed_client: TestClient, tmp_path: Path, rel: str) -> None:
    """SEC-161S6-02: a schema nested past 64 levels is refused; the response encoder would
    fail on it, a 500. A config that deep infers no form (above)."""
    root = tmp_path / "pipe"
    (root / "workflow" / "schemas").mkdir(parents=True)
    if rel.endswith(".json"):
        (root / "main.nf").write_text("\n")
        text = '{"a":' * 300 + "1" + "}" * 300
    else:
        (root / "Snakefile").write_text("\n")
        text = "".join("  " * i + f"k{i}:\n" for i in range(300)) + "  " * 300 + "1\n"
    (root / rel).write_text(text)
    response = authed_client.get(INSPECT, params={"location": str(root)})
    assert response.status_code == 422, response.text
    assert "nested deeper than 64 levels" in response.text


# --- Config layers (api §5.14) ----------------------------------------------------------------

ENGINE_SETTINGS = "/api/v1/computes/local/engine-settings/nextflow"
RUN_SETTINGS = "/api/v1/catalog/rna/run-settings?compute=local"


def catalog_entry(client: TestClient, location: str) -> None:
    made = client.post(
        "/api/v1/catalog", json={"name": "rna", "engine": "nextflow", "location": location}
    )
    assert made.status_code == 201, made.text


def put_engine_settings(client: TestClient, body: dict[str, Any]) -> None:
    tag = client.get(ENGINE_SETTINGS).headers["etag"]
    made = client.put(ENGINE_SETTINGS, json=body, headers={"If-Match": tag})
    assert made.status_code == 200, made.text


def put_run_settings(client: TestClient, variants: list[dict[str, Any]]) -> None:
    tag = client.get(RUN_SETTINGS).headers["etag"]
    made = client.put(RUN_SETTINGS, json={"variants": variants}, headers={"If-Match": tag})
    assert made.status_code == 200, made.text


def snapshot(client: TestClient, run: Any) -> dict[str, Any]:
    run_id = run["id"] if isinstance(run, dict) else run.json()["id"]
    found = client.get(f"/api/v1/runs/{run_id}")
    assert found.status_code == 200, found.text
    environment: dict[str, Any] = found.json()["environment"]
    return environment


def test_launch_config_layers_in_the_snapshot(authed_client: TestClient, synthetic: Path) -> None:
    """api §5.14: the run's snapshot keeps every layer that exists, weakest first, with its
    text, file and hash; the engine settings' text and the run settings default variant apply,
    and layer 0 is the file Spectio generates today."""
    location = str(synthetic / "nextflow")
    catalog_entry(authed_client, location)
    engine_text = "process.memory = '10 GB'\n"
    put_engine_settings(authed_client, {"mode": "text", "text": engine_text})
    put_run_settings(
        authed_client,
        [
            {"name": "small", "text": "process.cpus = 2\n", "default": True},
            {"name": "big", "text": "process.cpus = 8\n"},
        ],
    )
    run = launch(authed_client, location, "nextflow", config_text="executor.queueSize = 5\n")
    assert run.status_code == 202, run.text
    layers = snapshot(authed_client, prepared(authed_client, run))["config_layers"]
    assert [layer["id"] for layer in layers] == [
        "0-spectio",
        "1-engine",
        "2-run-settings",
        "3-this-run",
    ]
    assert [layer["file"] for layer in layers] == [
        "0-spectio.config",
        "1-engine.config",
        "2-run-settings.config",
        "3-this-run.config",
    ]
    assert layers[1] == {
        "id": "1-engine",
        "file": "1-engine.config",
        "text": engine_text,
        "path": None,
        "sha": hashlib.sha256(engine_text.encode()).hexdigest(),
    }
    assert layers[2]["text"] == "process.cpus = 2\n"  # the default variant when none is named
    assert layers[3]["text"] == "executor.queueSize = 5\n"
    assert "process.executor = 'local'" in layers[0]["text"]
    assert layers[0]["sha"] == hashlib.sha256(layers[0]["text"].encode()).hexdigest()


def test_launch_run_settings_variant_named(authed_client: TestClient, synthetic: Path) -> None:
    """A named variant replaces the default (api §5.14): the snapshot keeps that layer alone
    beside Spectio's own, and nothing else changed."""
    location = str(synthetic / "nextflow")
    catalog_entry(authed_client, location)
    put_run_settings(
        authed_client,
        [
            {"name": "small", "text": "process.cpus = 2\n", "default": True},
            {"name": "big", "text": "process.cpus = 8\n"},
        ],
    )
    run = launch(authed_client, location, "nextflow", run_settings="big")
    assert run.status_code == 202, run.text
    layers = snapshot(authed_client, prepared(authed_client, run))["config_layers"]
    assert [layer["id"] for layer in layers] == ["0-spectio", "2-run-settings"]
    assert layers[1]["text"] == "process.cpus = 8\n"


def test_launch_run_settings_unknown_is_422(
    authed_client: TestClient, synthetic: Path, writer: Writer
) -> None:
    """An unknown variant name is `422` on `run_settings`, and so is a pipeline that is not a
    catalog entry at all; nothing is written."""
    location = str(synthetic / "nextflow")
    catalog_entry(authed_client, location)
    put_run_settings(
        authed_client, [{"name": "small", "text": "process.cpus = 2\n", "default": True}]
    )
    assert fields(launch(authed_client, location, "nextflow", run_settings="huge")) == [
        "run_settings"
    ]
    other = str(synthetic / "snakemake")
    assert fields(launch(authed_client, other, "snakemake", run_settings="small")) == [
        "run_settings"
    ]
    assert table(writer, runs) == []


def test_launch_config_text_at_most_64_kib(authed_client: TestClient, synthetic: Path) -> None:
    """`config_text` is at most 64 KiB (api §5.14): one byte more is `422`, the bound itself
    launches and becomes the run's last layer."""
    location = str(synthetic / "nextflow")
    too_big = launch(authed_client, location, "nextflow", config_text="a" * (64 * 1024 + 1))
    assert fields(too_big) == ["config_text"]
    at_bound = launch(authed_client, location, "nextflow", config_text="a" * (64 * 1024))
    assert at_bound.status_code == 202, at_bound.text
    layers = snapshot(authed_client, prepared(authed_client, at_bound))["config_layers"]
    assert [layer["id"] for layer in layers] == ["0-spectio", "3-this-run"]


def test_launch_engine_settings_path_snapshot(
    authed_client: TestClient, synthetic: Path, tmp_path: Path
) -> None:
    """A path-mode layer is recorded as its path alone, even when this server could read it:
    the server never copies a file of its host into a run; the runner reads it (api §5.14)."""
    location = str(synthetic / "nextflow")
    source = tmp_path / "lab" / "engine.conf"
    source.parent.mkdir()
    source.write_text("process.memory = '7 GB'\n")
    put_engine_settings(authed_client, {"mode": "path", "path": str(source)})
    run = launch(authed_client, location, "nextflow")
    assert run.status_code == 202, run.text
    assert snapshot(authed_client, prepared(authed_client, run))["config_layers"][1] == {
        "id": "1-engine",
        "file": "1-engine.config",
        "text": None,
        "path": str(source),
        "sha": None,
    }


def test_launch_without_layers_keeps_the_snapshot(
    authed_client: TestClient, synthetic: Path
) -> None:
    """No engine settings, no run settings and no config_text: the snapshot has no
    `config_layers` at all, exactly as a run recorded before (api §5.14)."""
    run = launch(authed_client, str(synthetic / "nextflow"), "nextflow")
    assert run.status_code == 202, run.text
    assert "config_layers" not in snapshot(authed_client, prepared(authed_client, run))


def test_launch_snakemake_layers_are_profile_files(
    authed_client: TestClient, synthetic: Path
) -> None:
    """A Snakemake layer is a profile directory's `config.yaml`, and there is no `0-spectio`:
    its generated values stay command-line flags (api §5.14)."""
    run = launch(authed_client, str(synthetic / "snakemake"), "snakemake", config_text="a: 1\n")
    assert run.status_code == 202, run.text
    assert snapshot(authed_client, prepared(authed_client, run))["config_layers"] == [
        {
            "id": "3-this-run",
            "file": "profiles/3-this-run/config.yaml",
            "text": "a: 1\n",
            "path": None,
            "sha": hashlib.sha256(b"a: 1\n").hexdigest(),
        }
    ]
