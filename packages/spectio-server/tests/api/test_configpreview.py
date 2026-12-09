"""`POST /launch:config-preview` and the admin rules' check at launch (api §5.14)."""

import json
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from spectio_server.store.writer import Writer

from .conftest import settled, wait_prepared

PREVIEW = "/api/v1/launch:config-preview"
RUNS = "/api/v1/runs"
COMPUTE = "/api/v1/computes/local"


def put(client: TestClient, path: str, body: dict[str, Any]) -> None:
    tag = client.get(path).headers["etag"]
    made = client.put(path, json=body, headers={"If-Match": tag})
    assert made.status_code == 200, made.text


def fake_nextflow(client: TestClient, answer: dict[str, Any], rc: int = 0) -> list[list[str]]:
    """`nextflow config` answers `answer`; each argv is kept with the `-c` files' texts."""
    seen: list[list[str]] = []

    def engine(name: str, argv: list[str]) -> tuple[int, str, str]:
        texts = [Path(argv[i + 1]).read_text() for i, a in enumerate(argv) if a == "-c"]
        seen.append([*argv, *texts])
        return rc, json.dumps(answer), "" if rc == 0 else "ERROR ~ broken config"

    client.app.state.target_engine = engine  # type: ignore[attr-defined]
    return seen


def preview(client: TestClient, location: str, engine: str, **body: Any) -> Any:
    return client.post(PREVIEW, json={"pipeline": location, "engine": engine, **body})


RESOLVED = {"process": {"executor": "local", "queue": "htc", "memory": "64 GB"}}


def test_preview_nextflow_layers_summary_and_effective(
    authed_client: TestClient, synthetic: Path
) -> None:
    put(
        authed_client,
        f"{COMPUTE}/engine-settings/nextflow",
        {"mode": "text", "text": "process.queue = 'htc'\n"},
    )
    seen = fake_nextflow(authed_client, RESOLVED)
    found = preview(
        authed_client,
        str(synthetic / "nextflow"),
        "nextflow",
        config_text="process.memory = '64 GB'\n",
    )
    assert found.status_code == 200, found.text
    body = found.json()
    assert [layer["id"] for layer in body["layers"]] == [
        "home",
        "pipeline",
        "0-spectio",
        "1-engine",
        "3-this-run",
    ]
    assert [layer["editable"] for layer in body["layers"]] == [False, False, False, True, True]
    lines = {line["label"]: (line["value"], line["level"]) for line in body["summary"]}
    assert lines["Partition"] == ("htc", "Cluster")
    assert lines["Memory per task"] == ("64 GB", "This run")
    assert body["violations"] == [] and body["blocked"] is False
    assert "process.queue = 'htc'" in body["effective"]["text"]
    assert body["effective"]["error"] is None
    # the layers go to `nextflow config` as `-c` files, weakest first, the pipeline last
    argv = seen[0]
    assert argv[argv.index("config") : argv.index("config") + 4] == [
        "config",
        "-o",
        "json",
        str(synthetic / "nextflow"),
    ]
    assert argv[-2:] == ["process.queue = 'htc'\n", "process.memory = '64 GB'\n"]
    assert body["command"].endswith("-c 0-spectio.config -c 1-engine.config -c 3-this-run.config")


def test_preview_rule_violation_blocks(authed_client: TestClient, synthetic: Path) -> None:
    rules = [
        {
            "key": "mem",
            "label": "Memory",
            "engine_key": "process.memory",
            "mode": "bounded",
            "max": "32 GB",
        }
    ]
    put(authed_client, f"{COMPUTE}/rules/nextflow", {"rules": rules})
    fake_nextflow(authed_client, RESOLVED)
    body = preview(
        authed_client,
        str(synthetic / "nextflow"),
        "nextflow",
        config_text="process.memory = '64 GB'\n",
    ).json()
    assert body["blocked"] is True
    assert body["violations"] == [
        {
            "setting": "process.memory",
            "value": "64 GB",
            "allowed": "at most 32 GB",
            "layer_id": "3-this-run",
            "line": None,
            "message": "Memory: 64 GB is not allowed, at most 32 GB",
        }
    ]


