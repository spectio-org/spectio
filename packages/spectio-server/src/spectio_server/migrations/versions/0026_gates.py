"""Gates (T12, 2026-12-22; api §7 `gates`, `check_results`, `decisions`): the plan a launch froze
(`runs.gate_plan`), the stage a launch stops after (`launches.until_stage`), and the three tables.
The runs already held have no gate.

Revision ID: 0026
Revises: 0025
Create Date: 2026-12-22
"""

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0026"
down_revision: str | Sequence[str] | None = "0025"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql")
WHEN = sa.DateTime(timezone=True)


def _base() -> list[sa.Column[Any]]:
    return [
        sa.Column("id", sa.String(), primary_key=True),
        sa.Column("created_at", WHEN, nullable=False),
        sa.Column("created_by", sa.String(), sa.ForeignKey("principals.id")),
    ]


def upgrade() -> None:
    op.add_column("runs", sa.Column("gate_plan", JSON, nullable=True))
    op.add_column("launches", sa.Column("until_stage", sa.String(), nullable=True))
    op.create_table(
        "gates",
        *_base(),
        sa.Column("run_id", sa.String(), sa.ForeignKey("runs.id"), nullable=False),
        sa.Column("launch_id", sa.String(), sa.ForeignKey("launches.id"), nullable=False),
        sa.Column("stage_id", sa.String(), nullable=False),
        sa.Column("gate_key", sa.String(), nullable=False),
        sa.Column("title", sa.String(), nullable=False),
        sa.Column("state", sa.String(), nullable=False),
        sa.Column("checks", JSON, nullable=False),
        sa.Column("notes", JSON, nullable=False),
        sa.Column("opened_at", WHEN, nullable=False),
        sa.UniqueConstraint("launch_id"),
        sa.CheckConstraint(
            "state IN ('open', 'decided', 'expired', 'superseded')", name="ck_gates_state"
        ),
    )
    op.create_index("ix_gates_run", "gates", ["run_id"])
    op.create_index("ix_gates_state", "gates", ["state", "opened_at"])
    op.create_table(
        "check_results",
        *_base(),
        sa.Column("run_id", sa.String(), sa.ForeignKey("runs.id"), nullable=False),
        sa.Column("gate_id", sa.String(), sa.ForeignKey("gates.id"), nullable=False),
        sa.Column("stage_id", sa.String(), nullable=False),
        sa.Column("check_key", sa.String(), nullable=False),
        sa.Column("item_key", sa.String(), nullable=True),
        sa.Column("value", sa.Float(), nullable=True),
        sa.Column("verdict", sa.String(), nullable=False),
        sa.Column("severity", sa.String(), nullable=False),
        sa.Column("file", sa.String(), nullable=True),
        sa.Column("message", sa.String(), nullable=True),
        sa.Column("evaluated_at", WHEN, nullable=False),
        sa.CheckConstraint(
            "verdict IN ('pass', 'fail', 'provisional', 'too_large', 'error')",
            name="ck_check_results_verdict",
        ),
        sa.CheckConstraint(
            "severity IN ('block', 'warn', 'info')", name="ck_check_results_severity"
        ),
    )
    op.create_index("ix_check_results_gate", "check_results", ["gate_id"])
    op.create_table(
        "decisions",
        *_base(),
        sa.Column("gate_id", sa.String(), sa.ForeignKey("gates.id"), nullable=False),
        sa.Column("principal_id", sa.String(), sa.ForeignKey("principals.id"), nullable=True),
        sa.Column("actor_kind", sa.String(), nullable=False),
        sa.Column("action", sa.String(), nullable=False),
        sa.Column("justification", sa.String(), nullable=True),
        sa.CheckConstraint(
            "actor_kind IN ('person', 'agent', 'service', 'cli')", name="ck_decisions_actor_kind"
        ),
        sa.CheckConstraint(
            "action IN ('approve', 'apply', 'go_back', 'stop')", name="ck_decisions_action"
        ),
    )
    op.create_index("ix_decisions_gate", "decisions", ["gate_id"])


def downgrade() -> None:
    op.drop_table("decisions")
    op.drop_table("check_results")
    op.drop_table("gates")
    op.drop_column("launches", "until_stage")
    op.drop_column("runs", "gate_plan")
