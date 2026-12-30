"""A Snakemake pipeline launched as its authors test it (T1 issues 1 and 2, api §5.6):
`snakemake --directory .test --configfile .test/config/config.yaml --snakefile .test/Snakefile_1`
becomes `POST /runs` with `workflow.workdir`, `workflow.params_file` and `workflow.main_script`,
each a path inside the pipeline (a leading `.test` allowed), opened with no link on the way."""

from datetime import UTC, datetime
from pathlib import Path, PurePosixPath
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Connection, insert, update

from spectio.config import Settings
from spectio.runner import loop, resume
from spectio.runner.engines import EngineInfo
from spectio.runner.loop import LaunchPayload
from spectio.runner.rundir import make_run_dirs, read_run_manifest, run_paths
from spectio_server.failure import benchmark, in_workdir, run_workdir
from spectio_server.sink import StoreSink
from spectio_server.store.schema import attempts, run_output_events, runs, tasks
from spectio_server.store.writer import Writer

from .test_launch import INSPECT, RUNS, RecordingLauncher, fields, prepared, refused

TEST: dict[str, Any] = {
    "workdir": ".test",
    "main_script": ".test/Snakefile_1",
    "params_file": ".test/config/config.yaml",
    # a test scenario (api §5.6, 2026-12-08)
    "workflow_profile": ".test/profile",
    "targets": ["results/a.txt", ".test/b.txt"],
}
SCHEMA = """$schema: "http://json-schema.org/draft-07/schema#"
type: object
properties:
  samples: {type: string}
required: [samples]
"""


def smk(tmp_path: Path) -> Path:
    """A snakemake-workflows layout, with a file outside it that links could reach."""
    root = tmp_path / "smk"
    (root / "workflow" / "schemas").mkdir(parents=True)
    (root / "workflow" / "Snakefile").write_text("rule all:\n    input: []\n")
    (root / "workflow" / "schemas" / "config.schema.yaml").write_text(SCHEMA)
    (root / "config").mkdir()
    (root / "config" / "config.yaml").write_text("samples: config/samples.tsv\n")
    test = root / ".test"
    (test / "config").mkdir(parents=True)
    (test / "config" / "config.yaml").write_text("samples: config/samples.tsv\n")
    (test / "Snakefile_1").write_text('include: "../workflow/Snakefile"\n')
    (test / "profile").mkdir()
    (test / "profile" / "config.yaml").write_text("default-resources:\n  cpus_per_task: 2\n")
    (tmp_path / "outside").mkdir()
    (tmp_path / "outside" / "config.yaml").write_text("samples: x\n")
    return root


def launch(client: TestClient, root: Path, engine: str = "snakemake", **workflow: Any) -> Any:
    body = {"workflow": {"location": str(root), "engine": engine, **workflow}, "params": {}}
    return client.post(RUNS, json=body)


