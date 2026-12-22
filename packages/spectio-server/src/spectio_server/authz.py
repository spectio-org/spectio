"""Authorization (P4 plan §4): one function, `can(principal, action, resource)`, and one check
per route family, applied as a router dependency.

`single` mode short-circuits: one implicit user owns everything, exactly as before this change.
Central mode denies by default. An instance admin reads every run (decision 2026-12-22, inbox
#205) and changes none but their own: `write` is the owner's alone.

An invisible run answers `404`, not `403`, so a caller learns nothing of its existence; a run
the caller can see but not change answers `403`. List queries filter with `visible_runs`, the
same rule as `can` in SQL.
"""

from dataclasses import dataclass, field
from typing import Any

from fastapi import Request
from sqlalchemy import ColumnElement, Connection, Engine, or_, select

from spectio_server.api.problems import Problem, not_found
from spectio_server.store.schema import (
    catalog_entries,
    gates,
    group_members,
    principals,
    run_shares,
    runners,
    runs,
    tasks,
    users,
)

SINGLE = "single"
CENTRAL = "central"  # the settings of central mode: `auth.central`


@dataclass(frozen=True)
class Principal:
    """Who is asking: the session's principal, its instance role and the groups it belongs to.
    `single`: the one implicit user of single mode, to whom `can` answers yes."""

    id: str
    single: bool = False
    role: str = "user"
    groups: frozenset[str] = field(default_factory=frozenset)
    tutor_of: frozenset[str] = field(default_factory=frozenset)  # the groups where it is `tutor`


@dataclass(frozen=True)
class Run:
    """A run as `can` needs it: its owner, the groups it is shared with and the groups its owner
    belongs to (what a tutor of that group reads)."""

    id: str
    owner: str | None
    shared: frozenset[str]
    owner_groups: frozenset[str] = frozenset()


def can(principal: Principal, action: str, resource: Run) -> bool:
    """The one policy function (plan §4): `read` is the owner, any member of a group the run
    is shared with and a tutor of a group its owner belongs to (decision 2026-12-09); `write` is
    the owner alone, so a tutor cancels nothing; anything else is denied. An instance admin
    reads every run too, and writes only their own (decision 2026-12-22)."""
    if principal.single:
        return True
    if action == "read":
        return (
            principal.role == "admin"
            or resource.owner == principal.id
            or bool(principal.groups & resource.shared)
            or bool(principal.tutor_of & resource.owner_groups)
        )
    if action == "write":
        return resource.owner == principal.id
    return False


def visible_runs(principal: Principal) -> ColumnElement[bool] | None:
    """The `can(principal, 'read', …)` of a list query, as a WHERE clause; None in single mode
    and for an instance admin, who read every run."""
    if principal.role == "admin":
        return None
    return concerned_runs(principal)


def concerned_runs(principal: Principal) -> ColumnElement[bool] | None:
    """The runs that concern the caller whatever their instance role: their own, those shared with
    their groups and those of the members they tutor. An admin's bell keeps to these (decision
    2026-12-22); None in single mode."""
    if principal.single:
        return None
    return or_(
        runs.c.owner_principal_id == principal.id,
        runs.c.id.in_(
            select(run_shares.c.run_id).where(run_shares.c.group_id.in_(principal.groups))
        ),
        runs.c.owner_principal_id.in_(
            select(group_members.c.principal_id).where(
                group_members.c.group_id.in_(principal.tutor_of)
            )
        ),
    )


def implicit_user(engine: Engine) -> str:
    """The principal of the one implicit user of single mode: the row of `users`, or, in a
    database created before migration 0019, the oldest user principal."""
    with engine.connect() as conn:
        found = conn.execute(select(users.c.principal_id).limit(1)).scalar()
        if found is None:
            found = conn.execute(
                select(principals.c.id)
                .where(principals.c.kind == "user")
                .order_by(principals.c.created_at)
                .limit(1)
            ).scalar()
    if found is None:
        raise RuntimeError("no user principal: the boot creates one first")
    return str(found)


