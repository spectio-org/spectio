"""`GET /performance:summary`, `/performance/attempts`, `/performance/facets` (api §5.5): the
shapes, the fixed names and caps, and who may read."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import insert, select, update

from spectio.config import Settings
from spectio_server import metrics as measures
from spectio_server.api import performance, performance_across
from spectio_server.store.schema import attempt_metrics, attempts, runs, tasks
from spectio_server.store.writer import Writer

from .conftest import add_run, client_for, launch
from .test_authz_matrix import _group_with
from .test_run_shares import team_for
from .test_tokens import bearer, mint

API = "/api/v1"
SUMMARY = f"{API}/performance:summary"
ATTEMPTS = f"{API}/performance/attempts"
FACETS = f"{API}/performance/facets"
ROUTES = (SUMMARY, ATTEMPTS, FACETS)
NOW = datetime.now(UTC).replace(microsecond=0)
RUN = "run_01K8T2F1XTVRES0000000000P1"


def seed(
    writer: Writer,
    run_id: str,
    values: list[float | None],
    *,
    process: str = "FASTQC",
    key: str = "a",
    ended: datetime | None = None,
    state: str = "succeeded",
    **extra: Any,
) -> None:
    """One ended task per value: `cpu_eff` = the value, `mem_eff` half of it, the row's identity
    copied from the run as `metrics.record` copies it."""

    def write(conn: Any) -> None:
        run = conn.execute(select(runs).where(runs.c.id == run_id)).one()
        for n, value in enumerate(values):
            own = f"{key}{n:05d}"
            conn.execute(
                insert(tasks).values(
                    id=f"tsk_{own}",
                    created_at=NOW,
                    run_id=run_id,
                    process_or_rule=process,
                    tag=f"tag-{own}",
                    state=state,
                )
            )
            conn.execute(
                insert(attempts).values(
                    id=f"att_{own}",
                    created_at=NOW,
                    task_id=f"tsk_{own}",
                    n=1,
                    launch_n=1,
                    state=state,
                )
            )
            row: dict[str, Any] = dict(
                attempt_id=f"att_{own}",
                run_id=run_id,
                task_id=f"tsk_{own}",
                attempt=1,
                tag=f"tag-{own}",
                process_or_rule=process,
                engine="nextflow",
                pipeline="rnaseq",
                pipeline_version="1.0",
                project_id=run.project_id,
                owner_id=run.owner_principal_id,
                run_state=run.state,
                state=state,
                ended_at=ended or NOW - timedelta(hours=1),
                source=None if value is None else "trace",
                cpu_eff=value,
                mem_eff=None if value is None else value / 2,
            )
            conn.execute(insert(attempt_metrics).values(**{**row, **extra}))

    writer.submit(write).result()


@pytest.fixture
def seeded(settings: Settings, writer: Writer) -> TestClient:
    env = {"name": "local", "executor": "local", "state": "recorded"}
    add_run(writer, settings, RUN, "first run", "succeeded", environment=env)
    seed(writer, RUN, [0.1, 0.2, 0.4, 0.8, None], partition="htc")
    seed(writer, RUN, [0.9], process="ALIGN", key="b", partition="bigmem")
    return client_for(settings, writer)


def get(client: TestClient, route: str, **params: Any) -> Any:
    found = client.get(route, params=params)
    assert found.status_code == 200, found.text
    return found.json()


def test_perf_summary(seeded: TestClient) -> None:
    body = get(seeded, SUMMARY, metrics="cpu_eff")
    assert (body["totals"], body["truncated"], body["scanned"]) == (
        {"jobs": 6, "runs": 1},
        False,
        6,
    )
    fastqc, align = body["groups"]  # the largest first
    assert fastqc["key"] == {"process_or_rule": "FASTQC"}
    assert (fastqc["n"], fastqc["runs"], fastqc["sources"]) == (5, 1, {"trace": 4})
    assert (fastqc["pipeline_order"], align["pipeline_order"]) == (0, 1)
    assert fastqc["stats"]["cpu_eff"] == {
        "n": 4,
        "min": 0.1,
        "q1": 0.175,
        "median": 0.3,
        "q3": 0.5,
        "max": 0.8,
        "mean": 0.375,
        "min_task": {"task_id": "tsk_a00000", "tag": "tag-a00000", "run_id": RUN},
        "max_task": {"task_id": "tsk_a00003", "tag": "tag-a00003", "run_id": RUN},
    }
    assert get(seeded, SUMMARY, metrics="wait_s")["groups"][0]["stats"] == {"wait_s": None}


def test_perf_summary_group_by(seeded: TestClient, writer: Writer) -> None:
    body = get(seeded, SUMMARY, group_by="partition,run")
    assert [g["key"] for g in body["groups"]] == [
        {"partition": "htc", "run_id": RUN, "run_name": "first run"},
        {"partition": "bigmem", "run_id": RUN, "run_name": "first run"},
    ]
    assert [g["pipeline_order"] for g in body["groups"]] == [None, None]
    assert get(seeded, SUMMARY, group_by="pipeline")["groups"][0]["key"] == {"pipeline": "rnaseq"}


def test_perf_summary_periods(settings: Settings, writer: Writer) -> None:
    add_run(writer, settings, RUN, "r", "succeeded")
    # Sunday 22:30 UTC is Monday 00:30 in Berlin in summer
    seed(writer, RUN, [0.5], ended=datetime(2026, 6, 7, 22, 30, tzinfo=UTC))
    client = client_for(settings, writer)
    window = {"since": "2026-06-01T00:00:00Z", "until": "2026-06-30T00:00:00Z"}

    def start(group_by: str, tz: str) -> str:
        body = get(client, SUMMARY, group_by=group_by, tz=tz, **window)
        return str(body["groups"][0]["key"]["period_start"])

    assert start("day", "UTC") == "2026-06-07T00:00:00+00:00"
    assert start("day", "Europe/Berlin") == "2026-06-08T00:00:00+02:00"
    assert start("week", "UTC") == "2026-06-01T00:00:00+00:00"
    assert start("week", "Europe/Berlin") == "2026-06-08T00:00:00+02:00"
    body = get(client, SUMMARY, group_by=["process", "day"], **window)
    assert set(body["groups"][0]["key"]) == {"process_or_rule", "period_start"}
    hours = {"since": "2026-06-07T00:00:00Z", "until": "2026-06-08T00:00:00Z"}
    body = get(client, SUMMARY, group_by="hour", tz="Asia/Kathmandu", **hours)
    assert body["groups"][0]["key"]["period_start"] == "2026-06-08T04:00:00+05:45"


def test_perf_attempts(seeded: TestClient) -> None:
    body = get(seeded, ATTEMPTS, process="ALIGN")
    (item,) = body["items"]
    assert body["next"] is None
    assert (item["run_id"], item["run_name"], item["task_id"], item["tag"]) == (
        RUN,
        "first run",
        "tsk_b00000",
        "tag-b00000",
    )
    assert (item["cpu_eff"], item["partition"], item["environment"]) == (0.9, "bigmem", "local")


@pytest.mark.parametrize(
    ("sort", "expected"),
    [
        ("cpu_eff", [0.1, 0.2, 0.4, 0.8, 0.9, None]),
        ("mem_eff", [0.1, 0.2, 0.4, 0.8, 0.9, None]),
        ("-ended_at", [0.1, 0.2, 0.4, 0.8, None, 0.9]),  # one time: by attempt ID
        ("-wait_s", [0.1, 0.2, 0.4, 0.8, None, 0.9]),  # all null: by attempt ID
    ],
)
def test_perf_attempts_pages(seeded: TestClient, sort: str, expected: list[float | None]) -> None:
    found: list[float | None] = []
    cursor = None
    for _ in range(10):
        params = {"sort": sort, "limit": 2, **({"cursor": cursor} if cursor else {})}
        body = get(seeded, ATTEMPTS, **params)
        found += [i["cpu_eff"] for i in body["items"]]
        cursor = body["next"]
        if cursor is None:
            break
    assert found == expected


def test_perf_attempts_cursor_of_another_sort(seeded: TestClient) -> None:
    cursor = get(seeded, ATTEMPTS, sort="cpu_eff", limit=2)["next"]
    for sort in ("mem_eff", "-ended_at"):
        found = seeded.get(ATTEMPTS, params={"sort": sort, "cursor": cursor})
        assert [e["field"] for e in found.json()["errors"]] == ["cursor"], found.text
    assert seeded.get(ATTEMPTS, params={"cursor": "junk"}).status_code == 422


def test_perf_facets(seeded: TestClient) -> None:
    body = get(seeded, FACETS)
    assert body == {
        "pipeline": [{"value": "rnaseq", "n": 6}],
        "pipeline_version": [{"value": "1.0", "n": 6}],
        "process_or_rule": [{"value": "FASTQC", "n": 5}, {"value": "ALIGN", "n": 1}],
        "partition": [{"value": "htc", "n": 5}, {"value": "bigmem", "n": 1}],
        "environment": [{"name": "local", "n": 6}],
        "engine": [{"value": "nextflow", "n": 6}],
        "truncated": False,
    }
    # each facet keeps every filter but its own
    body = get(seeded, FACETS, process="ALIGN", partition="htc")
    assert body["process_or_rule"] == [{"value": "FASTQC", "n": 5}]
    assert body["partition"] == [{"value": "bigmem", "n": 1}]
    assert body["pipeline"] == []


def test_perf_filters_across(seeded: TestClient, writer: Writer) -> None:
    seed(writer, RUN, [0.3], key="f", state="failed")
    seed(writer, RUN, [0.6], key="o", ended=NOW - timedelta(days=40))

    def jobs(**params: Any) -> int:
        return int(get(seeded, SUMMARY, **params)["totals"]["jobs"])

    assert (jobs(), jobs(state="failed"), jobs(state="all")) == (6, 1, 7)
    assert (jobs(range="90d"), jobs(range="24h")) == (7, 6)
    since = (NOW - timedelta(days=41)).isoformat()
    until = (NOW - timedelta(days=39)).isoformat()
    assert jobs(since=since, until=until) == 1
    assert jobs(process="ALIGN") == 1 and jobs(process=["ALIGN", "FASTQC"]) == 6
    assert jobs(partition="htc", pipeline="rnaseq", pipeline_version="1.0") == 5
    assert jobs(pipeline="nope") == 0
    assert jobs(environment="local", engine="nextflow", run_state="succeeded") == 6
    assert (jobs(environment="nope"), jobs(engine="snakemake"), jobs(run_state="failed")) == (
        0,
        0,
        0,
    )
    empty = get(seeded, SUMMARY, pipeline="nope")
    assert (empty["groups"], empty["totals"]) == ([], {"jobs": 0, "runs": 0})
    assert get(seeded, ATTEMPTS, pipeline="nope") == {"items": [], "next": None}
    assert get(seeded, FACETS, state="failed")["partition"] == []


def test_perf_across_last_attempt(seeded: TestClient, writer: Writer) -> None:
    def retry(conn: Any) -> None:
        conn.execute(
            insert(attempts).values(
                id="att_a00000_2",
                created_at=NOW,
                task_id="tsk_a00000",
                n=2,
                launch_n=1,
                state="running",
            )
        )

    writer.submit(retry).result()
    assert get(seeded, SUMMARY)["totals"]["jobs"] == 5
    assert get(seeded, SUMMARY, attempts="all")["totals"]["jobs"] == 6


@pytest.mark.parametrize(
    ("route", "params", "field"),
    [
        (SUMMARY, {"metrics": "owner_id"}, "metrics"),
        (SUMMARY, {"metrics": "cpu_eff) FROM runs --"}, "metrics"),
        (SUMMARY, {"group_by": "owner_id"}, "group_by"),
        (SUMMARY, {"group_by": "day,week"}, "group_by"),
        (SUMMARY, {"group_by": "process,process"}, "group_by"),
        (SUMMARY, {"group_by": "process,run,day"}, "group_by"),
        (SUMMARY, {"group_by": "hour"}, "group_by"),
        (SUMMARY, {"tz": "Mars/Olympus"}, "tz"),
        (SUMMARY, {"tz": "../../etc/passwd"}, "tz"),
        (SUMMARY, {"tz": "Europe"}, "tz"),
        (ATTEMPTS, {"sort": "-run_id"}, "sort"),
        (ATTEMPTS, {"limit": 201}, "limit"),
        (ATTEMPTS, {"owner_id": "usr_x"}, "owner_id"),
        (FACETS, {"metrics": "cpu_eff"}, "metrics"),
        (SUMMARY, {"range": "1y"}, "range"),
        (SUMMARY, {"range": "7d", "since": "2026-01-01T00:00:00Z"}, "range"),
        (SUMMARY, {"since": "2026-01-01T00:00:00"}, "since"),
        (SUMMARY, {"since": "yesterday"}, "since"),
        (SUMMARY, {"until": "0001-01-01T00:00:00+14:00"}, "until"),
        (SUMMARY, {"since": "2026-02-01T00:00:00Z", "until": "2026-01-01T00:00:00Z"}, "since"),
        (SUMMARY, {"since": "2024-01-01T00:00:00Z", "until": "2026-01-01T00:00:00Z"}, "until"),
        (SUMMARY, {"process": ["p"] * 21}, "process"),
        (SUMMARY, {"pipeline": "p" * 257}, "pipeline"),
        (SUMMARY, {"engine": "cwl"}, "engine"),
        (SUMMARY, {"state": "running"}, "state"),
        (SUMMARY, {"run_state": "' OR 1=1"}, "run_state"),
        (SUMMARY, {"user": "usr_other"}, "user"),  # single mode: one user
        (SUMMARY, {"attempts": "first"}, "attempts"),
    ],
)
def test_perf_across_refuses(
    seeded: TestClient, route: str, params: dict[str, Any], field: str
) -> None:
    found = seeded.get(route, params=params)
    assert found.status_code == 422, found.text
    assert [e["field"] for e in found.json()["errors"]] == [field]


def test_perf_user_text_is_only_a_value(seeded: TestClient) -> None:
    nasty = "x' OR '1'='1"
    for name in ("process", "pipeline", "partition", "environment", "pipeline_version"):
        for route in ROUTES:
            assert seeded.get(route, params={name: nasty}).status_code == 200
    assert get(seeded, SUMMARY, process=nasty)["totals"]["jobs"] == 0


@pytest.mark.parametrize("route", ROUTES)
def test_perf_row_cap(seeded: TestClient, monkeypatch: pytest.MonkeyPatch, route: str) -> None:
    monkeypatch.setattr(performance, "MAX_ROWS", 5)
    found = seeded.get(route)
    assert (found.status_code, found.json()["type"]) == (422, "/problems/range-too-wide")
    assert "6 jobs" in found.json()["detail"]


@pytest.mark.parametrize("route", ROUTES)
def test_perf_across_time_budget(
    seeded: TestClient, writer: Writer, monkeypatch: pytest.MonkeyPatch, route: str
) -> None:
    seed(writer, RUN, [0.5] * 3000, key="t")
    monkeypatch.setattr(performance, "BUDGET_S", -1.0)
    found = seeded.get(route)
    assert (found.status_code, found.json()["type"]) == (422, "/problems/range-too-wide")
    monkeypatch.undo()
    assert seeded.get(route).status_code == 200  # the slot and the connection are given back


@pytest.mark.parametrize("route", ROUTES)
def test_perf_concurrency(seeded: TestClient, route: str) -> None:
    slots = seeded.app.state.perf_slots  # type: ignore[attr-defined]
    with slots.take("usr_one"), slots.take("usr_two"):  # two on the server
        found = seeded.get(route)
        assert (found.status_code, found.json()["type"]) == (429, "/problems/rate-limited")
        assert found.headers["retry-after"] == "5"
    assert seeded.get(route).status_code == 200


def test_perf_groups_cap(seeded: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(performance_across, "MAX_GROUPS", 1)
    body = get(seeded, SUMMARY)
    assert body["truncated"] is True and body["totals"]["jobs"] == 6
    assert [g["key"] for g in body["groups"]] == [{"process_or_rule": "FASTQC"}]


# --- Tenancy ---------------------------------------------------------------------------------


@pytest.fixture
def two(central: SimpleNamespace, writer: Writer) -> SimpleNamespace:
    """Alice's run and carol's, each with names no other has."""
    mine, theirs = launch(central.clients["alice"]), launch(central.clients["carol"])
    seed(writer, mine, [0.5, 0.6], process="MINE", key="m", partition="pmine")
    seed(
        writer,
        theirs,
        [0.01, 0.99, 0.5],
        process="THEIRS",
        key="x",
        partition="ptheirs",
        pipeline="secretpipe",
        pipeline_version="9.9",
    )
    return SimpleNamespace(mine=mine, theirs=theirs, clients=central.clients, ids=central.ids)


def sees(client: TestClient, **params: Any) -> tuple[int, set[str]]:
    """The jobs counted, and the processes named, checked alike on the three routes."""
    summary = get(client, SUMMARY, **params)
    rows = get(client, ATTEMPTS, **params)["items"]
    facets = get(client, FACETS, **params)
    named = {g["key"]["process_or_rule"] for g in summary["groups"]}
    assert named == {i["process_or_rule"] for i in rows}
    assert named == {f["value"] for f in facets["process_or_rule"]}
    assert summary["totals"]["jobs"] == summary["scanned"] == len(rows)
    assert sum(f["n"] for f in facets["engine"]) == len(rows)
    return len(rows), named


def hidden(client: TestClient, run_id: str, **params: Any) -> None:
    """Nothing of carol's run in any answer."""
    for route in ROUTES:
        text = client.get(route, params=params).text
        for name in (run_id, "THEIRS", "ptheirs", "secretpipe", "9.9", "tsk_x", "tag-x"):
            assert name not in text, (route, name, text)