def test_launch_the_pipelines_own_test(
    authed_client: TestClient,
    tmp_path: Path,
    settings: Settings,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The three fields reach the answer, the manifest and the runner's spec; the schema's
    `required` is met by the params file's values, not by `params`."""
    response = launch(authed_client, smk(tmp_path), **TEST)
    assert response.status_code == 202, response.text
    assert {k: response.json()["workflow"][k] for k in TEST} == TEST
    run_id = response.json()["id"]
    assert prepared(authed_client, response)["state"] == "queued"  # api §5.16
    manifest = read_run_manifest(run_paths(settings.runs_root, run_id).run_dir)
    assert {k: getattr(manifest.workflow, k) for k in TEST} == TEST
    monkeypatch.setattr(loop, "check_engine", lambda engine, cmd: EngineInfo(engine, "9.27.1"))
    launcher = RecordingLauncher()
    loop.RunnerLoop(StoreSink(writer, settings.runs_root), launcher, settings).tick()
    (spec,) = launcher.specs
    found = {k: getattr(spec, k) for k in TEST}
    assert found == {**TEST, "targets": tuple(TEST["targets"])}


def test_launch_without_the_params_file_misses_a_required_key(
    authed_client: TestClient, tmp_path: Path
) -> None:
    root = smk(tmp_path)
    (root / "config" / "config.yaml").write_text("other: 1\n")
    refused(authed_client, launch(authed_client, root, workdir=".test"), "params.samples")


@pytest.mark.parametrize(
    ("field", "bad"),
    [
        ("workdir", ".."),
        ("workdir", "/etc"),
        ("workdir", ".test/../.."),
        ("workdir", "missing"),
        ("workdir", "workflow/Snakefile"),  # a file
        ("workdir", "linked"),  # a symbolic link out of the checkout
        ("main_script", "../outside/config.yaml"),
        ("main_script", "/etc/passwd"),
        ("main_script", ".test"),  # a directory
        ("main_script", "linked/config.yaml"),
        ("params_file", ".test/../../outside/config.yaml"),
        ("params_file", "/etc/x.yaml"),
        ("params_file", "linked/config.yaml"),
        ("params_file", ".test/missing.yaml"),
        ("params_file", ".test/Snakefile_1"),  # not .json, .yaml or .yml
        ("params_file", ".git/config.yaml"),
        ("workflow_profile", ".test/missing"),
        ("workflow_profile", ".test/profile/config.yaml"),  # a file
        ("workflow_profile", "linked"),
        ("workflow_profile", "../outside"),
        ("workdir", ".snakemake"),
    ],
)
def test_launch_test_paths_refused(
    authed_client: TestClient, tmp_path: Path, field: str, bad: str
) -> None:
    root = smk(tmp_path)
    (root / "linked").symlink_to(tmp_path / "outside")
    refused(authed_client, launch(authed_client, root, **{field: bad}), f"workflow.{field}")


@pytest.mark.parametrize(
    ("target", "message"),
    [
        ("--forceall", "inside the pipeline"),
        ("-n", "inside the pipeline"),
        ("../x", "inside the pipeline"),
        ("/etc/passwd", "inside the pipeline"),
        (".spectio/params.json", "inside the pipeline"),
    ],
)
def test_launch_targets_refused(
    authed_client: TestClient, tmp_path: Path, target: str, message: str
) -> None:
    """A target is never an option, never outside the run's directory (api §5.6)."""
    response = launch(authed_client, smk(tmp_path), targets=["results/ok.txt", target])
    run = refused(authed_client, response, "workflow.targets.1")
    assert message in run["failure"]["message"]


def test_launch_scenario_limits(authed_client: TestClient, tmp_path: Path) -> None:
    root = smk(tmp_path)
    many = [f"results/{i}.txt" for i in range(33)]
    assert fields(launch(authed_client, root, targets=many)) == ["workflow.targets"]
    body = {
        "workflow": {
            "location": str(root),
            "engine": "snakemake",
            "workflow_profile": ".test/profile",
        },
        "profiles": ["default"],
        "params": {},
    }
    (root / "profiles" / "default").mkdir(parents=True)
    refused(authed_client, authed_client.post(RUNS, json=body), "workflow.workflow_profile")


@pytest.mark.parametrize("field", ["workdir", "params_file", "workflow_profile", "targets"])
def test_launch_test_fields_only_for_snakemake(
    authed_client: TestClient, tmp_path: Path, field: str
) -> None:
    root = smk(tmp_path)
    (root / "main.nf").write_text("workflow {\n}\n")
    response = launch(authed_client, root, "nextflow", **{field: TEST[field]})
    refused(authed_client, response, f"workflow.{field}")


def test_inspect_reads_a_params_file_under_test(authed_client: TestClient, tmp_path: Path) -> None:
    root = smk(tmp_path)
    found = authed_client.get(
        INSPECT, params={"location": str(root), "params_file": ".test/config/config.yaml"}
    )
    assert found.status_code == 200, found.text
    assert found.json()["params_file"]["values"] == {"samples": "config/samples.tsv"}
    (root / ".test").rename(root / "test-real")
    (root / ".test").symlink_to(root / "test-real")  # a link, even inside the checkout
    found = authed_client.get(
        INSPECT, params={"location": str(root), "params_file": ".test/config/config.yaml"}
    )
    assert found.json()["params_file"]["values"] is None  # ELOOP, or ENOTDIR on macOS
    assert found.json()["params_file"]["error"]


def test_catalog_takes_a_params_file_under_test(authed_client: TestClient) -> None:
    entry = {
        "name": "smk-test",
        "engine": "snakemake",
        "location": "snakemake-workflows/rna-seq-star-deseq2",
        "revision": "v2.1.2",
        "params_file": ".test/config_basic/config.yaml",
    }
    found = authed_client.post("/api/v1/catalog", json=entry)
    assert found.status_code == 201, found.text
    bad = {**entry, "name": "smk-bad", "params_file": ".git/config.yaml"}
    assert fields(authed_client.post("/api/v1/catalog", json=bad)) == ["params_file"]


def failed_run(
    client: TestClient, root: Path, settings: Settings, writer: Writer, **workflow: str
) -> str:
    response = launch(client, root, **(workflow or TEST))
    assert response.status_code == 202, response.text
    run_id: str = response.json()["id"]
    assert prepared(client, response)["state"] == "queued"  # api §5.16
    make_run_dirs(settings.runs_root, run_id)  # its head ran and failed
    writer.submit(
        lambda c: c.execute(update(runs).where(runs.c.id == run_id).values(state="failed"))
    ).result()
    return run_id


BENCH = "s\tmax_rss\tmean_load\n12.5\t10\t90\n"  # a Snakemake benchmark file


def test_the_engine_log_is_read_in_the_workdir(
    authed_client: TestClient, tmp_path: Path, settings: Settings, writer: Writer
) -> None:
    """Snakemake runs in the mirrored `workdir`, and writes its own log there."""
    run_id = failed_run(authed_client, smk(tmp_path), settings, writer, workdir=".test")
    writer.submit(
        lambda c: c.execute(update(runs).where(runs.c.id == run_id).values(state="running"))
    ).result()
    launch_dir = run_paths(settings.runs_root, run_id).launch_dir
    logs = launch_dir / ".test" / ".snakemake" / "log"
    logs.mkdir(parents=True)
    (logs / "a.snakemake.log").write_text("80 of 80 steps (100%) done\n")
    found = authed_client.get(f"{RUNS}/{run_id}/logs", params={"source": "engine"})
    assert (found.status_code, found.text) == (200, "80 of 80 steps (100%) done\n")


def test_a_jobs_logs_are_found_in_the_workdir(
    authed_client: TestClient,
    tmp_path: Path,
    settings: Settings,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """A rule's `log:` is recorded relative to the `workdir`; the SLURM job log, absolute, below
    it. Both are listed and read there, and a failed job's cause shows its SLURM log."""
    monkeypatch.setattr(resume, "processes_in", lambda path: [])  # no /proc on every system
    run_id = failed_run(authed_client, smk(tmp_path), settings, writer, workdir=".test")
    base = run_paths(settings.runs_root, run_id).launch_dir / ".test"
    slurm = ".snakemake/slurm_logs/rule_a/1.log"
    for rel, text in (
        ("logs/a.log", "rule text\n"),
        (slurm, "slurm text\n"),
        ("out/a.txt", "x"),
        ("a.bench", BENCH),
    ):
        (base / rel).parent.mkdir(parents=True, exist_ok=True)
        (base / rel).write_text(text)
    now = datetime.now(UTC)

    def job(c: Connection) -> None:
        c.execute(
            insert(tasks).values(
                id="task_wd", run_id=run_id, process_or_rule="a", state="failed",
                created_at=now,
            )
        )  # fmt: skip
        c.execute(
            insert(attempts).values(
                id="att_wd", task_id="task_wd", n=1, launch_n=1, state="failed", created_at=now,
                outputs=["out/a.txt", "out/gone.txt", "<TBD>"], resources={"benchmark": "a.bench"},
                logs=[
                    {"path": "logs/a.log", "kind": "rule_log"},
                    {"path": f".test/{slurm}", "kind": "rule_log"},  # as older servers kept it
                ],
            )
        )  # fmt: skip
        c.execute(
            insert(run_output_events).values(
                id="out_wd", created_at=now, run_id=run_id, path="out/gone.txt",
                kind="temp_removed", at=now,
            )
        )  # fmt: skip

    writer.submit(job).result()
    answer = authed_client.get("/api/v1/tasks/task_wd/attempts/1/files").json()
    listed = answer["files"]
    assert [(o["path"], o["state"]) for o in answer["outputs"]] == [
        (".test/out/a.txt", "present"),
        (".test/out/gone.txt", "temp_removed"),
        ("<TBD>", "tbd"),
    ]
    assert [(f["name"], f["kind"], f["state"]) for f in listed] == [
        (".test/logs/a.log", "rule_log", "present"),
        (f".test/{slurm}", "slurm_log", "present"),
    ]
    (failed_job,) = authed_client.get(f"{RUNS}/{run_id}").json()["failures"]
    assert failed_job["log_tail"] == "slurm text"
    with writer.engine.connect() as conn:
        ctx = authed_client.app.state  # type: ignore[attr-defined]
        assert run_workdir(conn, run_id) == PurePosixPath(".test")
        assert in_workdir(PurePosixPath(".test"), "a.bench") == ".test/a.bench"
    measured = benchmark(ctx.settings.runs_root, run_id, ".test/a.bench")
    assert measured is not None and measured["realtime_s"] == 12.5


def test_resume_keeps_the_test_fields(
    authed_client: TestClient,
    tmp_path: Path,
    settings: Settings,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(resume, "processes_in", lambda path: [])  # no /proc on every system
    run_id = failed_run(authed_client, smk(tmp_path), settings, writer)
    template = authed_client.get(f"{RUNS}/{run_id}:launch-template").json()
    assert {k: template["workflow"][k] for k in TEST} == TEST  # Copy to a new launch
    child = authed_client.post(f"{RUNS}/{run_id}:relaunch", json={"mode": "resume"})
    assert child.status_code == 201, child.text
    child_id = child.json()["id"]
    manifest = read_run_manifest(run_paths(settings.runs_root, child_id).run_dir)
    assert {k: getattr(manifest.workflow, k) for k in TEST} == TEST
    (command,) = [
        c
        for c in StoreSink(writer, settings.runs_root).lease_commands()
        if c.kind == "launch" and c.launch.run_id == child_id
    ]
    payload = LaunchPayload.model_validate(command.payload)
    assert {k: getattr(payload, k) for k in TEST} == TEST


def test_resume_checks_the_workdir_again(
    authed_client: TestClient,
    tmp_path: Path,
    settings: Settings,
    writer: Writer,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The parent's workdir became a symbolic link: Resume refuses, as Launch would."""
    monkeypatch.setattr(resume, "processes_in", lambda path: [])
    root = smk(tmp_path)
    run_id = failed_run(authed_client, root, settings, writer, workdir=".test")
    (root / ".test").rename(root / "test-real")
    (root / ".test").symlink_to(root / "test-real")
    refused = authed_client.post(f"{RUNS}/{run_id}:relaunch", json={"mode": "resume"})
    assert fields(refused) == ["workflow.workdir"]