def test_preview_engine_error_is_shown(authed_client: TestClient, synthetic: Path) -> None:
    fake_nextflow(authed_client, {}, rc=1)
    body = preview(authed_client, str(synthetic / "nextflow"), "nextflow").json()
    assert body["effective"] == {
        "text": None,
        "produced_by": "nextflow config -o json",
        "error": "ERROR ~ broken config",
    }
    assert body["blocked"] is False  # no rule applies: nothing to check


def test_preview_snakemake_merges_profiles(authed_client: TestClient, synthetic: Path) -> None:
    put(
        authed_client,
        f"{COMPUTE}/engine-settings/snakemake",
        {"mode": "text", "text": "jobs: 100\n"},
    )
    body = preview(
        authed_client, str(synthetic / "snakemake"), "snakemake", config_text="jobs: 5\n"
    ).json()
    assert body["effective"]["text"].startswith("jobs: 5")
    assert body["summary"][0] == {
        "key": "jobs",
        "label": "Parallel jobs",
        "value": "5",
        "level": "This run",
        "layer_id": "3-this-run",
        "locked": False,
    }
    assert body["conflicts"][0]["message"] == "Parallel jobs: 3-this-run overrides 1-engine"


def test_preview_engine_settings_path_not_read(
    authed_client: TestClient, synthetic: Path, tmp_path: Path
) -> None:
    source = tmp_path / "engine.conf"
    source.write_text("process.queue = 'secret'\n")
    put(authed_client, f"{COMPUTE}/engine-settings/nextflow", {"mode": "path", "path": str(source)})
    seen = fake_nextflow(authed_client, RESOLVED)
    body = preview(authed_client, str(synthetic / "nextflow"), "nextflow").json()
    assert "secret" not in json.dumps(seen) and "secret" not in json.dumps(body)
    assert any(str(source) in c["message"] for c in body["conflicts"])


def test_launch_blocked_by_a_rule(
    authed_client: TestClient, synthetic: Path, writer: Writer
) -> None:
    """`POST /runs` checks the engine-resolved config as the preview does: `422
    config-rule-violation` with the violations, and no run is written."""
    rules = [{"key": "queue", "engine_key": "process.queue", "mode": "locked", "value": "htc"}]
    put(authed_client, f"{COMPUTE}/rules/nextflow", {"rules": rules})
    fake_nextflow(authed_client, {"process": {"queue": "gpu"}})
    location = str(synthetic / "nextflow")
    made = authed_client.post(
        RUNS,
        json={
            "workflow": {"location": location, "engine": "nextflow"},
            "params": {},
            "config_text": "process.queue = 'gpu'\n",
        },
    )
    assert made.status_code == 202, made.text  # api §5.16: the rules are checked in the background
    failed = wait_prepared(authed_client, made.json()["id"])
    assert failed["state"] == "failed", failed
    assert failed["failure"]["class"] == "input_check"
    assert "queue" in failed["failure"]["message"], failed["failure"]
    # within the rule, the launch goes through
    fake_nextflow(authed_client, {"process": {"queue": "htc"}})
    ok = settled(
        authed_client,
        authed_client.post(
            RUNS, json={"workflow": {"location": location, "engine": "nextflow"}, "params": {}}
        ),
    )
    assert ok.status_code == 201, ok.text


def test_preview_says_what_changed_since_the_last_run(
    authed_client: TestClient, synthetic: Path
) -> None:
    """A layer whose text differs from the caller's last run of the pipeline is flagged."""
    location = str(synthetic / "nextflow")
    fake_nextflow(authed_client, RESOLVED)
    first = preview(authed_client, location, "nextflow", config_text="process.cpus = 2\n").json()
    assert not any(layer["changed_since_last_run"] for layer in first["layers"])  # no run yet
    made = authed_client.post(
        RUNS,
        json={
            "workflow": {"location": location, "engine": "nextflow"},
            "params": {},
            "config_text": "process.cpus = 2\n",
        },
    )
    made = settled(authed_client, made)
    assert made.status_code == 201, made.text
    same = preview(authed_client, location, "nextflow", config_text="process.cpus = 2\n").json()
    assert not any(layer["changed_since_last_run"] for layer in same["layers"])
    other = preview(authed_client, location, "nextflow", config_text="process.cpus = 4\n").json()
    changed = [layer["id"] for layer in other["layers"] if layer["changed_since_last_run"]]
    assert changed == ["3-this-run"]
