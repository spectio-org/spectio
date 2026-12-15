"""The rest of next-wave T4: presets and a pinned engine version on a catalog entry, the
registries (nf-core, the Snakemake workflow catalog), the engine versions a pipeline declares,
a pinned engine version at launch, and Resume with changes' checks (api §5.6, §5.1)."""

import json
import tomllib
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from spectio.computes import Compute, ExecutionProfile
from spectio.environments import Snapshot
from spectio.runner.engines import EngineTooOld
from spectio.runner.loop import pinned_env
from spectio_server import registries as reg
from spectio_server.api.computes import Chosen
from spectio_server.api.problems import Invalid
from spectio_server.api.relaunch import _params_patch, _resources
from spectio_server.api.workflows import engine_requirement, requirement_words

from .conftest import settled
from .test_catalog import CAT, RNASEQ, create, path
from .test_execution_profiles import problem

API = "/api/v1"

# --- Presets and the entry's engine version --------------------------------------------------

PRESETS = [
    {
        "name": "test data",
        "description": "The pipeline's own test",
        "values": {"input": "/data/x.csv", "a.b": 1},
    },
    {
        "name": "lab default",
        "values": {"genome": "GRCh38", "skip": [True, "x"], "nested": {"k": 2.5}},
    },
]


def test_presets_and_engine_version_round_trip(authed_client: TestClient) -> None:
    made = create(authed_client, {**RNASEQ, "presets": PRESETS, "engine_version": "25.10.4"})
    item = made.json()
    assert item["presets"][0]["description"] == "The pipeline's own test"
    assert item["presets"][1]["values"]["nested"] == {"k": 2.5}
    assert item["engine_version"] == "25.10.4"
    # written as TOML that reads back, a dotted key quoted
    doc = tomllib.loads(path().read_text())
    assert doc["pipelines"]["rnaseq"]["presets"][0]["values"] == {"input": "/data/x.csv", "a.b": 1}
    again = authed_client.get(f"{CAT}/rnaseq").json()
    assert again["presets"] == item["presets"] and again["etag"] == item["etag"]


@pytest.mark.parametrize(
    "presets",
    [
        [{"name": "x", "values": {}}],  # nothing set
        [{"name": "x", "values": {"a": None}}],  # null: TOML has none
        [{"name": "x", "values": {"a": [1, None]}}],
        [{"name": "x", "values": {"-a": 1}}],  # not a parameter name
        [{"name": "x", "values": {"a": 1}}, {"name": "X", "values": {"b": 1}}],  # twice
        [{"name": "", "values": {"a": 1}}],
        [{"name": "x", "values": {"a": "y" * 70_000}}],  # over 64 KiB
        [{"name": "x", "values": {"a": 1}, "extra": 1}],
    ],
)
def test_presets_refused(authed_client: TestClient, presets: list[Any]) -> None:
    problem(authed_client.post(CAT, json={**RNASEQ, "presets": presets}), 422, "validation-failed")


def test_entry_engine_version_grammar(authed_client: TestClient) -> None:
    bad = authed_client.post(CAT, json={**RNASEQ, "engine_version": "latest"})
    problem(bad, 422, "validation-failed")


# --- Registries ------------------------------------------------------------------------------

NF_CORE = {
    "remote_workflows": [
        {
            "name": "rnaseq",
            "description": "RNA\x1b[31m sequencing",
            "topics": ["rna"],
            "stargazers_count": 1200,
            "archived": False,
            "releases": [
                {
                    "tag_name": "3.27.0",
                    "published_at": "2026-09-23T00:00:00Z",
                    "nextflow_version": "!>=25.10.4",
                },
                {
                    "tag_name": "3.28.0",
                    "published_at": "2026-11-12T00:00:00Z",
                    "nextflow_version": "!>=25.10.4",
                },
                {"tag_name": "dev", "published_at": "2026-12-01T00:00:00Z"},
                {"tag_name": "-bad", "published_at": "2026-12-01T00:00:00Z"},
            ],
        },
        {"name": "old", "archived": True, "releases": []},
        {"name": "../evil", "releases": []},
        {"name": "fresh", "releases": []},
    ]
}
SMK = [
    {
        "full_name": "snakemake-workflows/rna-seq-star-deseq2",
        "standardized": True,
        "latest_release": "v3.1.2",
        "description": "RNA-seq workflow",
        "topics": '["snakemake", "rna"]',
        "stargazers_count": 373,
        "software_stack_deployment": {"conda": True, "apptainer": False},
        "updated_at": 1791527934.0,
        "linting": "x" * 1000,
    },
    {"full_name": "someone/unstandardized", "standardized": False},
    {"full_name": "bad name/x", "standardized": True},
    {"full_name": "a/b", "standardized": True, "latest_release": "--upload-pack=x"},
]


