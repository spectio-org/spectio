"""Config layers and admin rules (api §5.14): the engine settings of a compute and engine, the
run settings of a catalog entry and compute, and the admin rules — each a `GET` that answers the
empty default on nothing stored, a `PUT` that needs the layer's `If-Match` (`*` refused), the
`404` of an unknown compute or entry, the `422` of a body the models refuse, and the `409` of a
file that cannot be used."""

import os
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient

from .test_execution_profiles import problem

API = "/api/v1"
COMPUTES = f"{API}/computes"
CATALOG = f"{API}/catalog"
SETTINGS = f"{COMPUTES}/local/engine-settings"
RULES = f"{COMPUTES}/local/rules"
RUN_SETTINGS = f"{CATALOG}/rna/run-settings?compute=local"
TEXT = 'process {\n  queue = "htc"\n}'


def conf(name: str) -> Path:
    return Path(os.environ["SPECTIO_CONFIG"]).parent / name


def entry(client: TestClient) -> None:
    made = client.post(
        CATALOG, json={"name": "rna", "engine": "nextflow", "location": "/pipelines/rna"}
    )
    assert made.status_code == 201, made.text


def tag(client: TestClient, url: str) -> str:
    found = client.get(url)
    assert found.status_code == 200, found.text
    return str(found.headers["etag"])


# --- Layer 1: engine settings ----------------------------------------------------------------


def test_engine_settings_ok(authed_client: TestClient) -> None:
    found = authed_client.get(f"{SETTINGS}/nextflow")
    assert found.status_code == 200
    body = found.json()
    assert body == {
        "mode": "text",
        "text": "",
        "path": None,
        "snapshot_sha": None,
        "snapshot_at": None,
        "etag": body["etag"],
    }
    assert found.headers["etag"] == body["etag"]
    assert not conf("engine-settings.toml").exists()  # a read writes nothing
    made = authed_client.put(
        f"{SETTINGS}/nextflow",
        json={"mode": "text", "text": TEXT},
        headers={"If-Match": body["etag"]},
    )
    assert made.status_code == 200, made.text
    assert made.json()["text"] == TEXT and made.json()["etag"] != body["etag"]
    got = authed_client.get(f"{SETTINGS}/nextflow")
    assert got.json()["text"] == TEXT and got.headers["etag"] == made.headers["etag"]
    # the other engine is its own pair, still the empty default
    other = authed_client.get(f"{SETTINGS}/snakemake")
    assert other.json()["text"] == "" and other.headers["etag"] != got.headers["etag"]
    written = conf("engine-settings.toml").read_text()
    assert '[engine-settings."local.nextflow"]' in written
    assert 'text = """' in written  # a multi-line string, its quotes escaped
    assert 'queue = \\"htc\\"' in written
    # a write replaces: the same entry, its new text
    changed = authed_client.put(
        f"{SETTINGS}/nextflow",
        json={"mode": "text", "text": "a = 1"},
        headers={"If-Match": made.headers["etag"]},
    )
    assert changed.status_code == 200, changed.text
    assert conf("engine-settings.toml").read_text().count("[engine-settings.") == 1


def test_engine_settings_path_mode(authed_client: TestClient) -> None:
    before = tag(authed_client, f"{SETTINGS}/nextflow")
    body = {
        "mode": "path",
        "path": "/lab/nextflow.conf",
        "snapshot_sha": "a" * 64,
        "snapshot_at": "2026-12-02T10:00:00Z",
    }
    made = authed_client.put(f"{SETTINGS}/nextflow", json=body, headers={"If-Match": before})
    assert made.status_code == 200, made.text
    assert made.json()["path"] == "/lab/nextflow.conf"
    assert made.json()["snapshot_sha"] == "a" * 64
    assert made.json()["snapshot_at"].startswith("2026-12-02T10:00:00")
    # the modes are checked: a path on a text layer is refused on the body
    problem(
        authed_client.put(
            f"{SETTINGS}/nextflow",
            json={"mode": "text", "path": "/lab/x.conf"},
            headers={"If-Match": made.headers["etag"]},
        ),
        422,
        "validation-failed",
        "body",
    )
    problem(
        authed_client.put(
            f"{SETTINGS}/nextflow",
            json={"mode": "path"},
            headers={"If-Match": made.headers["etag"]},
        ),
        422,
        "validation-failed",
        "body",
    )