def test_perf_tenancy_other_user(two: SimpleNamespace) -> None:
    alice = two.clients["alice"]
    assert sees(alice) == (2, {"MINE"})
    hidden(alice, two.theirs)
    # asking for the other user, or filtering on their names, gives nothing and names nothing
    assert sees(alice, user=two.ids["carol"]) == (0, set())
    hidden(alice, two.theirs, user=two.ids["carol"])
    assert get(alice, SUMMARY, process="THEIRS")["scanned"] == 0
    assert get(alice, FACETS, process="THEIRS")["process_or_rule"] == [{"value": "MINE", "n": 2}]
    hidden(alice, two.theirs, partition="pmine")
    stats = get(alice, SUMMARY, group_by="pipeline")["groups"][0]["stats"]["cpu_eff"]
    assert (stats["min"], stats["max"]) == (0.5, 0.6)
    assert sees(two.clients["carol"]) == (3, {"THEIRS"})


def test_perf_tenancy_row_count(two: SimpleNamespace, monkeypatch: pytest.MonkeyPatch) -> None:
    """The cap counts the caller's rows only, so its message tells nothing of others'."""
    monkeypatch.setattr(performance, "MAX_ROWS", 1)
    detail = two.clients["alice"].get(SUMMARY).json()["detail"]
    assert detail.startswith("2 jobs")