def _implicit(state: Any) -> str:
    try:
        return str(state.implicit_user)
    except AttributeError:
        found = implicit_user(state.writer.engine)
        state.implicit_user = found
        return found


def ticket_principal(state: Any, ticket: Any = None) -> str | None:
    """The principal a link exchange binds its new session to (plan §2). Single mode: the one
    implicit user, whoever minted the ticket. Central mode: the principal the ticket carries,
    when it is a live user, and, for a `bootstrap` ticket, an `admin` while the bootstrap link is
    on (`SPECTIO_BOOTSTRAP_LINK`); None otherwise, and the exchange refuses: a central session is
    never unbound."""
    if state.auth_mode == SINGLE:
        return _implicit(state)
    principal_id = getattr(ticket, "principal_id", None)
    if principal_id is None or getattr(ticket, "kind", None) not in ("bootstrap", "oidc"):
        return None
    if ticket.kind == "bootstrap" and not state.central.bootstrap_link:
        return None
    with state.writer.engine.connect() as conn:
        row = conn.execute(
            select(users.c.instance_role, users.c.disabled_at).where(
                users.c.principal_id == principal_id
            )
        ).first()
    if row is None or row.disabled_at is not None:
        return None
    if ticket.kind == "bootstrap" and row.instance_role != "admin":
        return None
    return str(principal_id)


def principal_for(state: Any, principal_id: str | None) -> Principal | None:
    """The principal of a live session (plan §4), or None when it names none, or a user who is
    unknown or disabled: the session middleware refuses those. Single mode answers the implicit
    user whoever the row names, since 0.0.1's sessions name no one."""
    if state.auth_mode == SINGLE:
        return Principal(id=principal_id or _implicit(state), single=True)
    if principal_id is None:
        return None
    with state.writer.engine.connect() as conn:
        row = conn.execute(
            select(users.c.instance_role, users.c.disabled_at).where(
                users.c.principal_id == principal_id
            )
        ).first()
        if row is None or row.disabled_at is not None:
            return None
        memberships = conn.execute(
            select(group_members.c.group_id, group_members.c.role).where(
                group_members.c.principal_id == principal_id
            )
        ).all()
        return Principal(
            id=principal_id,
            role=str(row.instance_role),
            groups=frozenset(m.group_id for m in memberships),
            tutor_of=frozenset(m.group_id for m in memberships if m.role == "tutor"),
        )


def owner_groups(conn: Connection, owner: str | None) -> frozenset[str]:
    """The groups a run's owner belongs to, whatever their role there."""
    if owner is None:
        return frozenset()
    return frozenset(
        conn.execute(
            select(group_members.c.group_id).where(group_members.c.principal_id == owner)
        ).scalars()
    )


def _run_resource(conn: Connection, run_id: str) -> Run | None:
    """The run as `can` needs it; None when it does not exist (or is deleted)."""
    row = conn.execute(
        select(runs.c.owner_principal_id).where(runs.c.id == run_id, runs.c.deleted_at.is_(None))
    ).first()
    if row is None:
        return None
    shared = frozenset(
        conn.execute(select(run_shares.c.group_id).where(run_shares.c.run_id == run_id)).scalars()
    )
    return Run(
        id=run_id,
        owner=row.owner_principal_id,
        shared=shared,
        owner_groups=owner_groups(conn, row.owner_principal_id),
    )


