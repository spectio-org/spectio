"""`external_refs` (api §7): the records of other tools linked to a run. The runs already held
have none.

Revision ID: 0027
Revises: 0026
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0027"
down_revision: str | Sequence[str] | None = "0026"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "external_refs",
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by", sa.String(), sa.ForeignKey("principals.id")),
        sa.Column("project_id", sa.String(), sa.ForeignKey("projects.id"), nullable=False),
        sa.Column("object_type", sa.String(), nullable=False),
        sa.Column("object_id", sa.String(), nullable=False),
        sa.Column("ref", sa.String(), nullable=False),
        sa.UniqueConstraint("object_type", "object_id", "ref"),
    )
    op.create_index("ix_external_refs_ref", "external_refs", ["ref"])


def downgrade() -> None:
    op.drop_table("external_refs")
