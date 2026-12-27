"""The FastAPI app of `spectio serve` (P1 Tasks 11, 12, 17 and 18).

Every request needs the session of the token link (dev-env §15.3 req. 2, `auth`, P1 Task 12).
On a TCP port the API is served in local mode only (`spectio init --local`; inbox #86), on a
machine that does not look like a cluster node or a shared one (`shared_host`, SEC-P3T17-06:
kind `local` is a configuration value, which can be set on a login node); elsewhere every
`/api/v1` path answers 404 with the reason. On SLURM and shared hosts `spectio serve` listens
on a Unix socket in its 0700 database directory instead (`on_socket`), where the kernel refuses
other users at `connect`, and the API is mounted there (inbox #109 rule 5, Thomas 2026-11-08;
FU-P3-72): another user can reach a loopback port of the same node, never that socket.
The Host allow-list (dev-env §15.3 req. 4, `auth.host`),
the cross-site check (`api.browser`), the session and the write checks (req. 7, `auth.writes`)
run on every request, in that order. The generated docs stay off: the
OpenAPI document is a file, `openapi/0.0.1.json`, written from `app.openapi()` (Task 18), with
typed responses (`api.models`, FU-P3-21).

The screens (`web/dist`, Task 19) follow the API's rule: served at `/` when the API is mounted,
else `/` stays this plain page and says why (`static`), behind the session too.
"""

import os
import pwd
import shutil
import time
from datetime import timedelta
from functools import partial
from importlib.metadata import version
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import JSONResponse, PlainTextResponse

from spectio import envfile
from spectio.catalog import KIND as CATALOG
from spectio.catalog import catalog_path
from spectio.computes import COMPUTES, PROFILES
from spectio.config import Settings
from spectio.configlayers import ENGINE_SETTINGS, RULES, RUN_SETTINGS
from spectio.envfile import environments_path
from spectio.runner.depictio import ingest
from spectio_server import authz, health, metrics, runner_routes, static, targets
from spectio_server.api import (
    admin_audit,
    admin_groups,
    admin_health,
    admin_users,
    browse_paths,
    browser,
    cancel,
    catalog,
    cluster,
    computes,
    configlayers,
    configlint,
    configpreview,
    depictio,
    environments,
    extras,
    gates,
    git_guard,
    graph,
    logs,
    me,
    me_avatar,
    notifications,
    performance,
    performance_across,
    problems,
    provenance,
    refs,
    registries,
    relaunch,
    results,
    ro_crate,
    run_history,
    run_shares,
    runs_manage,
    runs_read,
    runs_write,
    stream,
    taskfiles,
    tokens,
    workdir,
    workflows,
)
from spectio_server.auth import host, middleware, oidc_routes, routes, writes
from spectio_server.auth.central import Central
from spectio_server.auth.oidc import Oidc
from spectio_server.auth.runner_credentials import RunnerCredentials
from spectio_server.auth.secrets import ServerKey, SessionStore, TicketStore
from spectio_server.cluster import Facts
from spectio_server.depictio import ByRunner, Depictio, Sent
from spectio_server.failure import Accounting, Measures
from spectio_server.files.channel import ChannelFiles
from spectio_server.files.pool import FilePool
from spectio_server.preparing import Preparing
from spectio_server.registries import Registries
from spectio_server.sink import StoreSink
from spectio_server.stall import StallWatch
from spectio_server.store.writer import Writer

PLACEHOLDER = "Spectio {version} is running.\n{why}\n"
API = "/api/v1"
API_VERSION = "0.0.1"  # the API document's version, not the package's: a release bump keeps it
# inbox #109 rule 5, Thomas 2026-11-08: never on a TCP port on SLURM and shared hosts
NO_API = (
    "The API is served on a TCP port only in local mode (spectio init --local), on a machine "
    "only you use: on a cluster or another shared host, other users could reach its port, so "
    "spectio serve serves it there on a Unix socket in its 0700 database directory."
)

SLURM_CONF_FILE = Path("/etc/slurm/slurm.conf")
PROC = Path("/proc")
NOBODY = 65534


def _a_person(uid: int) -> bool:
    """A uid with a user account (local or from the directory, NSS): not a container's
    unnamed service."""
    try:
        pwd.getpwuid(uid)
    except KeyError:
        return False
    return True


def shared_host() -> str | None:
    """Why this machine looks like a cluster node or one other people use, or None. Best effort:
    a /proc mounted with hidepid hides the other users' processes."""
    if os.environ.get("SLURM_CONF"):
        return "SLURM_CONF is set"
    if SLURM_CONF_FILE.exists():
        return f"{SLURM_CONF_FILE} exists"
    if shutil.which("sinfo"):
        return "sinfo is on PATH"
    me = os.getuid()
    for status in PROC.glob("[0-9]*/status"):
        try:
            line = next(x for x in status.read_text().splitlines() if x.startswith("Uid:"))
        except (OSError, StopIteration):  # the process ended meanwhile
            continue
        uid = int(line.split()[1])
        if uid >= 1000 and uid not in (me, NOBODY) and _a_person(uid):
            return f"a process of uid {uid} runs here"
    return None


