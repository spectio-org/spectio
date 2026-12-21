"""A launch's `set_resources` and `process_overrides` (G3-RESOURCES-CARRY; api §5.7, §7 `runs`):
two nullable columns, so a Resume sends them again. The runs already held have neither.

Revision ID: 0025
Revises: 0024
Create Date: 2026-12-21
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0025"
down_revision: str | Sequence[str] | None = "0024"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    op.add_column("runs", sa.Column("set_resources", JSON, nullable=True))
    op.add_column("runs", sa.Column("process_overrides", JSON, nullable=True))


def downgrade() -> None:
    op.drop_column("runs", "process_overrides")
    op.drop_column("runs", "set_resources")
