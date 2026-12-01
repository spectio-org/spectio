"""A person's profile picture: `users.picture_url` (the provider's `picture` claim, https only)
and `avatars` (the uploaded picture, or the provider's once the server fetched it).

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-01
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0021"
down_revision: str | Sequence[str] | None = "0020"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("picture_url", sa.String(), nullable=True))
    op.create_table(
        "avatars",
        sa.Column("principal_id", sa.String(), nullable=False),
        sa.Column("source", sa.String(), nullable=False),
        sa.Column("content_type", sa.String(), nullable=False),
        sa.Column("data", sa.LargeBinary(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["principal_id"], ["principals.id"]),
        sa.PrimaryKeyConstraint("principal_id", "source"),
        sa.CheckConstraint("source IN ('upload', 'provider')", name="ck_avatars_source"),
    )


def downgrade() -> None:
    op.drop_table("avatars")
    op.drop_column("users", "picture_url")