def test_engine_settings_errors(authed_client: TestClient) -> None:
    problem(authed_client.get(f"{COMPUTES}/gone/engine-settings/nextflow"), 404, "not-found")
    problem(authed_client.get(f"{COMPUTES}/gone/rules/nextflow"), 404, "not-found")
    problem(authed_client.get(f"{SETTINGS}/docker"), 422, "validation-failed")
    body = {"mode": "text", "text": TEXT}
    problem(authed_client.put(f"{SETTINGS}/nextflow", json=body), 428, "if-match-required")
    problem(
        authed_client.put(f"{SETTINGS}/nextflow", json=body, headers={"If-Match": "*"}),
        428,
        "if-match-required",
    )
    stale = {"If-Match": '"stale"'}
    problem(
        authed_client.put(f"{SETTINGS}/nextflow", json=body, headers=stale), 412, "etag-mismatch"
    )
    # a name is the route's: the body may not carry one
    problem(
        authed_client.put(
            f"{SETTINGS}/nextflow",
            json={**body, "name": "local.nextflow"},
            headers={"If-Match": tag(authed_client, f"{SETTINGS}/nextflow")},
        ),
        422,
        "validation-failed",
        "name",
    )


def test_a_stale_etag_after_a_write(authed_client: TestClient) -> None:
    before = tag(authed_client, f"{SETTINGS}/nextflow")
    made = authed_client.put(
        f"{SETTINGS}/nextflow", json={"mode": "text", "text": TEXT}, headers={"If-Match": before}
    )
    assert made.status_code == 200, made.text
    problem(
        authed_client.put(
            f"{SETTINGS}/nextflow",
            json={"mode": "text", "text": "a = 1"},
            headers={"If-Match": before},
        ),
        412,
        "etag-mismatch",
    )


# --- Layer 2: run settings -------------------------------------------------------------------


def test_run_settings_ok(authed_client: TestClient) -> None:
    entry(authed_client)
    found = authed_client.get(RUN_SETTINGS)
    assert found.status_code == 200
    assert found.json()["variants"] == [
        {"name": "default", "label": None, "text": "", "default": True}
    ]
    assert found.headers["etag"] == found.json()["etag"]
    assert not conf("run-settings.toml").exists()
    body = {
        "variants": [
            {"name": "small", "text": "a=1", "default": True},
            {"name": "big", "label": "Big jobs", "text": "b=2\nb=3", "default": False},
        ]
    }
    made = authed_client.put(RUN_SETTINGS, json=body, headers={"If-Match": found.headers["etag"]})
    assert made.status_code == 200, made.text
    got = authed_client.get(RUN_SETTINGS).json()
    assert [(v["name"], v["label"], v["default"]) for v in got["variants"]] == [
        ("small", None, True),
        ("big", "Big jobs", False),
    ]
    written = conf("run-settings.toml").read_text()
    assert '[[run-settings."rna.local".variants]]' in written
    assert 'label = "Big jobs"' in written and "b=2\nb=3" in written


def test_run_settings_errors(authed_client: TestClient) -> None:
    problem(authed_client.get(f"{CATALOG}/gone/run-settings?compute=local"), 404, "not-found")
    entry(authed_client)
    problem(authed_client.get(f"{CATALOG}/rna/run-settings?compute=gone"), 404, "not-found")
    problem(authed_client.get(f"{CATALOG}/rna/run-settings"), 422, "validation-failed", "compute")
    before = tag(authed_client, RUN_SETTINGS)
    six = {"variants": [{"name": name, "text": "", "default": name == "a"} for name in "abcdef"]}
    problem(
        authed_client.put(RUN_SETTINGS, json=six, headers={"If-Match": before}),
        422,
        "validation-failed",
        "variants",
    )
    two_defaults = {
        "variants": [
            {"name": "a", "text": "", "default": True},
            {"name": "b", "text": "", "default": True},
        ]
    }
    problem(
        authed_client.put(RUN_SETTINGS, json=two_defaults, headers={"If-Match": before}),
        422,
        "validation-failed",
        "body",
    )
    good = {"variants": [{"name": "a", "text": "", "default": True}]}
    problem(authed_client.put(RUN_SETTINGS, json=good), 428, "if-match-required")
    problem(
        authed_client.put(RUN_SETTINGS, json=good, headers={"If-Match": '"stale"'}),
        412,
        "etag-mismatch",
    )
    assert not conf("run-settings.toml").exists()  # nothing was written


