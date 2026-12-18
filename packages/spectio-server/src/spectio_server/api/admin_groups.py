"""Admin-managed groups (P4 plan §1, §4; T5 Lot 4): only an instance admin creates groups and
sets memberships (`authz.check_admin`); nothing is added without one, so the UNIX groups a
runner reports stay a suggestion until an admin turns them into rows here. A group is flat, its
name unique, and what a run is shared with (`api.run_shares`) and what `Principal.groups` holds.

Deleting a group removes its memberships and its run shares in the same transaction: a share
grants nothing without its group, and the runs go back to private. In single mode the implicit
user is the admin, as everywhere, and the routes answer on the same tables.
"""

import logging
from datetime import UTC, datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Connection, Row, delete, insert, select, update

from spectio.environments import Name
from spectio_server import audit, authz
from spectio_server.api import models
from spectio_server.api.problems import Invalid, Problem, not_found
from spectio_server.ids import new_id
from spectio_server.store.schema import group_members, groups, principals, run_shares
from spectio_server.store.writer import Writer

router = APIRouter(dependencies=[Depends(authz.check_admin)])  # P4 §4: one check for the family
log = logging.getLogger(__name__)

MAX_MEMBERS = 500


Role = Literal["member", "admin", "tutor"]  # GROUP_MEMBER_ROLES (store/schema.py)


class MemberIn(BaseModel):
    """`PUT .../members/{principal_id}`: the member's role, `member` when no body is sent."""

    model_config = ConfigDict(extra="forbid", strict=True)

    role: Role = "member"


class GroupIn(BaseModel):
    """`POST /admin/groups`: a group to create, with its first members (user principal IDs)."""

    model_config = ConfigDict(extra="forbid", strict=True)

    name: Name
    members: list[str] = Field(default_factory=list, max_length=MAX_MEMBERS)


def _group(conn: Connection, group_id: str) -> Row[Any]:
    """The group's row, or 404 `not-found`."""
    row = conn.execute(
        select(groups.c.id, groups.c.name, groups.c.source, groups.c.created_at).where(
            groups.c.id == group_id
        )
    ).first()
    if row is None:
        raise not_found(f"no group {group_id[:64]!r}")
    return row


def _member(conn: Connection, principal_id: str) -> Row[Any]:
    """The user's row, or 404 `not-found`: memberships are people, never runners."""
    row = conn.execute(
        select(principals.c.id).where(principals.c.id == principal_id, principals.c.kind == "user")
    ).first()
    if row is None:
        raise not_found(f"no user {principal_id[:64]!r}")
    return row


def _members(conn: Connection, group_id: str) -> list[dict[str, Any]]:
    rows = conn.execute(
        select(group_members.c.principal_id, group_members.c.role)
        .where(group_members.c.group_id == group_id)
        .order_by(group_members.c.principal_id)
    ).fetchall()
    return [{"principal_id": r.principal_id, "role": r.role} for r in rows]


def _item(conn: Connection, group: Row[Any]) -> dict[str, Any]:
    return {
        "id": group.id,
        "name": group.name,
        "source": group.source,
        "members": _members(conn, group.id),
        "created_at": group.created_at.isoformat(),
    }


@router.get("/admin/groups", response_model=models.AdminGroupList)
def list_groups(request: Request) -> dict[str, Any]:
    with request.app.state.writer.engine.connect() as conn:
        rows = conn.execute(
            select(groups.c.id, groups.c.name, groups.c.source, groups.c.created_at).order_by(
                groups.c.name
            )
        ).fetchall()
        return {"items": [_item(conn, row) for row in rows]}


@router.post("/admin/groups", status_code=201, response_model=models.AdminGroup)
def create_group(body: GroupIn, request: Request) -> dict[str, Any]:
    principal = request.state.principal
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> dict[str, Any]:
        if conn.execute(select(groups.c.id).where(groups.c.name == body.name)).first() is not None:
            raise Problem(409, "group-exists", "Group exists", f"A group named {body.name} exists.")
        for i, principal_id in enumerate(body.members):
            if (
                conn.execute(
                    select(principals.c.id).where(
                        principals.c.id == principal_id, principals.c.kind == "user"
                    )
                ).first()
                is None
            ):
                raise Invalid(f"members.{i}", f"there is no user {principal_id[:64]!r}")
        group_id = new_id("grp")
        now = datetime.now(UTC)
        conn.execute(
            insert(groups).values(
                id=group_id,
                name=body.name,
                source="admin",
                created_at=now,
                created_by=None if principal.single else principal.id,
            )
        )
        for principal_id in body.members:
            conn.execute(
                insert(group_members).values(
                    group_id=group_id, principal_id=principal_id, role="member"
                )
            )
        audit.record(
            conn,
            principal.id,
            "group.created",
            ("group", group_id),
            {"name": str(body.name), "members": list(body.members)},
        )
        log.info("group %s (%s) created with %d members", group_id, body.name, len(body.members))
        return {
            "id": group_id,
            "name": body.name,
            "source": "admin",
            "members": [{"principal_id": p, "role": "member"} for p in body.members],
            "created_at": now.isoformat(),
        }

    return writer.submit(change).result()