def test_perf_tenancy_shared_run(two: SimpleNamespace, central: SimpleNamespace) -> None:
    c = two.clients
    team = team_for(central, "team", [two.ids["carol"], two.ids["bob"]])
    assert c["carol"].put(f"{API}/runs/{two.theirs}/shares/{team}").status_code == 200
    # `me` by default: a shared run shows once its owner is asked for
    assert sees(c["bob"]) == (0, set())
    assert sees(c["bob"], user=two.ids["carol"]) == (3, {"THEIRS"})
    assert sees(c["bob"], user=two.ids["alice"]) == (0, set())
    # carol's compute is hers alone (plan §4): not named to bob
    facets = get(c["bob"], FACETS, user=two.ids["carol"])
    assert facets["environment"] == [{"name": "another environment", "n": 3}]
    items = get(c["bob"], ATTEMPTS, user=two.ids["carol"])["items"]
    assert {i["environment"] for i in items} == {"another environment"}
    assert get(c["bob"], SUMMARY, user=two.ids["carol"], environment="local")["scanned"] == 0
    assert get(c["carol"], FACETS)["environment"] == [{"name": "local", "n": 3}]


def test_perf_tenancy_tutor_and_admin(two: SimpleNamespace, central: SimpleNamespace) -> None:
    _group_with(central, {"carol": "member", "bob": "tutor"})
    assert sees(two.clients["bob"], user=two.ids["carol"]) == (3, {"THEIRS"})
    assert sees(two.clients["bob"], user=two.ids["alice"]) == (0, set())
    # an instance admin reads every run (decision 2026-12-22), as in the runs list
    assert sees(two.clients["dave"], user=two.ids["carol"]) == (3, {"THEIRS"})
    assert sees(two.clients["dave"]) == (0, set())