def check_run(request: Request) -> None:
    """The one check of every run-scoped route family (plan §4), a router dependency: the
    signed-in principal must be able to read the run a GET names, or write the one any other
    method names — `run_id` directly, or the `task_id` of a task-scoped route, looked up. An
    invisible or unknown run answers 404 (`runs_read.run_row`'s own text), so existence is not
    leaked; a run the caller can see but not change answers 403."""
    principal: Principal = request.state.principal
    if principal.single:
        return
    engine = request.app.state.writer.engine
    run_id = request.path_params.get("run_id")
    gate_id = request.path_params.get("gate_id")
    if run_id is None and gate_id is not None:  # a gate's route (T12): its run
        with engine.connect() as conn:
            found = select(gates.c.run_id).where(gates.c.id == gate_id)
            run_id = conn.execute(found).scalar()
        if run_id is None:
            return
        with engine.connect() as conn:
            hidden = _run_resource(conn, str(run_id))
        if hidden is None or not can(principal, "read", hidden):
            raise not_found(f"no gate {str(gate_id)[:64]!r}")  # as an unknown gate: no leak
    if run_id is None:  # a task-scoped route: its task's run (the route's own 404 when unknown)
        task_id = request.path_params.get("task_id")
        if task_id is None:
            return  # the family's route names no run (workflows:inspect): nothing to check
        with engine.connect() as conn:
            run_id = conn.execute(select(tasks.c.run_id).where(tasks.c.id == task_id)).scalar()
        if run_id is None:
            return
    with engine.connect() as conn:
        resource = _run_resource(conn, str(run_id))
    if resource is None:
        raise not_found(f"no run {str(run_id)[:64]!r}")
    if not can(principal, "read" if request.method == "GET" else "write", resource):
        if request.method != "GET" and can(principal, "read", resource):
            raise Problem(
                403, "forbidden", "Forbidden", f"run {resource.id[:64]!r} is not yours to change"
            )
        raise not_found(f"no run {resource.id[:64]!r}")


def check_runner(request: Request) -> None:
    """The one check of the computes and cluster families (plan §4): they serve the caller's
    own runner; a user with none connected is told so, with 409."""
    principal: Principal = request.state.principal
    if principal.single:
        return
    with request.app.state.writer.engine.connect() as conn:
        found = conn.execute(
            select(runners.c.id).where(runners.c.owner_principal_id == principal.id).limit(1)
        ).first()
    if found is None:
        raise Problem(
            409,
            "no-runner-connected",
            "No runner connected",
            "This instance serves computes to a user's own runner; connect one first.",
        )


def check_admin(request: Request) -> None:
    """The one check of the admin families (plan §4): instance admins alone manage the groups
    and publish to the shared catalog; in single mode the implicit user is the admin."""
    principal: Principal = request.state.principal
    if principal.single or principal.role == "admin":
        return
    raise Problem(403, "forbidden", "Forbidden", "This action is an instance administrator's alone")


def writable_catalog_entry(conn: Connection, principal: Principal, name: str) -> Any:
    """The entry a catalog write names (plan §4): the caller's own — and an instance admin's
    the shared one, which is theirs alone, personal copy or not. None when neither exists;
    a shared entry for a non-admin, so the check answers 403, not a leaking 404."""
    mine = conn.execute(
        select(
            catalog_entries.c.id, catalog_entries.c.owner_principal_id, catalog_entries.c.body
        ).where(
            catalog_entries.c.owner_principal_id == principal.id, catalog_entries.c.name == name
        )
    ).first()
    shared = conn.execute(
        select(
            catalog_entries.c.id, catalog_entries.c.owner_principal_id, catalog_entries.c.body
        ).where(catalog_entries.c.owner_principal_id.is_(None), catalog_entries.c.name == name)
    ).first()
    if principal.role == "admin" and shared is not None:
        return shared
    return mine if mine is not None else shared


def check_catalog(request: Request) -> None:
    """The one check of the catalog family (plan §4): reads answer the caller's own entries plus
    the shared ones (the routes filter by owner), a POST makes the entry the caller's own, and a
    PUT or DELETE must name an entry the caller owns — a shared entry is an instance admin's
    alone. An entry the caller cannot see answers the family's own 404, so its existence is not
    leaked. Single mode keeps one shared `catalog.toml`, exactly as before (plan §0)."""
    principal: Principal = request.state.principal
    if principal.single or request.method in ("GET", "POST"):
        return
    name = request.path_params.get("name")  # the publish route carries its own admin check
    if name is None:
        return
    with request.app.state.writer.engine.connect() as conn:
        row = writable_catalog_entry(conn, principal, str(name))
    if row is None:
        raise not_found(f"no catalog entry {str(name)[:64]!r}")
    if row.owner_principal_id is None and principal.role != "admin":
        raise Problem(
            403,
            "forbidden",
            "Forbidden",
            "The shared catalog is written by an instance administrator only",
        )
