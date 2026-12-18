"""Group member role `tutor` (decision 2026-12-09, T9 access levels): `group_members.role` may
now be `tutor`, a group role that reads the runs of the group's members.

Revision ID: 0024
Revises: 0023
Create Date: 2026-12-17
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0024"
down_revision: str | Sequence[str] | None = "0023"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

NAME = "ck_group_members_role"


def _swap(values: str) -> None:
    with op.batch_alter_table("group_members") as batch:
        batch.drop_constraint(NAME, type_="check")
        batch.create_check_constraint(NAME, f"role IN ({values})")


def upgrade() -> None:
    _swap("'member', 'admin', 'tutor'")


def downgrade() -> None:
    op.execute("UPDATE group_members SET role = 'member' WHERE role = 'tutor'")
    _swap("'member', 'admin'")
