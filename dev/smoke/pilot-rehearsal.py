"""The pilots' path, walked once on one machine (docs/research/pilot-path-2026-12-25.md).

A central-mode server on 127.0.0.1 with its own folders; an invited user without the admin role;
the real `spectio runner connect` as a separate process with an empty home; a launch of
`nextflow-io/hello` on the compute of `--compute` (default `local`); the wait for its end; its log
read through the runner.

With `--compute slurm` the runner is set up for SLURM (its built-in compute, the site's default
partition unless `SPECTIO_SLURM_PARTITION` or `SPECTIO_SLURM_ACCOUNT` say otherwise), and the last
lines count the jobs. Run it then from a folder that the compute nodes see (`TMPDIR`).

It does not show real SSO (the sessions are minted in the server's process) or the ingress.
It needs Linux (the runner reads `/proc`), `nextflow`, Java, tmux and the network. Every
wait has a time limit, it stops only the processes it started, and it deletes its folders
(`--keep` leaves them).

`--runner-spectio PATH` starts another install's `spectio` as the runner (a Git install, say). The
runner then uses the engine plugins of that install; the script builds none.

    .venv/bin/python dev/smoke/pilot-rehearsal.py [--compute slurm] [--keep] [--runner-spectio PATH]
"""
# a script of checks that starts its own processes
# ruff: noqa: S101, S603, S607

import argparse
import logging
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

PIPELINE = "https://github.com/nextflow-io/hello"
EMAIL = "pilot@example.org"
TERMINAL = {"succeeded", "failed", "cancelled", "lost"}
STEPS = (
    "central server starts",
    "admin invites a user",
    "invited user is signed in, without the admin role",
    "user gets a registration token",
    "runner connects from an empty home",
    "the compute is offered",
    "launch of a Git pipeline is accepted",
    "run succeeds",
    "log is read through the runner",
    "log is read as the run page reads it",
)


def wait(what: str, seconds: float, check: Callable[[], Any]) -> Any:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if found := check():
            return found
        time.sleep(0.5)
    raise TimeoutError(f"{what}: nothing after {seconds:.0f} s")


def ok(response: Any, *statuses: int) -> Any:
    if response.status_code not in statuses:
        raise AssertionError(f"{response.status_code} {response.text[:600]}")
    return response


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


def build_bridges(out: Path, env: dict[str, str]) -> None:
    """What an installed wheel carries (hatch_build.py) and an editable checkout does not."""
    bridges = Path(__file__).resolve().parents[2] / "engine-bridges"
    build = ["bash", str(bridges / "nf-spectio" / "build.sh"), str(out)]
    subprocess.run(build, env=env, check=True, timeout=300)
    logger = "snakemake_logger_plugin_spectio"
    shutil.copytree(bridges / "snakemake-logger-plugin-spectio" / logger, out / logger)