def test_parse_nf_core() -> None:
    items = reg.parse_nf_core(json.dumps(NF_CORE).encode())
    assert [i["name"] for i in items] == ["nf-core/fresh", "nf-core/rnaseq"]
    rnaseq = items[1]
    assert rnaseq["location"] == "nf-core/rnaseq" and rnaseq["engine"] == "nextflow"
    assert rnaseq["latest"] == "3.28.0"
    assert [r["tag"] for r in rnaseq["releases"]] == ["3.28.0", "3.27.0"]
    assert rnaseq["releases"][0]["engine_requirement"] == "!>=25.10.4"
    assert "\x1b" not in rnaseq["description"]
    assert items[0]["latest"] is None


def test_parse_snakemake() -> None:
    items = reg.parse_snakemake(json.dumps(SMK).encode())
    assert [i["name"] for i in items] == ["snakemake-workflows/rna-seq-star-deseq2", "a/b"]
    first = items[0]
    assert first["location"] == "https://github.com/snakemake-workflows/rna-seq-star-deseq2"
    assert (first["latest"], first["software"], first["topics"]) == (
        "v3.1.2",
        ["conda"],
        ["snakemake", "rna"],
    )
    assert first["updated_at"].startswith("2026-")
    assert items[1]["latest"] is None  # a tag that would be an option is dropped


class Clock:
    def __init__(self) -> None:
        self.now = 1_000_000.0

    def __call__(self) -> float:
        return self.now


class PendingRegistries(reg.Registries):
    """The registry with the fetches its `spawn` was asked for, to run by hand."""

    pending: list[Any]


def registry(tmp_path: Path, fetcher: Any, clock: Clock) -> PendingRegistries:
    runs: list[Any] = []
    found = PendingRegistries(
        tmp_path / "registries", fetcher=fetcher, clock=clock, spawn=runs.append
    )
    found.pending = runs
    return found


def run_pending(r: Any) -> None:
    while r.pending:
        r.pending.pop(0)()


def test_registries_loading_ok_stale_offline(tmp_path: Path) -> None:
    clock, calls = Clock(), []
    answer: dict[str, Any] = {"data": json.dumps(NF_CORE).encode()}

    def fetcher(url: str, max_bytes: int) -> bytes:
        calls.append(url)
        if isinstance(answer["data"], Exception):
            raise answer["data"]
        data: bytes = answer["data"]
        return data

    r = registry(tmp_path, fetcher, clock)
    first = r.get("nf-core")
    assert (first["state"], first["items"]) == ("loading", [])  # never waits for the network
    assert r.get("nf-core")["state"] == "loading" and len(r.pending) == 1  # one fetch at a time
    run_pending(r)
    ok = r.get("nf-core")
    assert (
        ok["state"] == "ok"
        and len(ok["items"]) == 2
        and calls == ["https://nf-co.re/pipelines.json"]
    )
    assert (tmp_path / "registries" / "nf-core.json").stat().st_mode & 0o777 == 0o600

    clock.now += reg.TTL_S + 1
    answer["data"] = OSError("network unreachable")
    stale = r.get("nf-core")
    assert stale["state"] == "stale" and len(stale["items"]) == 2  # answered as kept
    run_pending(r)
    after = r.get("nf-core")
    assert (after["state"], after["detail"]) == ("stale", "network unreachable")
    assert r.pending == []  # the next try waits RETRY_S

    # a new process offline answers from the disk copy
    again = registry(tmp_path, fetcher, clock)
    assert again.get("nf-core")["state"] == "stale" and len(again.get("nf-core")["items"]) == 2

    # nothing kept and offline: `offline` with the reason
    empty = registry(tmp_path / "other", fetcher, clock)
    assert empty.get("snakemake")["state"] == "loading"
    run_pending(empty)
    off = empty.get("snakemake")
    assert (off["state"], off["items"], off["detail"]) == ("offline", [], "network unreachable")


def test_registries_route(authed_client: TestClient, tmp_path: Path) -> None:
    clock = Clock()
    r = registry(tmp_path, lambda url, n: json.dumps(SMK).encode(), clock)
    authed_client.app.state.registries = r  # type: ignore[attr-defined]
    assert authed_client.get(f"{API}/registries/snakemake").json()["state"] == "loading"
    run_pending(r)
    body = authed_client.get(f"{API}/registries/snakemake").json()
    assert body["state"] == "ok" and body["items"][0]["name"].startswith("snakemake-workflows/")
    assert "linting" not in body["items"][0]
    assert authed_client.get(f"{API}/registries/elsewhere").status_code == 422


def test_fetch_refuses_plain_http() -> None:
    with pytest.raises(OSError):
        reg.fetch("http://nf-co.re/pipelines.json", 1024)


# --- The engine versions a pipeline declares -------------------------------------------------


def test_engine_requirement(tmp_path: Path) -> None:
    nf = tmp_path / "nf"
    nf.mkdir()
    (nf / "nextflow.config").write_text(
        "// manifest.nextflowVersion = '1.0'\n"
        "manifest {\n  name = 'x'\n  nextflowVersion = '!>=25.04.0'\n}\n"
    )
    assert engine_requirement(nf, "nextflow") == "!>=25.04.0"
    (nf / "nextflow.config").write_text("manifest.nextflowVersion = '24.10+'\n")
    assert engine_requirement(nf, "nextflow") == "24.10+"
    (nf / "nextflow.config").write_text("manifest { nextflowVersion = 'rm -rf' }\n")
    assert engine_requirement(nf, "nextflow") is None
    smk = tmp_path / "smk" / "workflow"
    smk.mkdir(parents=True)
    (smk / "Snakefile").write_text(
        'from snakemake.utils import min_version\n\nmin_version("8.20.1")\n'
    )
    assert engine_requirement(smk.parent, "snakemake") == ">=8.20.1"
    assert engine_requirement(tmp_path, None) is None