def no_api_reason(settings: Settings) -> str | None:
    """Why the `/api/v1` routers may not be mounted on a TCP port here, or None when they may:
    `spectio serve` then listens on a Unix socket instead. Central mode (P4 §0) is the server
    other people reach on a port, behind its ingress: its API is always mounted."""
    if os.environ.get("SPECTIO_AUTH_MODE") == authz.CENTRAL:
        return None
    if settings.executor != "local":
        return NO_API
    shared = shared_host()
    if shared is not None:
        return f"This machine looks shared ({shared}): {NO_API}"
    return None


def create_app(
    settings: Settings,
    writer: Writer,
    web_dir: Path = static.DIST,
    files: FilePool | None = None,
    accounting: Accounting | None = None,
    server_key: ServerKey | None = None,
    on_socket: bool = False,
) -> FastAPI:
    """The app; `files` is the pool the routes read run files in, `accounting` the server's
    one gate to `sacct` (each made from the settings when None), `server_key` the key of
    `auth/links` (one kept in memory only when None). `on_socket`: served on the Unix socket of
    `spectio serve`, so the API is mounted; on TCP, `no_api_reason` decides."""
    app = FastAPI(
        title="Spectio",
        version=API_VERSION,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
    )
    app.state.settings = settings
    app.state.started = time.monotonic()  # admin §3.5: the runners' grace after a start
    app.state.health_pools = {}  # admin §3.5: one per check that may hang
    app.state.writer = writer
    # api §5.16: the background preparations of the runs `POST /runs` answered `202` for
    app.state.preparing = Preparing(writer)
    # P4 §0: `single` (the default: one implicit user who owns everything) or central mode, where
    # `authz` checks every route family and the settings of `auth.central` apply (a bad one
    # refuses to start). They are read from the environment, as the mode always was.
    app.state.auth_mode = os.environ.get("SPECTIO_AUTH_MODE", authz.SINGLE)
    if app.state.auth_mode not in (authz.SINGLE, authz.CENTRAL):
        raise ValueError(f"SPECTIO_AUTH_MODE must be {authz.SINGLE} or {authz.CENTRAL}")
    app.state.central = (
        Central.from_env(os.environ) if app.state.auth_mode == authz.CENTRAL else None
    )
    if app.state.central is not None:
        app.state.oidc = Oidc(app.state.central.providers)
    # T5: the Git fetch guard, central mode only (set on every start: a single-mode app clears it)
    git_guard.GUARD = (
        git_guard.Guard.from_env(os.environ) if app.state.central is not None else None
    )
    app.state.files = FilePool() if files is None else files  # dev-env §15.3 req. 13
    app.state.home = extras.home_roots()  # read once, from the password database (api §5.7)
    app.state.imaging_slots = results.ImagingSlots(results.IMAGING_SLOTS)  # api §5.3.1
    # dev-env §15.3 req. 15: its thread starts on the first job asked
    app.state.accounting = Accounting.from_settings(settings) if accounting is None else accounting
    # api §5.5: what `sacct` answers is also kept with the attempt's measures
    app.state.accounting.on_rows = lambda run_id, rows: writer.submit(
        partial(metrics.apply_sacct, run_id=run_id, found=rows)
    )

    def notify_page(run_id: str) -> None:
        if stream := getattr(app.state, "stream", None):  # made later, on the socket only
            stream.notify({run_id: set()})  # the run's page re-reads it (api §8.3)

    # schedulers §3.9: the stall watch, a poller of the accounting thread (FU-P3-126); its
    # `submit` moves a queued attempt to running through the one writer (#385)
    app.state.stall = StallWatch.from_settings(
        settings, app.state.accounting, notify=notify_page, submit=writer.submit
    )
    app.state.accounting.pollers.append(app.state.stall)
    app.state.depictio = None  # api §13.3: this server sends nothing to depictio
    if settings.depictio.command and app.state.auth_mode == authz.SINGLE:

        def beside(
            _run_id: str, _by: str, results: str, project: str, template: str | None
        ) -> Sent:
            return ingest(settings.depictio, results, project, template)

        app.state.depictio = Depictio(
            settings.depictio, beside, partial(refs.save_refs, app.state), notify_page
        )
    app.state.measures = Measures()  # benchmarks of ended attempts, read once (CR-P3T34-01)
    app.state.perf_slots = performance_across.Slots()  # api §5.5: the across-runs queries at once
    app.state.engine_versions = workflows.EngineVersions(settings)
    app.state.target_engine = targets.login_engine(settings)  # api §5.10; replaced in tests
    app.state.server_key = server_key or ServerKey.new()
    app.state.tickets = TicketStore()
    app.state.sessions = SessionStore(
        writer,
        timedelta(days=settings.auth.session_idle_days),
        timedelta(days=settings.auth.session_max_days),
    )
    problems.install(app)
    # Starlette runs the last middleware installed first: Host, cross-site, session, writes
    writes.install(app)  # last, the session-exempt writes included: Origin and JSON (§15.3 req. 7)
    middleware.install(app)  # a session on every request but four (§15.3 req. 2)
    browser.install(app)  # no cross-site request, a GET included (§15.3 req. 7, SEC-P3T17-02)
    host.install(app)  # first, the bootstrap routes included: the Host allow-list (§15.3 req. 4)
    app.include_router(routes.pages)
    app.include_router(health.router)  # the probes, outside the API prefix (admin §3.5)
    app.include_router(routes.router, prefix=API)
    if app.state.central is not None:
        app.include_router(oidc_routes.router, prefix=API)
        # P4 §3: each user's runner binds to its owner and talks over this outgoing channel
        app.state.runner_credentials = RunnerCredentials(writer)
        app.state.channel = ChannelFiles()
        app.state.runner_sink = StoreSink(
            writer,
            settings.runs_root,
            settings.data_dir / "overlays",
            settings.data_dir,
            queue_watched=settings.slurm.squeue is not None,
            central=True,
        )
        if settings.depictio.url and app.state.central.depictio_key:
            by_runner = ByRunner(
                settings.depictio.url,
                app.state.central.depictio_key,
                settings.depictio.timeout_s,
                writer.engine,
                app.state.channel,
                partial(runner_routes.owner_runner, app.state),
            )
            app.state.depictio = Depictio(
                settings.depictio, by_runner, partial(refs.save_refs, app.state), notify_page
            )
        app.include_router(runner_routes.router)  # `/runner/*`: the credential, not the session
        for channel_router in (runner_routes.api_router, runner_routes.files_router):
            app.include_router(channel_router, prefix=API)

    # one scan, on TCP only: the start text reads it back (CR-P3T17-04)
    reason = None if on_socket else no_api_reason(settings)
    app.state.no_api = reason
    if reason is None and static.built(web_dir):
        static.install(app, web_dir)
    else:
        why = static.NOT_BUILT if reason is None else f"{reason} The screens are served with it."
        page = PLACEHOLDER.format(version=version("spectio"), why=why)

        @app.get("/", response_class=PlainTextResponse, include_in_schema=False)
        def home() -> str:
            return page

    if reason is None:
        app.state.stream = stream.Stream(writer.engine, central=app.state.auth_mode != authz.SINGLE)
        writer.on_commit = app.state.stream.notify  # the writer thread, after each commit
        # relaunch first: `GET /runs/{id}:launch-template` before `GET /runs/{run_id}`
        app.state.reports = {}  # the reports of ended runs (P1 Task 31)
        app.state.follows = logs.Follows()  # dev-env §15.3 req. 14
        # §15.3 req. 18; `environments.toml` is read only, once, to migrate it (#408)
        app.state.environments = environments.Store(
            environments_path(), envfile.ENVIRONMENTS, "environment"
        )
        app.state.computes = environments.Store(COMPUTES.path(), COMPUTES, "compute")
        app.state.profiles = environments.Store(PROFILES.path(), PROFILES, "execution-profile")
        app.state.migrated = False
        app.state.catalog = environments.Store(catalog_path(), CATALOG, "catalog")  # api §5.6
        app.state.registries = Registries(settings.data_dir / "registries")  # next-wave T4
        app.state.engine_settings = environments.Store(
            ENGINE_SETTINGS.path(), ENGINE_SETTINGS, "engine-settings"
        )
        app.state.run_settings = environments.Store(
            RUN_SETTINGS.path(), RUN_SETTINGS, "run-settings"
        )
        app.state.rules = environments.Store(RULES.path(), RULES, "rules")
        app.state.cluster = Facts(settings)  # #401
        routers = (
            graph,  # `/workflows:graph` before any `/workflows/{…}`
            gates,
            cancel,  # `/runs/{…}:cancel` before the `/runs/{…}` routes of the modules below
            workflows,
            runs_write,
            runs_manage,
            relaunch,
            runs_read,
            performance,  # api §5.5
            performance_across,  # api §5.5, across runs
            logs,
            taskfiles,
            results,
            provenance,
            ro_crate,
            workdir,
            computes,
            configlayers,  # api §5.14: the engine settings, run settings and admin rules
            configlint,  # api §5.14: config:format and config:lint
            configpreview,  # api §5.14: launch:config-preview
            browse_paths,  # next-wave T4: Browse for a path parameter
            catalog,
            registries,  # next-wave T4: nf-core and the Snakemake workflow catalog
            run_shares,
            refs,  # api §7: references to other tools, added after the launch
            depictio,  # `/runs/{…}:depictio`, api §13.3
            run_history,
            admin_groups,
            admin_audit,
            admin_users,
            admin_health,
            cluster,
            targets,
            me,
            me_avatar,
            tokens,
            notifications,
        )
        for module in (*routers, stream):
            app.include_router(module.router, prefix=API)
        # api §5.16: a restart finds the runs still `preparing` and prepares them again
        runs_write.resume_preparing(app)
    else:

        @app.api_route(API + "/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
        def absent(path: str) -> JSONResponse:
            return problems.problem(404, "not-found", "Not found", reason)

    return app