def rehearse(
    root: Path, node: Path, compute: str, passed: list[str], spectio: Path | None
) -> tuple[str, int]:
    """The run's last state and its jobs; `passed` collects the steps that passed, as they do.
    `node` is a folder on this machine's own disk: the database may not be on a network file
    system, and the head's tmux server is not the user's."""
    homes = {name: root / name for name in ("server-home", "runner-home", "data", "tmp")}
    for folder in homes.values():
        folder.mkdir(mode=0o700)
    slurm = {n: v for n, v in os.environ.items() if n.startswith("SPECTIO_SLURM_")}
    os.environ.pop("TMUX", None)
    os.environ["TMUX_TMPDIR"] = str(node)
    port = free_port()
    for name in [n for n in os.environ if n.startswith(("SPECTIO_", "NXF_"))]:
        del os.environ[name]
    base_env = dict(os.environ, TMPDIR=str(homes["tmp"]))
    os.environ.update(
        HOME=str(homes["server-home"]),
        SPECTIO_AUTH_MODE="central",
        SPECTIO_CONFIG=str(root / "server.toml"),
        SPECTIO_DATA_DIR=str(homes["data"]),
        SPECTIO_DB_DIR=str(node / "db"),
        SPECTIO_RUNS_ROOT=str(root / "server-runs"),
        SPECTIO_PORT=str(port),
    )
    (root / "server-runs").mkdir(mode=0o700)
    (node / "db").mkdir(mode=0o700)
    if spectio is None:  # else the runner's own install carries the engine plugins
        build_bridges(root / "bridges", base_env)

    # imported here: they read HOME and SPECTIO_*
    import httpx2 as httpx
    from sqlalchemy import select

    from spectio.config import Settings
    from spectio_server.auth.middleware import cookie_name
    from spectio_server.serve import started
    from spectio_server.store.schema import users

    origin = f"http://127.0.0.1:{port}"
    runner: subprocess.Popen[bytes] | None = None
    runner_log = root / "runner.log"
    run_id = ""
    state = "not launched"
    jobs = 0
    with started(Settings()) as server:
        thread = threading.Thread(target=server.run, daemon=True)
        thread.start()
        app = server.uvicorn.config.app
        clients = []

        def browser(principal: str) -> Any:
            """The only shortcut: a session minted here, where SSO would set it."""
            client = httpx.Client(base_url=origin, headers={"Origin": origin}, timeout=30)
            client.cookies.set(
                cookie_name(f"127.0.0.1:{port}"), app.state.sessions.create(principal)
            )
            clients.append(client)
            return client

        def step(n: int) -> None:
            passed.append(STEPS[n])
            print(f"ok   {STEPS[n]}", flush=True)

        try:
            wait("server", 30, lambda: server.uvicorn.started)
            step(0)
            with app.state.writer.engine.connect() as conn:
                admin_id = conn.execute(
                    select(users.c.principal_id).where(users.c.instance_role == "admin")
                ).scalar_one()
            admin = browser(admin_id)
            invited = ok(admin.post("/api/v1/admin/users", json={"email": EMAIL}), 201).json()
            step(1)
            user = browser(invited["principal_id"])
            assert invited["instance_role"] == "user", invited
            ok(user.get("/api/v1/me"), 200)
            ok(user.get("/api/v1/admin/users"), 403)
            step(2)
            token = ok(user.post("/api/v1/runners:register-token", json={}), 201).json()["token"]
            step(3)

            # engines come from the user's login shell (`bash -l`), as on a login node
            tools = Path(str(shutil.which("nextflow"))).parent
            (homes["runner-home"] / ".profile").write_text(f'export PATH="{tools}:$PATH"\n')
            env = dict(
                base_env,
                **slurm,
                TMUX_TMPDIR=str(node),
                HOME=str(homes["runner-home"]),
                SPECTIO_RUNNER_TOKEN=token,
            )
            if spectio is None:
                env["SPECTIO_BRIDGES_DIR"] = str(root / "bridges")
            exe = spectio or Path(sys.executable).parent / "spectio"
            with runner_log.open("wb") as log:
                runner = subprocess.Popen(
                    [str(exe), "runner", "connect", origin],
                    env=env,
                    cwd=homes["runner-home"],
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    start_new_session=True,
                )

            def connected() -> bool:
                assert runner is not None and runner.poll() is None, "the runner process ended"
                items = ok(user.get("/api/v1/runners"), 200).json()["runners"]
                return any(r["online"] for r in items)

            wait("runner", 60, connected)
            step(4)
            computes = wait(
                "computes",
                30,
                lambda: (r := user.get("/api/v1/computes")).status_code == 200 and r.text,
            )
            assert f'"{compute}"' in computes, computes[:600]
            step(5)

            body = {
                "workflow": {"location": PIPELINE, "revision": "master", "engine": "nextflow"},
                "execution_profile": compute,
            }
            run_id = ok(user.post("/api/v1/runs", json=body), 201, 202).json()["id"]
            step(6)

            def ended() -> Any:
                nonlocal state
                run = ok(user.get(f"/api/v1/runs/{run_id}"), 200).json()
                if run["state"] != state:
                    state = run["state"]
                    print(f"     run {state}", flush=True)
                return run if state in TERMINAL else None

            try:  # a first launch: room for Nextflow to fetch what it needs
                run = wait("run", 2400 if compute == "slurm" else 240, ended)
                assert state == "succeeded", run.get("failure")
                step(7)
            except (AssertionError, TimeoutError) as exc:
                print(f"FAIL {STEPS[7]}: {state}: {exc}", flush=True)

            if compute == "slurm":  # one SLURM job per task that has a SLURM panel
                tasks = ok(user.get(f"/api/v1/runs/{run_id}/tasks?limit=200"), 200).json()
                jobs = sum(1 for task in tasks["items"] if task["slurm"])
            try:
                head = wait(
                    "head.out",
                    30,
                    lambda: (
                        (
                            r := user.get(
                                f"/api/v1/runs/{run_id}/runner-file",
                                params={"path": ".spectio/head.out"},
                            )
                        ).status_code
                        == 200
                        and r.text
                    ),
                )
                assert state != "succeeded" or "world" in head, head[-600:]
                step(8)
                print(f"     head.out holds the pipeline's greeting: {'world' in head}")
            except (AssertionError, TimeoutError) as exc:
                print(f"FAIL {STEPS[8]}: {exc}", flush=True)
            page = user.get(f"/api/v1/runs/{run_id}/logs", params={"source": "head-out"})
            if page.status_code == 200 and page.text:
                step(9)
            else:
                print(f"FAIL {STEPS[9]}: {page.status_code} {page.text[:300]}", flush=True)
        except Exception as exc:
            last = passed[-1] if passed else "the start"
            print(f"FAIL after {last}: {type(exc).__name__}: {exc}", flush=True)
        finally:
            if run_id and state not in TERMINAL:  # so that no head outlives the runner
                try:
                    clients[-1].post(f"/api/v1/runs/{run_id}:cancel", json={})
                    time.sleep(10)
                except httpx.HTTPError as exc:
                    print(f"     cancel failed: {exc}")
            if run_id and shutil.which("tmux"):  # the head's session, should the cancel miss it
                subprocess.run(
                    ["tmux", "kill-session", "-t", f"=spectio-{run_id}"],
                    capture_output=True,
                    timeout=10,
                )
            if runner is not None and runner.poll() is None:
                runner.send_signal(signal.SIGINT)
                try:
                    runner.wait(20)
                except subprocess.TimeoutExpired:
                    os.killpg(runner.pid, signal.SIGKILL)
                    runner.wait(10)
            if len(passed) < len(STEPS) and runner_log.exists():
                print("--- runner log, last lines ---")
                print("\n".join(runner_log.read_text(errors="replace").splitlines()[-25:]))
            for client in clients:
                client.close()
            # the runner's open long poll is cut at shutdown: its traceback says nothing
            logging.getLogger("uvicorn.error").disabled = True
            server.uvicorn.should_exit = True
            server.stop.set()
            thread.join(20)
    return state, jobs


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--compute", choices=("local", "slurm"), default="local")
    parser.add_argument("--keep", action="store_true", help="leave the folders")
    parser.add_argument("--runner-spectio", type=Path, help="the runner's `spectio` executable")
    args = parser.parse_args()
    if shutil.which("nextflow") is None:
        print("nextflow is not on PATH: this rehearsal runs a real Nextflow pipeline")
        return 2
    root = Path(tempfile.mkdtemp(prefix="spectio-rehearsal-")).resolve()
    node = Path(tempfile.mkdtemp(prefix="spectio-node-", dir="/tmp")).resolve()
    passed: list[str] = []
    state, jobs = "not launched", 0
    try:
        state, jobs = rehearse(
            root, node, args.compute, passed, args.runner_spectio and args.runner_spectio.absolute()
        )
    finally:
        shutil.rmtree(node, ignore_errors=True)
        if args.keep:
            print(f"kept: {root}")
        else:
            shutil.rmtree(root, ignore_errors=True)
        outcome = "succeeded" if state == "succeeded" else "failed"
        print(f"Rehearsal: {len(passed)}/{len(STEPS)} steps, engine nextflow, run {outcome}")
        if args.compute == "slurm":
            print(f"Real SLURM: run {outcome}, {jobs} jobs")
    return 0 if len(passed) == len(STEPS) else 1


if __name__ == "__main__":
    sys.exit(main())