# --- Layer 4: admin rules --------------------------------------------------------------------


def test_rules_ok(authed_client: TestClient) -> None:
    found = authed_client.get(f"{RULES}/snakemake")
    assert found.status_code == 200
    assert found.json() == {"rules": [], "etag": found.json()["etag"]}
    body = {
        "rules": [
            {
                "key": "jobs",
                "label": "Parallel jobs",
                "engine_key": "jobs",
                "mode": "bounded",
                "max": 100,
            },
            {
                "key": "partition",
                "engine_key": "slurm_partition",
                "mode": "locked",
                "value": "htc",
            },
            {"key": "mem", "engine_key": "resources.mem_mib", "mode": "free"},
        ]
    }
    made = authed_client.put(
        f"{RULES}/snakemake", json=body, headers={"If-Match": found.headers["etag"]}
    )
    assert made.status_code == 200, made.text
    got = authed_client.get(f"{RULES}/snakemake").json()
    assert [(r["key"], r["mode"], r["value"], r["max"]) for r in got["rules"]] == [
        ("jobs", "bounded", None, 100),
        ("partition", "locked", "htc", None),
        ("mem", "free", None, None),
    ]
    written = conf("rules.toml").read_text()
    assert '[[rules."local.snakemake".rules]]' in written and "max = 100" in written
    # the other engine is its own pair
    assert authed_client.get(f"{RULES}/nextflow").json()["rules"] == []


def test_rules_errors(authed_client: TestClient) -> None:
    problem(authed_client.get(f"{COMPUTES}/gone/rules/nextflow"), 404, "not-found")
    before = tag(authed_client, f"{RULES}/nextflow")
    locked = {"rules": [{"key": "p", "engine_key": "e", "mode": "locked"}]}  # no value
    problem(
        authed_client.put(f"{RULES}/nextflow", json=locked, headers={"If-Match": before}),
        422,
        "validation-failed",
        "rules.0",
    )
    duplicate = {
        "rules": [
            {"key": "a", "engine_key": "e", "mode": "free"},
            {"key": "a", "engine_key": "e", "mode": "free"},
        ]
    }
    problem(
        authed_client.put(f"{RULES}/nextflow", json=duplicate, headers={"If-Match": before}),
        422,
        "validation-failed",
        "body",
    )
    good: dict[str, Any] = {"rules": []}
    problem(authed_client.put(f"{RULES}/nextflow", json=good), 428, "if-match-required")
    problem(
        authed_client.put(f"{RULES}/nextflow", json=good, headers={"If-Match": '"stale"'}),
        412,
        "etag-mismatch",
    )
    assert not conf("rules.toml").exists()


# --- The files and the session ---------------------------------------------------------------


def test_an_unusable_file_is_409(authed_client: TestClient) -> None:
    target = conf("engine-settings.toml")
    target.write_text("not toml [[[")
    target.chmod(0o600)
    problem(authed_client.get(f"{SETTINGS}/nextflow"), 409, "engine-settings-file-unusable")
    problem(
        authed_client.put(
            f"{SETTINGS}/nextflow", json={"mode": "text"}, headers={"If-Match": '"x"'}
        ),
        409,
        "engine-settings-file-unusable",
    )
    assert target.read_text() == "not toml [[["


def test_session_required(authed_client: TestClient) -> None:
    cookies = dict(authed_client.cookies)
    authed_client.cookies.clear()
    for url in (f"{SETTINGS}/nextflow", f"{RULES}/nextflow"):
        assert authed_client.get(url).status_code == 401, url
    authed_client.cookies.update(cookies)
    assert authed_client.get(f"{SETTINGS}/nextflow").status_code == 200