def test_perf_tenancy_deleted_run(two: SimpleNamespace, writer: Writer) -> None:
    def delete(conn: Any) -> None:  # the flag alone: the rows stay, and no query sees them
        conn.execute(update(runs).where(runs.c.id == two.mine).values(deleted_at=NOW))

    writer.submit(delete).result()
    assert sees(two.clients["alice"]) == (0, set())
    assert two.mine not in two.clients["alice"].get(FACETS).text


def test_perf_tenancy_moved_run(two: SimpleNamespace, writer: Writer) -> None:
    """A run moved to another owner leaves the old one's figures at once."""

    def move(conn: Any) -> None:
        conn.execute(
            update(runs).where(runs.c.id == two.mine).values(owner_principal_id=two.ids["carol"])
        )
        measures.sync_run(conn, two.mine)

    writer.submit(move).result()
    assert sees(two.clients["alice"]) == (0, set())
    assert sees(two.clients["carol"]) == (5, {"MINE", "THEIRS"})


def test_perf_tenancy_token(two: SimpleNamespace) -> None:
    """A `runs:read` token reads what its owner reads, no more; `runs:launch` alone, nothing.
    Tokens have no project restriction in this version."""
    alice = two.clients["alice"]
    reader = bearer(alice, mint(alice, "runs:read")["token"])
    assert sees(reader) == (2, {"MINE"})
    hidden(reader, two.theirs, user=two.ids["carol"])
    launcher = bearer(alice, mint(alice, "runs:launch")["token"])
    for route in ROUTES:
        assert launcher.get(route).status_code == 403
        assert bearer(alice, None).get(route).status_code == 401


