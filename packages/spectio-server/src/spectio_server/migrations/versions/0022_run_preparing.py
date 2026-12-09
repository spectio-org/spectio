"""`runs.state` gains `preparing` (api §5.16, §7.1): the launch answers `202` at once, and the
server fetches and checks the pipeline in the background before the run is `queued`.

SQLite changes a CHECK by copying the table, which drops `runs` while `runs`' children point to
it: `store.db._migrate` runs with foreign keys off and checks them before the commit (as 0015).

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-09
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0022"
down_revision: str | Sequence[str] | None = "0021"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OLD = (
    "queued",
    "running",
    "pausing",
    "paused",
    "awaiting_review",
    "cancelling",
    "succeeded",
    "failed",
    "cancelled",
)
NEW = ("preparing", *OLD)


def _states(values: tuple[str, ...]) -> None:
    with op.batch_alter_table("runs", recreate="always") as batch:
        batch.drop_constraint("ck_runs_state", type_="check")
        sql = ", ".join(repr(v) for v in values)
        batch.create_check_constraint("ck_runs_state", f"state IN ({sql})")


def upgrade() -> None:
    _states(NEW)


def downgrade() -> None:
    _states(OLD)  # fails while a `preparing` run is held: let it finish or cancel it first