def test_requirement_words() -> None:
    """T1 review §7: the words of what the pipeline declares — `!>=25.10.4` does not negate the
    range, it only makes Nextflow stop instead of warning, so the words are of the range."""
    assert requirement_words(None) is None
    assert requirement_words("!>=25.10.4") == "25.10.4 or later"
    assert requirement_words(">=8.20.1") == "8.20.1 or later"
    assert requirement_words("24.10+") == "24.10 or later within major 24"
    assert requirement_words(">=1.2, <=1.5") == "1.2 or later and 1.5 or earlier"
    assert requirement_words(">1.2, <1.5") == "later than 1.2 and earlier than 1.5"
    assert requirement_words("1.2.3") == "1.2.3 exactly"
    assert requirement_words("latest") is None  # not a form `engine_requirement` keeps


def test_inspect_answers_engine_requirement(authed_client: TestClient, synthetic: Path) -> None:
    body = authed_client.get(
        f"{API}/workflows:inspect", params={"location": str(synthetic / "nextflow")}
    ).json()
    assert "engine_requirement" in body
    assert body["engine_requirement_words"] == requirement_words(body["engine_requirement"])


# --- A pinned engine version at launch -------------------------------------------------------


def chosen(versions: dict[str, list[str]] | None) -> Chosen:
    compute = Compute.model_validate(
        {"name": "c", "executor": "local", **({"engine_versions": versions} if versions else {})}
    )
    profile = ExecutionProfile.model_validate({"name": "p", "compute": "c"})
    env = Snapshot.model_validate({"name": "p", "executor": "local"})
    return Chosen(env, profile, compute)


def test_offered_engine_versions() -> None:
    assert chosen(None).engine_versions("nextflow", "26.10.4") == ["26.10.4"]
    found = chosen({"nextflow": ["25.10.4", "26.10.4"]}).engine_versions("nextflow", "26.10.4")
    assert found == ["26.10.4", "25.10.4"]
    assert chosen({"snakemake": ["9.1.0"]}).engine_versions("snakemake", None) == ["9.1.0"]


def test_launch_pins_an_offered_engine_version(
    authed_client: TestClient, synthetic: Path, writer: Any
) -> None:
    from spectio_server.store.schema import runner_commands

    location = {"location": str(synthetic / "nextflow"), "engine": "nextflow"}
    bad = settled(
        authed_client,
        authed_client.post(f"{API}/runs", json={"workflow": location, "engine_version": "24.10.0"}),
    )
    problem(bad, 422, "validation-failed", "engine_version")
    ok = settled(
        authed_client,
        authed_client.post(f"{API}/runs", json={"workflow": location, "engine_version": "26.10.4"}),
    )
    assert ok.status_code == 201, ok.text
    payloads = writer.submit(
        lambda c: [r.payload for r in c.execute(runner_commands.select())]
    ).result()
    assert payloads[-1]["engine_version"] == "26.10.4"


def test_pinned_env() -> None:
    assert pinned_env("nextflow", None, "26.10.4") == {}
    assert pinned_env("nextflow", "25.10.4", "26.10.4") == {"NXF_VER": "25.10.4"}
    assert pinned_env("snakemake", "9.27.1", "9.27.1") == {}
    with pytest.raises(EngineTooOld):
        pinned_env("snakemake", "9.1.0", "9.27.1")


# --- Resume with changes ---------------------------------------------------------------------


def test_params_patch_checks() -> None:
    assert _params_patch(None) == {}
    assert _params_patch({"a": 1, "b": None}) == {"a": 1, "b": None}
    deep: dict[str, Any] = {"z": 1}
    for _ in range(40):
        deep = {"a": deep}
    bad_patches: list[Any] = [[1], "x", {"-x": 1}, deep]
    for bad in bad_patches:
        with pytest.raises(Invalid):
            _params_patch(bad)


def test_resume_resources_checks() -> None:
    env = Snapshot.model_validate({"name": "p", "executor": "local", "local": {"cpus": 4}})
    assert _resources(None, "nextflow", [], env) is None
    assert _resources({}, "nextflow", [], env) is None
    assert _resources({"cpus": 2, "mem_mib": 4096}, "nextflow", [], env) == {
        "cpus": 2,
        "mem_mib": 4096,
        "time_min": None,
    }
    with pytest.raises(Invalid) as over:
        _resources({"cpus": 8}, "nextflow", [], env)
    assert over.value.errors[0]["field"] == "resources.cpus"
    with pytest.raises(Invalid):
        _resources({"cpus": "many"}, "nextflow", [], env)
    with pytest.raises(Invalid):
        _resources({"cpus": 1}, "snakemake", [], env)
