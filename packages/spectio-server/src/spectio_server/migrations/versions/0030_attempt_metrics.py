"""`attempt_metrics`, one row per ended attempt (api §5.5), and `runs.metrics_filled`, the
backfill's marker. The migration writes no row: a background task fills the past runs in small
batches after boot (`spectio_server.metrics_fill`), so a large database does not delay the start.

Revision ID: 0030
Revises: 0029
Create Date: 2026-12-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0030"
down_revision: str | Sequence[str] | None = "0029"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    time = sa.DateTime(timezone=True)
    op.create_table(
        "attempt_metrics",
        sa.Column("attempt_id", sa.String(), sa.ForeignKey("attempts.id"), primary_key=True),
        sa.Column("run_id", sa.String(), sa.ForeignKey("runs.id"), nullable=False),
        sa.Column("task_id", sa.String(), sa.ForeignKey("tasks.id"), nullable=False),
        sa.Column("attempt", sa.Integer(), nullable=False),
        sa.Column("tag", sa.String()),
        sa.Column("process_or_rule", sa.String(), nullable=False),
        sa.Column("engine", sa.String()),
        sa.Column("pipeline", sa.String()),
        sa.Column("pipeline_version", sa.String()),
        sa.Column("environment_id", sa.String()),
        sa.Column("project_id", sa.String(), nullable=False),
        sa.Column("owner_id", sa.String()),
        sa.Column("run_state", sa.String(), nullable=False),
        sa.Column("state", sa.String(), nullable=False),
        sa.Column("submitted_at", time),
        sa.Column("started_at", time),
        sa.Column("ended_at", time),
        sa.Column("partition", sa.String()),
        sa.Column("source", sa.String()),
        sa.Column("cpus", sa.Integer()),
        sa.Column("mem_bytes", sa.BigInteger()),
        sa.Column("time_limit_s", sa.BigInteger()),
        sa.Column("peak_rss_bytes", sa.BigInteger()),
        sa.Column("peak_vmem_bytes", sa.BigInteger()),
        sa.Column("rchar_bytes", sa.BigInteger()),
        sa.Column("wchar_bytes", sa.BigInteger()),
        sa.Column("read_bytes", sa.BigInteger()),
        sa.Column("write_bytes", sa.BigInteger()),
        sa.Column("cpu_percent", sa.Float()),
        sa.Column("cpu_eff", sa.Float()),
        sa.Column("mem_eff", sa.Float()),
        sa.Column("realtime_s", sa.Float()),
        sa.Column("time_eff", sa.Float()),
        sa.Column("wait_s", sa.Float()),
    )
    for name, columns in (
        ("ended", ["project_id", "ended_at"]),
        ("process", ["project_id", "process_or_rule", "ended_at"]),
        ("pipeline", ["project_id", "pipeline", "process_or_rule", "ended_at"]),
        ("partition", ["project_id", "partition", "ended_at"]),
        ("run", ["run_id"]),
    ):
        op.create_index(f"ix_attempt_metrics_{name}", "attempt_metrics", columns)
    op.add_column(
        "runs", sa.Column("metrics_filled", sa.Boolean(), nullable=False, server_default="0")
    )


def downgrade() -> None:
    with op.batch_alter_table("runs") as table:
        table.drop_column("metrics_filled")
    op.drop_table("attempt_metrics")
