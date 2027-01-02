"""The read API and the run logs (P1 Task 18; api §5 notes of 2026-10-28, §7; arch §13.7)."""

import base64
import json
import os
import shutil
import socket
from datetime import UTC, datetime, timedelta
from importlib.metadata import version
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import update

from spectio.config import Settings
from spectio.runner.rundir import make_run_dirs, run_paths
from spectio_server.app import NO_API
from spectio_server.files.redact import strip_escapes
from spectio_server.store.schema import launches, runs, workflows
from spectio_server.store.writer import Writer

from .conftest import add_run, client_for

RUNS = "/api/v1/runs"
T0 = datetime(2026, 10, 30, 8, 0, tzinfo=UTC)
# `onProcessCreate` order (P1 Task 27), no longer the first task's: QC_REPORT is created before
# SPLIT, though its first task comes after ALIGN's.
FLAKY_PROCESSES = [
    "MAKE_READS",
    "QC_STATS",
    "QC_REPORT",
    "SPLIT",
    "ALIGN",
    "MERGE",
    "COMPARE",
    "FINAL_REPORT",
]


def rid(n: int) -> str:
    return f"run_01K8T2F1XTVRES0000000001{n:02d}"


def three_runs(writer: Writer, settings: Settings) -> list[str]:
    """rnaseq-a running, rnaseq-b queued, sarek-c failed; created a minute apart, in that order."""
    ids = [rid(1), rid(2), rid(3)]
    add_run(writer, settings, ids[0], "rnaseq-a", "running", created_at=T0)
    add_run(writer, settings, ids[1], "rnaseq-b", "queued", created_at=T0 + timedelta(minutes=1))
    add_run(
        writer,
        settings,
        ids[2],
        "sarek-c",
        "failed",
        created_at=T0 + timedelta(minutes=2),
        ended_at=T0 + timedelta(minutes=3),
    )
    return ids


def problem(response: object, status: int, slug: str) -> dict[str, object]:
    assert response.status_code == status, response.text  # type: ignore[attr-defined]
    body = response.json()  # type: ignore[attr-defined]
    assert body["type"] == f"/problems/{slug}"
    return body  # type: ignore[no-any-return]


# --- Runs ------------------------------------------------------------------------------------


def test_run_detail_after_replay(authed_client: TestClient, replayed_flaky: str) -> None:
    response = authed_client.get(f"{RUNS}/{replayed_flaky}")
    assert response.status_code == 200, response.text
    run = response.json()
    assert (run["id"], run["name"], run["state"]) == (replayed_flaky, "rnaseq-flaky", "succeeded")
    assert run["task_counts"] == {"succeeded": 65}
    assert run["summary"]["tasks"] == {
        "done": 65,
        "total": 65,
        "failed": 0,
        "cached": 0,
        "lower_bound": False,  # P1 Task 34
    }
    assert run["head"] is None  # no head report in a replay
    assert run["params"] == {"reads": 4}
    assert run["started_at"] is not None and run["ended_at"] is not None
    processes = authed_client.get(f"{RUNS}/{replayed_flaky}/processes").json()["items"]
    assert [p["process"] for p in processes] == FLAKY_PROCESSES
    assert sum(p["retries"] for p in processes) == 2  # two tasks retried once
    keys = {"process", "stage_id", "counts", "retries"}
    keys |= {"status", "is_checkpoint", "lower_bound", "efficiency"}  # P1 Task 34
    keys |= {"pipeline_order"}  # FU-P3-82
    keys |= {"first_start", "last_end"}  # the Summary's time axis
    assert all(set(p) == keys for p in processes)
    assert all(p["first_start"] <= p["last_end"] for p in processes)
    graph_nodes = authed_client.get(f"{RUNS}/{replayed_flaky}/graph").json()["nodes"]
    spans = {n["id"]: (n["first_start"], n["last_end"]) for n in graph_nodes}  # the graph's too
    assert all(spans[p["process"]] == (p["first_start"], p["last_end"]) for p in processes)
    assert [p["pipeline_order"] for p in processes] == list(range(len(FLAKY_PROCESSES)))
    assert {p["status"] for p in processes} == {"done"}


