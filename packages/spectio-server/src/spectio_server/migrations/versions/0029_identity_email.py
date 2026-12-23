"""`identities.email`: the email the provider verified at the last sign-in (api §13.3). Null until
the person signs in again: `users.email` was only checked at their first sign-in.

Revision ID: 0029
Revises: 0028
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0029"
down_revision: str | Sequence[str] | None = "0028"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("identities") as table:
        table.add_column(sa.Column("email", sa.String()))


def downgrade() -> None:
    with op.batch_alter_table("identities") as table:
        table.drop_column("email")