@router.get("/admin/groups/{group_id}", response_model=models.AdminGroup)
def get_group(request: Request, group_id: str) -> dict[str, Any]:
    with request.app.state.writer.engine.connect() as conn:
        return _item(conn, _group(conn, group_id))


@router.delete("/admin/groups/{group_id}", status_code=204)
def delete_group(request: Request, group_id: str) -> Response:
    """Delete the group, its memberships and the run shares that name it (one transaction):
    the shared runs go back to private."""
    writer: Writer = request.app.state.writer

    def change(conn: Connection) -> None:
        principal = request.state.principal
        group = _group(conn, group_id)
        conn.execute(delete(group_members).where(group_members.c.group_id == group_id))
        conn.execute(delete(run_shares).where(run_shares.c.group_id == group_id))
        conn.execute(delete(groups).where(groups.c.id == group_id))
        audit.record(conn, principal.id, "group.deleted", ("group", group_id), {"name": group.name})
        log.info("group %s deleted", group_id)

    writer.submit(change).result()
    return Response(status_code=204)


@router.put(
    "/admin/groups/{group_id}/members/{principal_id}", response_model=models.AdminGroupMember
)
def add_member(
    request: Request, group_id: str, principal_id: str, body: MemberIn | None = None
) -> dict[str, Any]:
    writer: Writer = request.app.state.writer
    principal = request.state.principal

    def change(conn: Connection) -> dict[str, Any]:
        _group(conn, group_id)
        _member(conn, principal_id)
        found = conn.execute(
            select(group_members.c.role).where(
                group_members.c.group_id == group_id,
                group_members.c.principal_id == principal_id,
            )
        ).first()
        if found is None:  # the one writer: no race between the check and the insert
            role = body.role if body is not None else "member"  # no body behaves as today
            conn.execute(
                insert(group_members).values(
                    group_id=group_id, principal_id=principal_id, role=role
                )
            )
            audit.record(
                conn,
                principal.id,
                "group.member_added",
                ("group", group_id),
                {"member": principal_id, "role": role},
            )
            log.info("user %s added to group %s as %s", principal_id, group_id, role)
            return {"principal_id": principal_id, "role": role}
        if body is not None and body.role != found.role:  # changed, audited; else no write
            conn.execute(
                update(group_members)
                .where(
                    group_members.c.group_id == group_id,
                    group_members.c.principal_id == principal_id,
                )
                .values(role=body.role)
            )
            audit.record(
                conn,
                principal.id,
                "group.member_role_changed",
                ("group", group_id),
                {"member": principal_id, "from": found.role, "to": body.role},
            )
            log.info(
                "user %s in group %s: role %s -> %s",
                principal_id,
                group_id,
                found.role,
                body.role,
            )
            return {"principal_id": principal_id, "role": body.role}
        return {"principal_id": principal_id, "role": found.role}

    return writer.submit(change).result()


@router.delete("/admin/groups/{group_id}/members/{principal_id}", status_code=204)
def remove_member(request: Request, group_id: str, principal_id: str) -> Response:
    writer: Writer = request.app.state.writer
    principal = request.state.principal

    def change(conn: Connection) -> None:
        _group(conn, group_id)
        gone = conn.execute(
            delete(group_members).where(
                group_members.c.group_id == group_id,
                group_members.c.principal_id == principal_id,
            )
        )
        if gone.rowcount == 0:
            raise not_found(f"user {principal_id[:64]!r} is no member of group {group_id[:64]!r}")
        audit.record(
            conn,
            principal.id,
            "group.member_removed",
            ("group", group_id),
            {"member": principal_id},
        )
        log.info("user %s removed from group %s", principal_id, group_id)

    writer.submit(change).result()
    return Response(status_code=204)