def test_runs_paging(authed_client: TestClient, writer: Writer, settings: Settings) -> None:
    ids = three_runs(writer, settings)
    first = authed_client.get(RUNS, params={"limit": 2}).json()
    assert [r["id"] for r in first["items"]] == [ids[2], ids[1]]  # newest first
    assert first["next"]
    assert "params" not in first["items"][0]
    second = authed_client.get(RUNS, params={"limit": 2, "cursor": first["next"]}).json()
    assert [r["id"] for r in second["items"]] == [ids[0]]
    assert second["next"] is None
    problem(authed_client.get(RUNS, params={"cursor": "garbage"}), 422, "validation-failed")
    problem(authed_client.get(RUNS, params={"limit": 201}), 422, "validation-failed")


def test_runs_filter_state_and_q(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    ids = three_runs(writer, settings)
    found = authed_client.get(RUNS, params={"state": "running,queued"}).json()["items"]
    assert [r["id"] for r in found] == [ids[1], ids[0]]
    found = authed_client.get(RUNS, params={"q": "rnaseq"}).json()["items"]
    assert [r["name"] for r in found] == ["rnaseq-b", "rnaseq-a"]
    assert authed_client.get(RUNS, params={"q": "%"}).json()["items"] == []  # no LIKE pattern
    body = problem(
        authed_client.get(RUNS, params={"state": "running,lost"}), 422, "validation-failed"
    )
    assert body["errors"][0]["field"] == "state"  # type: ignore[index]


def test_runs_activity_by_local_day(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    noon = datetime.now(UTC).replace(hour=12, minute=0, second=0, microsecond=0)
    late = noon - timedelta(days=2) + timedelta(hours=11)  # 23:00 UTC, the next day at +02:00
    add_run(writer, settings, rid(1), "a", "succeeded", created_at=late)
    add_run(writer, settings, rid(2), "b", "running", created_at=noon - timedelta(days=1))
    add_run(writer, settings, rid(3), "c", "failed", created_at=noon - timedelta(days=9))
    with writer.engine.begin() as conn:
        counts = {"succeeded": 3, "cached": 2, "failed": 1}
        conn.execute(update(runs).where(runs.c.id == rid(1)).values(task_counts=counts))
    params = {"since": (noon - timedelta(days=5)).isoformat(), "utc_offset": 120}
    body = authed_client.get(f"{RUNS}:activity", params=params).json()
    assert body == {
        "days": [
            {
                "day": (noon - timedelta(days=1)).date().isoformat(),
                "succeeded": 1,
                "failed": 0,
                "cancelled": 0,
                "active": 1,
                "tasks_done": 5,
            }
        ]
    }
    old = {"since": (noon - timedelta(days=100)).isoformat()}
    problem(authed_client.get(f"{RUNS}:activity", params=old), 422, "validation-failed")


def test_runs_page_by_offset(authed_client: TestClient, writer: Writer, settings: Settings) -> None:
    ids = three_runs(writer, settings)
    page = authed_client.get(RUNS, params={"limit": 2, "offset": 2}).json()
    assert ([r["id"] for r in page["items"]], page["next"], page["total"]) == ([ids[0]], None, 3)
    assert authed_client.get(RUNS, params={"offset": 9}).json() == {
        "items": [],
        "next": None,
        "total": 3,
    }
    first = authed_client.get(RUNS, params={"limit": 2}).json()
    assert first["total"] == 3
    both = {"cursor": first["next"], "offset": 2}
    problem(authed_client.get(RUNS, params=both), 422, "validation-failed")


def test_runs_filters_and_their_choices(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    three_runs(writer, settings)
    with writer.engine.begin() as conn:
        conn.execute(
            workflows.update().values(
                name="nf-core/rnaseq",
                location="https://github.com/nf-core/rnaseq.git",
                source="git",
                engine="nextflow",
            )
        )
        conn.execute(
            runs.update()
            .where(runs.c.name == "rnaseq-a")
            .values(
                state="failed",
                failure={"class": "tool_error"},
                target={"kind": "module", "name": "nf-core/fastqc"},
            )
        )

    def names(**params: str) -> list[str]:
        body = authed_client.get(RUNS, params=params).json()
        assert body["total"] == len(body["items"])
        return sorted(r["name"] for r in body["items"])

    everything = names()
    assert len(everything) == 3
    assert names(q="SEQ-A") == ["rnaseq-a"]  # inside the name, whatever the case
    assert names(q="nf-core/") == everything  # and the pipeline's name
    assert names(engine="nextflow") == names(source="nf-core") == everything
    assert names(workflow="nf-core/rnaseq") == everything
    assert names(engine="snakemake") == names(source="git") == names(workflow="rnaseq") == []
    assert names(failure="tool_error") == names(target="module") == ["rnaseq-a"]
    assert names(failure="oom") == names(target="rule") == []
    assert names(since="2000-01-01T00:00:00Z") == everything
    assert names(until="2000-01-01T00:00:00Z") == []
    bad = authed_client.get(RUNS, params={"since": "2000-01-01T00:00:00"})
    problem(bad, 422, "validation-failed")

    def counts(**params: str) -> dict[str, int]:
        body = authed_client.get(f"{RUNS}:summary", params=params).json()
        return {g["key"]: g["count"] for g in body["groups"]}

    assert counts(group_by="engine") == {"nextflow": 3}
    assert counts(group_by="source") == {"nf-core": 3}
    assert counts(group_by="workflow") == {"nf-core/rnaseq": 3}
    assert counts(group_by="target") == {"module": 1, "none": 2}
    assert counts(group_by="engine", state="failed") == {"nextflow": 2}
    assert counts(group_by="failure") == {"tool_error": 1}
    assert counts(group_by="state", failure="tool_error") == {"failed": 1}


def test_runs_summary_by_state(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    add_run(writer, settings, rid(1), "a", "running")
    add_run(writer, settings, rid(2), "b", "running")
    add_run(writer, settings, rid(3), "c", "failed")
    body = authed_client.get(f"{RUNS}:summary", params={"group_by": "state"}).json()
    assert sorted(body["groups"], key=lambda g: g["key"]) == [
        {"key": "failed", "count": 1},
        {"key": "running", "count": 2},
    ]
    problem(
        authed_client.get(f"{RUNS}:summary", params={"group_by": "x"}), 422, "validation-failed"
    )


def test_version_behind_session(
    client: TestClient, authed_client: TestClient, settings: Settings, writer: Writer
) -> None:
    """No session cookie → 401; the API is not mounted on a shared machine, and other sites
    and hosts are refused (inbox #86, #87)."""
    signed_out = client_for(settings, writer, signed_in=False)
    problem(signed_out.get("/api/v1/version"), 401, "unauthenticated")
    absent = problem(client.get("/api/v1/version"), 404, "not-found")
    assert NO_API in str(absent["detail"])
    # inbox #109 rule 5 (a), Thomas 2026-11-07: the reason, not a plan's task numbers
    assert "Task" not in NO_API and "spectio init --local" in NO_API and "shared" in NO_API
    problem(
        authed_client.get("/api/v1/version", headers={"Host": "evil.example"}),
        400,
        "host-not-allowed",
    )
    cross = {"Sec-Fetch-Site": "cross-site"}
    problem(authed_client.get("/api/v1/version", headers=cross), 403, "cross-site")
    body = authed_client.get("/api/v1/version").json()
    assert body == {
        "version": version("spectio"),
        "node": socket.gethostname(),
        "runs_root": str(settings.runs_root),
        "account": body["account"],
        "executor": "local",
        "features": {"single_target": False},
    }
    assert body["account"]


def test_runs_sort_ended(authed_client: TestClient, writer: Writer, settings: Settings) -> None:
    add_run(writer, settings, rid(1), "a", "succeeded", ended_at=T0 + timedelta(hours=2))
    add_run(writer, settings, rid(2), "b", "running")
    add_run(writer, settings, rid(3), "c", "failed", ended_at=T0 + timedelta(hours=1))
    found = authed_client.get(RUNS, params={"sort": "-ended_at", "limit": 1}).json()
    assert [r["id"] for r in found["items"]] == [rid(1)]
    rest = authed_client.get(RUNS, params={"sort": "-ended_at", "cursor": found["next"]}).json()
    assert [r["id"] for r in rest["items"]] == [rid(3)]  # no run that has not ended
    problem(authed_client.get(RUNS, params={"sort": "workflow"}), 422, "validation-failed")


def test_stages_ordered(authed_client: TestClient, seeded_stages: str) -> None:
    items = authed_client.get(f"{RUNS}/{seeded_stages}/stages").json()["items"]
    assert [(s["id"], s["position"], s["state"]) for s in items] == [
        ("detected:1", 1, "running"),
        ("align", 2, "not_started"),
    ]
    assert items[0] == {
        "id": "detected:1",
        "position": 1,
        "name": "Quality control",
        "source": "detected",
        "state": "running",
        "task_counts": {"running": 1},
    }


def test_stages_flat_pipeline(authed_client: TestClient, replayed_flaky: str) -> None:
    items = authed_client.get(f"{RUNS}/{replayed_flaky}/stages").json()["items"]
    assert [(s["name"], s["source"]) for s in items] == [("All steps", "detected")]
    processes = authed_client.get(f"{RUNS}/{replayed_flaky}/processes").json()["items"]
    assert {p["stage_id"] for p in processes} == {"detected:1"}


def test_stages_source(authed_client: TestClient, seeded_stages: str) -> None:
    items = authed_client.get(f"{RUNS}/{seeded_stages}/stages").json()["items"]
    assert {s["source"] for s in items} == {"declared", "detected"}
    processes = authed_client.get(f"{RUNS}/{seeded_stages}/processes").json()["items"]
    assert [(p["process"], p["stage_id"]) for p in processes] == [
        ("NFCORE_RNASEQ:RNASEQ:FASTQC", "detected:1"),
        ("NFCORE_RNASEQ:RNASEQ:ALIGN:STAR", "align"),
        ("NFCORE_RNASEQ:RNASEQ:MULTIQC", None),
    ]
    assert processes[0]["counts"] == {"running": 1}


def test_run_versions_and_origin(
    authed_client: TestClient, replayed_flaky: str, writer: Writer, settings: Settings
) -> None:
    run = authed_client.get(f"{RUNS}/{replayed_flaky}").json()
    assert run["origin"] == "ui"
    assert run["workflow"] == {
        "engine": "nextflow",
        "engine_version": "26.10.4",  # pinned from the start event
        "location": "/pipelines/nextflow",
        "name": "lab/nextflow",
        "version": "1.2.0",  # the manifest version read at launch
        "revision": None,  # a local path
        "commit": None,
        "main_script": None,  # main.nf (#351)
    }
    add_run(writer, settings, rid(9), "smk", "queued", engine="snakemake")
    smk = authed_client.get(f"{RUNS}/{rid(9)}").json()["workflow"]
    assert (smk["engine"], smk["version"], smk["engine_version"]) == ("snakemake", None, None)


def test_queued_run_head_null(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    launch_id = add_run(writer, settings, rid(1), "q", "queued")
    run = authed_client.get(f"{RUNS}/{rid(1)}").json()
    assert (run["state"], run["head"]) == ("queued", None)
    writer.submit(
        lambda c: c.execute(
            update(launches)
            .where(launches.c.id == launch_id)
            .values(head_native_id="4242", head_state="running")
        )
    ).result()
    head = authed_client.get(f"{RUNS}/{rid(1)}").json()["head"]
    assert head == {
        "session": "4242",
        "node": socket.gethostname(),
        "alive": True,
        "exit_code": None,
        "checked": True,
    }


def test_terminal_run_head(authed_client: TestClient, writer: Writer, settings: Settings) -> None:
    """A run started from a terminal (P1 Task 25): its head is its pointer's, with no session;
    `checked` only on the server's boot (architecture §13.8: "head on <node>, not checked")."""
    launch_id = add_run(writer, settings, rid(2), "t", "running", origin="cli-observed")
    boot = Path("/proc/sys/kernel/random/boot_id").read_text().strip()

    here = socket.gethostname()

    def head_of(host: str, boot_id: str) -> Any:
        writer.submit(
            lambda c: c.execute(
                update(launches)
                .where(launches.c.id == launch_id)
                .values(head_host=host, host_boot_id=boot_id, pid=42, pid_start_time="9")
            )
        ).result()
        return authed_client.get(f"{RUNS}/{rid(2)}").json()["head"]

    assert head_of(here, boot) == {
        "session": None,
        "node": here,
        "alive": True,
        "exit_code": None,
        "checked": True,
    }
    assert head_of(here, "00000000-0000-4000-8000-000000000000")["checked"] is False
    # the same kernel, another host name (a container): the runner never checks it either
    assert head_of("login7", boot)["checked"] is False


def test_run_unknown_404(authed_client: TestClient) -> None:
    for path in (rid(7), f"{rid(7)}/processes", f"{rid(7)}/stages", f"{rid(7)}/tasks", "nope"):
        problem(authed_client.get(f"{RUNS}/{path}"), 404, "not-found")


def test_tasks_filter_and_paging(authed_client: TestClient, seeded_stages: str) -> None:
    url = f"{RUNS}/{seeded_stages}/tasks"
    first = authed_client.get(url, params={"limit": 2}).json()
    assert [t["process"] for t in first["items"]] == [
        "NFCORE_RNASEQ:RNASEQ:FASTQC",
        "NFCORE_RNASEQ:RNASEQ:ALIGN:STAR",
    ]
    rest = authed_client.get(url, params={"limit": 2, "cursor": first["next"]}).json()
    assert [t["id"] for t in rest["items"]] == ["tsk_02"] and rest["next"] is None
    running = authed_client.get(url, params={"state": "running"}).json()["items"]
    assert [t["id"] for t in running] == ["tsk_00"]
    star = authed_client.get(url, params={"process": "NFCORE_RNASEQ:RNASEQ:ALIGN:STAR"}).json()
    assert [t["id"] for t in star["items"]] == ["tsk_01"]
    assert set(running[0]) == {
        *("id", "process", "tag", "wildcards", "name", "state", "stage_id"),
        *("attempt_n", "resources"),  # P1 Task 29
        *("slurm", "efficiency"),  # P1 Task 34
    }


def test_wildcards_of_a_snakemake_task(authed_client: TestClient, seeded_stages: str) -> None:
    """A Snakemake job's tag `k=v, k=v` is also served as `wildcards`; a Nextflow tag is not."""
    from spectio_server.api.runs_read import wildcards_of

    assert wildcards_of("snakemake", "cell=C01, chrom=chr1, sample=S1") == {
        "cell": "C01",
        "chrom": "chr1",
        "sample": "S1",
    }
    assert wildcards_of("snakemake", "sample=S1, 2") == {"sample": "S1, 2"}  # a comma in a value
    assert wildcards_of("snakemake", None) is None
    assert wildcards_of("nextflow", "sample=S1") is None
    items = authed_client.get(f"{RUNS}/{seeded_stages}/tasks").json()["items"]
    assert [t["wildcards"] for t in items] == [None, None, None]  # the seeded run is Nextflow


def test_task_cursor_is_one_id(authed_client: TestClient, seeded_stages: str) -> None:
    """A task's ID is its sort key: the cursor carries it once (CR-P3T18-05)."""
    first = authed_client.get(f"{RUNS}/{seeded_stages}/tasks", params={"limit": 1}).json()
    raw = base64.urlsafe_b64decode(first["next"] + "=" * (-len(first["next"]) % 4))
    assert json.loads(raw) == first["items"][0]["id"]


# --- Logs ------------------------------------------------------------------------------------


def launch_dir(settings: Settings, run_id: str) -> Path:
    make_run_dirs(settings.runs_root, run_id)
    return run_paths(settings.runs_root, run_id).launch_dir


def test_logs_tail_and_sources(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    add_run(writer, settings, rid(1), "nf", "running")
    add_run(writer, settings, rid(2), "smk", "running", engine="snakemake")
    nf = launch_dir(settings, rid(1))
    head = bytes(range(256)) * 400  # 100 KiB
    (nf / ".spectio" / "head.out").write_bytes(head)
    (nf / ".spectio" / "head.err").write_text("err\n")
    (nf / ".nextflow.log").write_text("nextflow log\n")
    smk = launch_dir(settings, rid(2))
    (smk / ".snakemake" / "log").mkdir(parents=True)
    old, new = (
        smk / ".snakemake" / "log" / "a.snakemake.log",
        smk / ".snakemake" / "log" / "b.snakemake.log",
    )
    old.write_text("old\n")
    new.write_text("new\n")
    os.utime(old, (1, 1))

    out = authed_client.get(f"{RUNS}/{rid(1)}/logs", params={"source": "head-out"})
    assert out.status_code == 200, out.text
    assert out.headers["content-type"] == "text/plain; charset=utf-8"
    assert out.headers["x-content-type-options"] == "nosniff"
    # control characters and escape sequences removed (dev-env §15.3 req. 13, P1 Task 28)
    assert out.text == strip_escapes(head[-65536:].decode("utf-8", "replace"))
    assert authed_client.get(f"{RUNS}/{rid(1)}/logs", params={"source": "head-err"}).text == "err\n"
    assert (
        authed_client.get(f"{RUNS}/{rid(1)}/logs", params={"source": "engine"}).text
        == "nextflow log\n"
    )
    assert authed_client.get(f"{RUNS}/{rid(2)}/logs", params={"source": "engine"}).text == "new\n"
    problem(
        authed_client.get(f"{RUNS}/{rid(2)}/logs", params={"source": "head-out"}),
        404,
        "log-not-found",
    )
    problem(
        authed_client.get(f"{RUNS}/{rid(1)}/logs", params={"source": "x"}), 422, "validation-failed"
    )


def test_detail_head_logs(
    authed_client: TestClient, tmp_path: Path, writer: Writer, settings: Settings
) -> None:
    """`head_logs` names the head logs the launch directory holds (FU-P3-124): a head under tmux
    writes no `head.err`, so the UI does not ask for it. A non-regular file is not one, as the
    log route refuses it; a run with no launch directory, or from a terminal, has none."""
    add_run(writer, settings, rid(1), "local", "failed")
    add_run(writer, settings, rid(2), "tmux", "failed")
    add_run(writer, settings, rid(3), "fifo", "failed")
    add_run(writer, settings, rid(4), "gone", "failed")
    add_run(writer, settings, rid(5), "terminal", "failed", origin="cli-observed")
    local = launch_dir(settings, rid(1)) / ".spectio"
    (local / "head.out").write_text("out\n")
    (local / "head.err").write_text("")
    (launch_dir(settings, rid(2)) / ".spectio" / "head.out").write_text("out\n")
    os.mkfifo(launch_dir(settings, rid(3)) / ".spectio" / "head.err")
    # A symlinked log or `.spectio` is never followed, as on the log route (SEC-P3FU124-02).
    add_run(writer, settings, rid(6), "link", "failed")
    add_run(writer, settings, rid(7), "linkdir", "failed")
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "head.err").write_text("x\n")
    (launch_dir(settings, rid(6)) / ".spectio" / "head.err").symlink_to(outside / "head.err")
    linkdir = launch_dir(settings, rid(7)) / ".spectio"
    shutil.rmtree(linkdir)
    linkdir.symlink_to(outside)
    found = {n: authed_client.get(f"{RUNS}/{rid(n)}").json()["head_logs"] for n in range(1, 8)}
    assert found == {1: ["head-out", "head-err"], 2: ["head-out"]} | {n: [] for n in range(3, 8)}


def test_logs_confined(
    authed_client: TestClient, tmp_path: Path, writer: Writer, settings: Settings
) -> None:
    """A symlink is never followed, in or out of the launch directory (checking-scenarios §11.1)."""
    add_run(writer, settings, rid(1), "nf", "running")
    add_run(writer, settings, rid(2), "smk", "running", engine="snakemake")
    nf = launch_dir(settings, rid(1))
    (nf / ".nextflow.log").symlink_to("/etc/passwd")
    (nf / ".spectio" / "head.out").symlink_to(nf / ".spectio" / "run.json")  # in the tree
    smk = launch_dir(settings, rid(2))
    secrets = tmp_path / "secrets"
    (secrets / "log").mkdir(parents=True)
    (secrets / "log" / "x.snakemake.log").write_text("root:x:0:0\n")
    (smk / ".snakemake").symlink_to(secrets)
    for run_id, source in ((rid(1), "engine"), (rid(1), "head-out"), (rid(2), "engine")):
        response = authed_client.get(f"{RUNS}/{run_id}/logs", params={"source": source})
        problem(response, 404, "log-not-found")
        assert "root:" not in response.text
    fifo = nf / ".spectio" / "head.err"
    os.mkfifo(fifo)
    problem(
        authed_client.get(f"{RUNS}/{rid(1)}/logs", params={"source": "head-err"}),
        404,
        "log-not-found",
    )


def test_logs_snakemake_lineage_own_log(
    authed_client: TestClient, writer: Writer, settings: Settings
) -> None:
    """A Resume's runs share the root's launch directory (CR-P3T30-03): each run reads the
    newest log written between its creation and its head's exit, not the lineage's newest."""
    parent, child = rid(1), rid(2)
    add_run(writer, settings, parent, "smk", "failed", engine="snakemake", created_at=T0)
    add_run(
        writer,
        settings,
        child,
        "smk",
        "queued",
        engine="snakemake",
        created_at=T0 + timedelta(hours=2),
        lineage_id=parent,
        parent_run_id=parent,
    )
    writer.submit(
        lambda c: c.execute(
            update(launches)
            .where(launches.c.run_id == parent)
            .values(exited_at=T0 + timedelta(hours=1))
        )
    ).result()
    logs = launch_dir(settings, parent) / ".snakemake" / "log"
    logs.mkdir(parents=True)
    for name, at in (("old.log", -1), ("parent.log", 0.5), ("child.log", 3)):
        (logs / name).write_text(f"{name}\n")
        when = (T0 + timedelta(hours=at)).timestamp()
        os.utime(logs / name, (when, when))

    def engine_log(run_id: str) -> Any:
        return authed_client.get(f"{RUNS}/{run_id}/logs", params={"source": "engine"})

    assert engine_log(parent).text == "parent.log\n"
    assert engine_log(child).text == "child.log\n"
    (logs / "child.log").unlink()  # the child's engine has not written its log yet
    problem(engine_log(child), 404, "log-not-found")
    # CR-P3T30-05: no exited_at on the parent's launch: the window ends at the run's end
    writer.submit(
        lambda c: c.execute(
            update(launches).where(launches.c.run_id == parent).values(exited_at=None)
        )
    ).result()
    writer.submit(
        lambda c: c.execute(
            update(runs).where(runs.c.id == parent).values(ended_at=T0 + timedelta(hours=1))
        )
    ).result()
    (logs / "child.log").write_text("child.log\n")
    when = (T0 + timedelta(hours=3)).timestamp()
    os.utime(logs / "child.log", (when, when))
    assert engine_log(parent).text == "parent.log\n"
    writer.submit(  # terminal, and neither the head's exit nor the run's end is known
        lambda c: c.execute(update(runs).where(runs.c.id == parent).values(ended_at=None))
    ).result()
    problem(engine_log(parent), 404, "log-not-found")


def serving(settings: Settings, writer: Writer, runs_root: Path) -> TestClient:
    """The same index served with another runs root, as after a serve with another config."""
    return client_for(settings.model_copy(update={"runs_root": runs_root}), writer)


def engine_log_of(client: TestClient, run_id: str) -> Any:
    return client.get(f"{RUNS}/{run_id}/logs", params={"source": "engine"})


def test_logs_gone_only_when_the_runs_root_is_there(
    authed_client: TestClient, writer: Writer, settings: Settings, tmp_path: Path
) -> None:
    """FU-P3-81: a missing run directory is `410 log-cleaned` only when the runs root exists and
    is the one the run was recorded under; otherwise a distinct problem names what was tried."""
    add_run(writer, settings, rid(1), "nf", "failed")
    tried = run_paths(settings.runs_root, rid(1)).launch_dir
    body = problem(engine_log_of(authed_client, rid(1)), 410, "log-cleaned")
    assert "directory is gone" in str(body["detail"])

    missing = tmp_path / "scratch" / "runs"  # its runs root is not there
    body = problem(
        engine_log_of(serving(settings, writer, missing), rid(1)), 409, "run-dir-unreachable"
    )
    assert str(missing / rid(1) / "launch") in str(body["detail"])
    assert "directory is gone" not in str(body["detail"])

    other = tmp_path / "other-runs"  # the index holds a run of an earlier serve's runs root
    other.mkdir(mode=0o700)
    body = problem(
        engine_log_of(serving(settings, writer, other), rid(1)), 409, "run-dir-unreachable"
    )
    detail = str(body["detail"])
    assert str(other / rid(1) / "launch") in detail
    assert str(settings.runs_root) in detail
    assert str(tried) not in detail and "directory is gone" not in detail


@pytest.mark.parametrize("state", ["queued", "cancelling"])
def test_logs_of_a_run_not_launched_answer_not_found(
    authed_client: TestClient, writer: Writer, settings: Settings, tmp_path: Path, state: str
) -> None:
    """A queued run's launch directory is not made yet (the runner loop makes it), nor is a
    queued run's that was cancelled before the next tick: every source answers
    `404 log-not-found`, never `410 log-cleaned`; a runs root that is not there stays a 409."""
    add_run(writer, settings, rid(1), "nf", state)
    for source in ("engine", "head-out", "head-err"):
        body = problem(
            authed_client.get(f"{RUNS}/{rid(1)}/logs", params={"source": source}),
            404,
            "log-not-found",
        )
        assert "gone" not in str(body["detail"])
    missing = tmp_path / "scratch" / "runs"
    problem(engine_log_of(serving(settings, writer, missing), rid(1)), 409, "run-dir-unreachable")


def test_logs_runs_root_through_a_symlink(
    writer: Writer, settings: Settings, tmp_path: Path
) -> None:
    """A runs root reached through a symlink (/scratch often is one): its logs are read, and a
    run recorded under the link's target, its directory gone, is cleaned, not elsewhere."""
    add_run(writer, settings, rid(1), "nf", "failed")
    add_run(writer, settings, rid(2), "nf", "failed")
    (launch_dir(settings, rid(1)) / ".nextflow.log").write_text("found\n")
    link = tmp_path / "scratch"
    link.symlink_to(settings.runs_root)
    client = serving(settings, writer, link)
    assert engine_log_of(client, rid(1)).text == "found\n"
    problem(engine_log_of(client, rid(2)), 410, "log-cleaned")


@pytest.mark.parametrize("bad", ["%00", "a" * 300])
def test_logs_bad_run_id(authed_client: TestClient, bad: str) -> None:
    problem(authed_client.get(f"{RUNS}/{bad}/logs", params={"source": "engine"}), 404, "not-found")


@pytest.mark.parametrize("value", [["2026-10-30T08:00:00", "run_x"], [1, 2], {"a": 1}, "x"])
def test_forged_cursor_is_422(authed_client: TestClient, value: object) -> None:
    """A cursor is opaque: one this server did not give is a 422, never a 500."""
    cursor = base64.urlsafe_b64encode(json.dumps(value).encode()).decode()
    problem(authed_client.get(RUNS, params={"cursor": cursor}), 422, "validation-failed")
