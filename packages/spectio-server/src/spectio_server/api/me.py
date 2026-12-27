"""`GET /me` in 0.0.1: who the server runs as, this session and the config paths, for the
Profile page (ui-spec §4.10.1, api §5.8; FU-P3-112).

Single-user mode: the principal is the Unix user the server runs as. Behind the session, as
every route; it answers paths only, never a secret, a token or a file's contents, and
`Cache-Control: no-store`. With several users (central mode) the server's folders are not the
caller's: `paths` is null for everyone, admins included (Health names what an admin needs).
`expires_at` is when the session ends if it is not used again: its idle time, or its absolute
lifetime when that comes first (#375).

P4 §4: `principal` also names who the caller is in multi-user mode — id, email, display name,
instance role and the groups the caller belongs to, the ones a run can be shared with. Single
mode answers the one implicit user: an admin of no group, exactly as `check_admin` sees them.
"""

import os
import pwd
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Request, Response
from sqlalchemy import select

from spectio.config import config_path
from spectio_server import authz
from spectio_server.api import models
from spectio_server.api.me_avatar import summary as avatar_summary
from spectio_server.auth.middleware import cookie_name
from spectio_server.store.schema import group_members, groups, principals, users

router = APIRouter(tags=["me"])


def _user(uid: int) -> str:
    try:
        return pwd.getpwuid(uid).pw_name
    except KeyError:
        return str(uid)


def _who(state: Any, principal: authz.Principal) -> dict[str, Any]:
    """The multi-user half of `principal` (P4 §4): the session's row of `users`, with the
    groups the caller belongs to. The middleware has already refused a caller with no live
    row, so there is one; single mode answers the implicit user's."""
    with state.writer.engine.connect() as conn:
        row = conn.execute(
            select(users.c.email, users.c.instance_role, principals.c.display_name)
            .join(principals, principals.c.id == users.c.principal_id)
            .where(users.c.principal_id == principal.id)
        ).first()
        members = (
            ()
            if principal.single  # no groups in single mode: nothing is shared either
            else conn.execute(
                select(groups.c.id, groups.c.name, group_members.c.role)
                .join(group_members, group_members.c.group_id == groups.c.id)
                .where(group_members.c.principal_id == principal.id)
                .order_by(groups.c.name)
            ).fetchall()
        )
        picture = avatar_summary(conn, principal.id)
    return {
        **picture,
        "id": principal.id,
        "email": None if row is None else row.email,
        "display_name": None if row is None else row.display_name,
        "role": "admin" if principal.single else None if row is None else str(row.instance_role),
        "groups": [{"id": m.id, "name": m.name, "role": m.role} for m in members],
    }


@router.get("/me", response_model=models.Me)
def me(request: Request, response: Response) -> dict[str, Any]:
    state = request.app.state
    secret = request.cookies.get(cookie_name(request.headers.get("host")), "")
    uid = os.getuid()
    span = state.sessions.lifespan(secret)
    response.headers["Cache-Control"] = "no-store"
    return {
        "principal": {"user": _user(uid), "uid": uid, **_who(state, request.state.principal)},
        "session": {
            "started_at": None if span is None else span[0].isoformat(),
            "expires_at": None if span is None else span[1].isoformat(),
        },
        "paths": None if state.central is not None else _paths(state),
    }


def _paths(state: Any) -> dict[str, str]:
    return {
        "config_file": str(config_path()),
        "data_dir": str(state.settings.data_dir),
        "db_dir": str(Path(state.writer.engine.url.database).parent),
        "observed_dir": str(Path.home() / ".spectio" / "observed"),
    }
