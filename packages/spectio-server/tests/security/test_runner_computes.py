"""Computes of the user's own runner (api §5.13): central mode reads them over the channel.

Alice's runner is set up with SLURM and Bob's is not. Each sees only their own, a launch by
Alice on `slurm` reaches her runner with a SLURM snapshot, and an offline or missing runner is
refused. The server's own files are never used."""

from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any, Literal

import pytest

from spectio.computes import COMPUTES, PROFILES, runner_view
from spectio.config import Settings

from ..api.conftest import SYNTHETIC, settled
from .test_runner_binding import RUNS, central, command_of  # noqa: F401 - `central` is a fixture

API = "/api/v1"
SERVER_FILE = """[computes.servers-own]
executor = "local"
"""


@pytest.fixture
def two(
    central: SimpleNamespace,  # noqa: F811
    settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[SimpleNamespace]:
    """Alice's runner: SLURM and a compute of her own file. Bob's: local only, his own file."""
    # the test machine stands for a runner on a cluster: it has `sbatch`
    monkeypatch.setattr("spectio.computes._sbatch_found", lambda: True)
    path = COMPUTES.path()
    views = {}
    executors: tuple[tuple[str, Literal["slurm", "local"]], ...] = (
        ("alice", "slurm"),
        ("bob", "local"),
    )
    for name, executor in executors:
        runner = settings.model_copy(deep=True)
        runner.executor = executor
        runner.slurm.partition = "htc" if executor == "slurm" else None
        path.write_text(f"""[computes.{name}-box]
executor = "local"

[computes.{name}-secret]
executor = "local"
env = {{APPTAINERENV_API_TOKEN = "s3cr3t-{name}"}}
""")
        path.chmod(0o600)
        views[name] = runner_view(runner)
    path.write_text(SERVER_FILE)  # what the server itself holds is nobody's
    for name, view in views.items():
        person = getattr(central, name)
        person.connect()
        person.view = view
    yield central
    path.unlink()


def names(person: Any, route: str) -> set[str]:
    with person.answering():
        answer = person.browser.get(f"{API}/{route}")
    assert answer.status_code == 200, answer.text
    return {item["name"] for item in answer.json()["items"]}


def test_each_user_sees_only_their_runners_computes(two: SimpleNamespace) -> None:
    assert names(two.alice, "computes") == {"slurm", "local", "alice-box", "alice-secret"}
    assert names(two.bob, "computes") == {"local", "bob-box", "bob-secret"}
    assert names(two.alice, "execution-profiles") == {"slurm", "local"}
    assert names(two.bob, "execution-profiles") == {"local"}


def test_no_secret_of_a_compute_goes_through_the_channel(two: SimpleNamespace) -> None:
    assert "s3cr3t" not in str(two.alice.view)
    with two.alice.answering():
        answer = two.alice.browser.get(f"{API}/computes/alice-secret").json()
    assert answer["usable"] is False and "secret" in answer["unusable_reason"]


def launch(person: Any, profile: str) -> Any:
    body = {
        "workflow": {"location": str(SYNTHETIC / "nextflow"), "engine": "nextflow"},
        "execution_profile": profile,
    }
    with person.answering():
        return settled(person.browser, person.browser.post(RUNS, json=body))


def test_a_launch_on_slurm_reaches_the_users_runner_with_a_slurm_snapshot(
    two: SimpleNamespace,
) -> None:
    response = launch(two.alice, "slurm")
    assert response.status_code == 201, response.text
    environment = command_of(two, response.json()["id"]).payload["environment"]
    assert (environment["executor"], environment["slurm"]["partition"]) == ("slurm", "htc")
    assert [c["id"] for c in two.alice.poll()["commands"]]


def test_a_user_without_slurm_cannot_launch_on_it(two: SimpleNamespace) -> None:
    response = launch(two.bob, "slurm")
    assert response.status_code == 422, response.text


def test_default_is_the_first_usable_profile(
    two: SimpleNamespace, settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("spectio.computes._sbatch_found", lambda: False)
    runner = settings.model_copy(deep=True)
    runner.executor = "slurm"
    runner.slurm.partition = "htc"
    two.alice.view = runner_view(runner)
    with two.alice.answering():
        listed = two.alice.browser.get(f"{API}/execution-profiles").json()
    assert listed["default"] == "local"
    assert [p["name"] for p in listed["items"] if p["default"]] == ["local"]

    body = {"workflow": {"location": str(SYNTHETIC / "nextflow"), "engine": "nextflow"}}
    with two.alice.answering():
        response = settled(two.alice.browser, two.alice.browser.post(RUNS, json=body))
    assert response.status_code == 201, response.text
    environment = command_of(two, response.json()["id"]).payload["environment"]
    assert environment["executor"] == "local"


@pytest.mark.parametrize("route", ["computes", "execution-profiles"])
def test_an_offline_runner_is_503(two: SimpleNamespace, route: str) -> None:
    two.app.state.channel._seen.clear()
    answer = two.alice.browser.get(f"{API}/{route}")
    assert answer.status_code == 503
    assert answer.json()["type"] == "/problems/runner-offline"


def test_an_offline_runner_refuses_a_launch(two: SimpleNamespace) -> None:
    two.app.state.channel._seen.clear()
    body = {"workflow": {"location": str(SYNTHETIC / "nextflow"), "engine": "nextflow"}}
    answer = two.alice.browser.post(RUNS, json=body)
    assert answer.status_code == 503, answer.text


def test_no_runner_is_409(two: SimpleNamespace) -> None:
    body = {"workflow": {"location": str(SYNTHETIC / "nextflow"), "engine": "nextflow"}}
    for answer in (
        two.carol.browser.get(f"{API}/computes"),
        two.carol.browser.post(RUNS, json=body),
    ):
        assert answer.status_code == 409, answer.text
        assert answer.json()["type"] == "/problems/no-runner-connected"


@pytest.mark.parametrize(
    ("method", "route", "body"),
    [
        ("post", "computes", {"name": "mine", "executor": "local"}),
        ("put", "computes/alice-box", {"name": "alice-box", "executor": "local"}),
        ("delete", "computes/alice-box", None),
        ("post", "execution-profiles", {"name": "mine", "compute": "local"}),
        ("put", "execution-profiles/mine", {"name": "mine", "compute": "local"}),
        ("delete", "execution-profiles/mine", None),
    ],
)
def test_writes_are_refused_and_the_servers_files_are_left_alone(
    two: SimpleNamespace, method: str, route: str, body: dict[str, str] | None
) -> None:
    answer = two.alice.browser.request(method.upper(), f"{API}/{route}", json=body)
    assert answer.status_code == 409, answer.text
    assert answer.json()["type"] == "/problems/runner-files-read-only"
    assert COMPUTES.path().read_text() == SERVER_FILE
    assert not PROFILES.path().exists()


@pytest.mark.parametrize(
    "route",
    ["computes/local/rules/nextflow", "computes/local/engine-settings/nextflow"],
)
def test_only_an_admin_writes_the_shared_config_layers(two: SimpleNamespace, route: str) -> None:
    answer = two.alice.browser.put(f"{API}/{route}", json={}, headers={"If-Match": '"x"'})
    assert answer.status_code == 403, answer.text
