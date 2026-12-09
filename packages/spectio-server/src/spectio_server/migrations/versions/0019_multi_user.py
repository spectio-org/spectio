"""Multi-user identity, ownership and sharing (P4 plan §1; T5 Lot 1): `users`, `identities`,
`groups`, `group_members`, `run_shares`, `catalog_entries`, `runner_credentials` and
`audit_log`, plus the owner of every run (`runs.owner_principal_id`, backfilled to `created_by`),
the user a session belongs to (`sessions.principal_id`) and the user a runner serves
(`runners.owner_principal_id`, with `unix_groups` and `host`).

A row of `sessions` older than this change keeps `principal_id` null and central mode refuses
it. The rows of `users` name the principals of kind `user` the instance already has, each an
`admin`: only a `single`-mode install can reach this migration, and there the one implicit user
owns everything (plan §1). Nothing backfills `runs.owner_principal_id`'s index-worthy cases: the
runs of a `single`-mode instance all name the same owner.

Revision ID: 0019
Revises: 0018
Create Date: 2026-11-29
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0019"
down_revision: str | Sequence[str] | None = "0018"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("principal_id", sa.String(), nullable=False),
        sa.Column("email", sa.String(), nullable=True),
        sa.Column("instance_role", sa.String(), nullable=False),
        sa.Column("disabled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("instance_role IN ('admin', 'user')", name="ck_users_instance_role"),
        sa.ForeignKeyConstraint(["principal_id"], ["principals.id"]),
        sa.PrimaryKeyConstraint("principal_id"),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )
    op.create_table(
        "identities",
        sa.Column("principal_id", sa.String(), nullable=False),
        sa.Column("issuer", sa.String(), nullable=False),
        sa.Column("subject", sa.String(), nullable=False),
        sa.ForeignKeyConstraint(["principal_id"], ["principals.id"]),
        sa.PrimaryKeyConstraint("issuer", "subject"),
    )
    op.create_table(
        "groups",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_by", sa.String(), nullable=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("source", sa.String(), nullable=False),
        sa.CheckConstraint("source IN ('admin', 'unix')", name="ck_groups_source"),
        sa.ForeignKeyConstraint(["created_by"], ["principals.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("name", name="uq_groups_name"),
    )
    op.create_table(
        "group_members",
        sa.Column("group_id", sa.String(), nullable=False),
        sa.Column("principal_id", sa.String(), nullable=False),
        sa.Column("role", sa.String(), nullable=False),
        sa.CheckConstraint("role IN ('member', 'admin')", name="ck_group_members_role"),
        sa.ForeignKeyConstraint(["group_id"], ["groups.id"]),
        sa.ForeignKeyConstraint(["principal_id"], ["principals.id"]),
        sa.PrimaryKeyConstraint("group_id", "principal_id"),
    )
    op.create_index(
        op.f("ix_group_members_principal"), "group_members", ["principal_id"], unique=False
    )
    op.create_table(
        "run_shares",
        sa.Column("run_id", sa.String(), nullable=False),
        sa.Column("group_id", sa.String(), nullable=False),
        sa.Column("shared_by", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["group_id"], ["groups.id"]),
        sa.ForeignKeyConstraint(["run_id"], ["runs.id"]),
        sa.ForeignKeyConstraint(["shared_by"], ["principals.id"]),
        sa.PrimaryKeyConstraint("run_id", "group_id"),
    )
    op.create_table(
        "catalog_entries",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("owner_principal_id", sa.String(), nullable=True),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column("body", JSON, nullable=True),
        sa.Column("published_by", sa.String(), nullable=True),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["owner_principal_id"], ["principals.id"]),
        sa.ForeignKeyConstraint(["published_by"], ["principals.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("owner_principal_id", "name", name="uq_catalog_entries_owner_name"),
    )
    op.create_table(
        "runner_credentials",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("runner_id", sa.String(), nullable=False),
        sa.Column("digest", sa.LargeBinary(), nullable=False),
        sa.Column("kind", sa.String(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "kind IN ('registration', 'runner')", name="ck_runner_credentials_kind"
        ),
        sa.ForeignKeyConstraint(["runner_id"], ["runners.id"]),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("digest", name="uq_runner_credentials_digest"),
    )
    op.create_table(
        "audit_log",
        sa.Column("id", sa.String(), nullable=False),
        sa.Column("principal_id", sa.String(), nullable=True),
        sa.Column("action", sa.String(), nullable=False),
        sa.Column("object_type", sa.String(), nullable=True),
        sa.Column("object_id", sa.String(), nullable=True),
        sa.Column("diff", JSON, nullable=True),
        sa.Column("ip", sa.String(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["principal_id"], ["principals.id"]),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_audit_log_created"), "audit_log", ["created_at"], unique=False)
    # No dialect has a portable `ALTER TABLE ADD CONSTRAINT` (SQLite has none at all), but both
    # SQLite and Postgres take a foreign key inline with `ADD COLUMN`, unnamed, as
    # `store/schema.py` declares it.
    conn = op.get_bind()
    conn.execute(
        sa.text("ALTER TABLE sessions ADD COLUMN principal_id VARCHAR REFERENCES principals(id)")
    )
    conn.execute(
        sa.text(
            "ALTER TABLE runs ADD COLUMN owner_principal_id VARCHAR REFERENCES principals(id)"
        )
    )
    conn.execute(
        sa.text(
            "ALTER TABLE runners ADD COLUMN owner_principal_id VARCHAR REFERENCES principals(id)"
        )
    )
    op.add_column("runners", sa.Column("unix_groups", JSON, nullable=True))
    op.add_column("runners", sa.Column("host", sa.String(), nullable=True))
    conn.execute(
        sa.text(
            "INSERT INTO users (principal_id, instance_role, created_at) "
            "SELECT id, 'admin', created_at FROM principals WHERE kind = 'user'"
        )
    )
    conn.execute(sa.text("UPDATE runs SET owner_principal_id = created_by"))
    conn.execute(
        sa.text(
            "UPDATE runners SET owner_principal_id = "
            "(SELECT id FROM principals WHERE kind = 'user' LIMIT 1)"
        )
    )
    op.create_index(op.f("ix_runs_owner"), "runs", ["owner_principal_id"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_runs_owner"), table_name="runs")
    op.drop_column("runners", "host")
    op.drop_column("runners", "unix_groups")
    op.drop_column("runners", "owner_principal_id")
    # a table copy (0022 rewrote `runs`, whose foreign key is then a table constraint that
    # SQLite's DROP COLUMN refuses)
    with op.batch_alter_table("runs") as batch:
        batch.drop_column("owner_principal_id")
    op.drop_column("sessions", "principal_id")
    op.drop_index(op.f("ix_audit_log_created"), table_name="audit_log")
    op.drop_table("audit_log")
    op.drop_table("runner_credentials")
    op.drop_table("catalog_entries")
    op.drop_table("run_shares")
    op.drop_index(op.f("ix_group_members_principal"), table_name="group_members")
    op.drop_table("group_members")
    op.drop_table("groups")
    op.drop_table("identities")
    op.drop_table("users")
