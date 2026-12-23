"""`external_refs` (api §7): the role and the name of a reference, and its `kind`
(`<source>:<type>`), which the runs list counts by.

Revision ID: 0028
Revises: 0027
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0028"
down_revision: str | Sequence[str] | None = "0027"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    with op.batch_alter_table("external_refs") as table:
        table.add_column(sa.Column("kind", sa.String(), nullable=False, server_default=""))
        table.add_column(sa.Column("role", sa.String()))
        table.add_column(sa.Column("name", sa.String()))
    refs = sa.table("external_refs", sa.column("ref", sa.String), sa.column("kind", sa.String))
    conn = op.get_bind()
    for ref in conn.execute(sa.select(refs.c.ref).distinct()).scalars().all():
        kind = ref.partition("/")[0]
        conn.execute(sa.update(refs).where(refs.c.ref == ref).values(kind=kind))
    with op.batch_alter_table("external_refs") as table:
        table.alter_column("kind", server_default=None)
    op.create_index("ix_external_refs_object", "external_refs", ["object_type", "object_id"])


def downgrade() -> None:
    op.drop_index("ix_external_refs_object", "external_refs")
    with op.batch_alter_table("external_refs") as table:
        for name in ("name", "role", "kind"):
            table.drop_column(name)