# --- GET /runs/{id}/tasks?sort= --------------------------------------------------------------


def pages(client: TestClient, limit: int = 2, **params: Any) -> list[str]:
    found: list[str] = []
    cursor = None
    for _ in range(20):
        query = {"limit": limit, **params, **({"cursor": cursor} if cursor else {})}
        body = get(client, f"{API}/runs/{RUN}/tasks", **query)
        found += [t["id"] for t in body["items"]]
        if (cursor := body["next"]) is None:
            return found
    raise AssertionError("no last page")


def test_tasks_sort(seeded: TestClient, writer: Writer) -> None:
    seed(writer, RUN, [0.2], key="z")  # a tie with tsk_a00001: by task ID
    ids = ["tsk_a00000", "tsk_a00001", "tsk_z00000", "tsk_a00002", "tsk_a00003"]
    expected = [*ids, "tsk_b00000", "tsk_a00004"]  # no measure last
    for sort in ("cpu_eff", "mem_eff"):
        assert pages(seeded, sort=sort) == expected
    assert pages(seeded, sort="cpu_eff", process="ALIGN") == ["tsk_b00000"]
    assert pages(seeded) == sorted(expected)  # the default order is unchanged


def test_tasks_sort_takes_the_last_attempt(seeded: TestClient, writer: Writer) -> None:
    def retry(conn: Any) -> None:
        conn.execute(
            insert(attempts).values(
                id="att_a00000_2",
                created_at=NOW,
                task_id="tsk_a00000",
                n=2,
                launch_n=1,
                state="running",
            )
        )

    writer.submit(retry).result()
    assert pages(seeded, sort="cpu_eff")[-2:] == ["tsk_a00000", "tsk_a00004"]


def test_tasks_sort_cursor(seeded: TestClient) -> None:
    route = f"{API}/runs/{RUN}/tasks"
    plain = get(seeded, route, limit=2)["next"]
    by_cpu = get(seeded, route, limit=2, sort="cpu_eff")["next"]
    for params in (
        {"cursor": by_cpu},
        {"cursor": by_cpu, "sort": "mem_eff"},
        {"cursor": plain, "sort": "cpu_eff"},
    ):
        found = seeded.get(route, params=params)
        assert [e["field"] for e in found.json()["errors"]] == ["cursor"], (params, found.text)
    bad = seeded.get(route, params={"sort": "wait_s"})
    assert [e["field"] for e in bad.json()["errors"]] == ["sort"]
