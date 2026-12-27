"""The 0.0.1 tables of api-and-data-model.md §7, as SQLAlchemy Core metadata.

Portable across SQLite and Postgres: text primary keys (prefixed ULIDs), UTC timestamps, JSON
through the ORM type, CHECK constraints instead of enums. Each table keeps only the columns of
api §7 that P1 uses; later tasks add the others by migration.
"""

import re
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Dialect,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    MetaData,
    String,
    Table,
    TypeDecorator,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB

metadata = MetaData()

Json = JSON().with_variant(JSONB(), "postgresql")  # TEXT with JSON1 on SQLite


class UTCDateTime(TypeDecorator[datetime]):
    """A timestamp that is UTC both ways: an aware value is converted to UTC on write (a naive
    one is refused), and a value read back carries `tzinfo=UTC` (SQLite stores none)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        if value.utcoffset() is None:
            raise ValueError(f"naive datetime {value!r}: pass a timezone-aware value")
        return value.astimezone(UTC)

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


_ENUM_VALUE = re.compile(r"[a-z_-]+")


def _check(table: str, column: str, values: tuple[str, ...], nullable: bool = False) -> Any:
    """A CHECK constraint `column IN (values)`; the values are spliced into SQL, so each must
    be a plain lower-case word."""
    bad = [v for v in values if not _ENUM_VALUE.fullmatch(v)]
    if bad:
        raise ValueError(f"CHECK values must match [a-z_-]+: {bad}")
    sql = f"{column} IN ({', '.join(repr(v) for v in values)})"
    return CheckConstraint(
        f"{column} IS NULL OR {sql}" if nullable else sql, name=f"ck_{table}_{column}"
    )


def _base() -> list[Any]:
    """id, created_at, created_by: on every table (api §7). created_by is nullable only so
    that the first principal, `system`, can exist; every other row names its creator, the
    `system` principal for the rows Spectio writes itself."""
    return [
        Column("id", String, primary_key=True),
        Column("created_at", UTCDateTime(), nullable=False),
        Column("created_by", String, ForeignKey("principals.id")),
    ]


def _mutable() -> list[Any]:
    return [
        Column("updated_at", UTCDateTime()),
        Column("deleted_at", UTCDateTime()),
    ]


# api §7.1: the full enum; 0.0.1 uses preparing, queued, running, cancelling, succeeded, failed,
# cancelled (`preparing`: the launch answered `202` and the pipeline is fetched and checked, §5.16).
RUN_STATES = (
    "preparing",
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
# api §7.2.
ATTEMPT_STATES = (
    "pending",
    "submitted",
    "running",
    "succeeded",
    "failed",
    "cached",
    "stored",
    "aborted",
)
TASK_STATES = (*ATTEMPT_STATES, "not_scheduled")
# api §7, `failure_class`, with the head and launch classes.
FAILURE_CLASSES = (
    "oom",
    "timeout",
    "preempted",
    "node_failure",
    "cancelled_external",
    "image",
    "tool_error",
    "engine_fault",
    "head_lost",
    "launch_error",
    "engine_missing",
    "engine_version",
    "input_check",
)
STAGE_SOURCES = ("declared", "detected")
STAGE_STATES = ("not_started", "running", "awaiting_review", "completed", "failed", "skipped")
RUN_ORIGINS = ("ui", "api", "wes", "cli-observed", "cli-adopted")
COMMAND_STATES = ("pending", "leased", "acked", "done", "failed")
# `module-*`: the workflow of a run that targets one Nextflow module (api §5.10, #161)
WORKFLOW_SOURCES = (
    "git",
    "nf-core",
    "catalog",
    "crate",
    "local",
    "module-registry",
    "module-local",
)
RUN_INPUT_KINDS = ("params", "params_resolved", "samplesheet", "manifest", "resources")
PRINCIPAL_KINDS = ("user", "service", "agent", "runner", "system")  # api §6
ACTOR_KINDS = ("person", "agent", "service", "cli")

principals = Table(
    "principals",
    metadata,
    *_base(),
    Column("kind", String, nullable=False),
    Column("display_name", String),
    Column("disabled_at", UTCDateTime()),
    # Notifications newer than this are unread (FU-P3-113, api §5.9; migration 0013)
    Column("notifications_read_at", UTCDateTime()),
    _check("principals", "kind", PRINCIPAL_KINDS),
)

# owning_group_id has no foreign key: `groups` is not in the 0.0.1 store.
projects = Table(
    "projects",
    metadata,
    *_base(),
    Column("owning_group_id", String, nullable=False),
    Column("name", String),
    Column("visibility", String),
)

environments = Table(
    "environments",
    metadata,
    *_base(),
    Column("owning_group_id", String),
    Column("kind", String, nullable=False),  # slurm, k8s, local…: open-ended, no CHECK
    Column("config", Json),
    # 0.0.1: the server's built-in (`local` or `slurm`), which `ensure_tenancy` keys on (FU-P3-86a)
    Column("name", String),
)

runners = Table(
    "runners",
    metadata,
    *_base(),
    Column("environment_id", String, ForeignKey("environments.id"), nullable=False),
    Column("principal_id", String, ForeignKey("principals.id")),
    Column("version", String),
    Column("last_heartbeat_at", UTCDateTime()),
    Column("status", String),
    # P4 T5 Lot 1: whose runner this is (a compute is served to its owner only, plan §4), the
    # UNIX groups of its account (an admin turns them into groups later) and its host.
    Column("owner_principal_id", String, ForeignKey("principals.id")),
    Column("unix_groups", Json),
    Column("host", String),
)

workflows = Table(
    "workflows",
    metadata,
    *_base(),
    *_mutable(),
    Column("project_id", String, ForeignKey("projects.id"), nullable=False),
    Column("name", String),
    Column("location", String, nullable=False),
    Column("source", String, nullable=False),
    Column("engine", String),
    UniqueConstraint("project_id", "source", "location"),
    _check("workflows", "source", WORKFLOW_SOURCES),
)

workflow_versions = Table(
    "workflow_versions",
    metadata,
    *_base(),
    Column("workflow_id", String, ForeignKey("workflows.id"), nullable=False),
    Column("revision", String),
    Column("commit", String),
    Column("key", String),
    Column("params_schema", Json),
    Column("version", String),  # the version the pipeline declares, read at launch (inbox #87)
    Column("version_source", String),  # where it came from: manifest, file or tag (#400)
)

runs = Table(
    "runs",
    metadata,
    *_base(),
    *_mutable(),
    Column("project_id", String, ForeignKey("projects.id"), nullable=False),
    Column("workflow_version_id", String, ForeignKey("workflow_versions.id"), nullable=False),
    Column("environment_id", String, ForeignKey("environments.id"), nullable=False),
    Column("name", String),
    Column("state", String, nullable=False),
    Column("state_changed_at", UTCDateTime()),
    Column("started_at", UTCDateTime()),
    Column("ended_at", UTCDateTime()),
    Column("flags", Json),
    Column("failure", Json),
    Column("cancel_reason", String),
    Column("task_counts", Json),
    Column("tasks_expected", Integer),
    Column("origin", String),
    Column("launch_dir", String),
    Column("work_dir", String),
    Column("results_dir", String),
    Column("engine_version", String),
    Column("idempotency_key", String),
    Column("last_seq", Integer, nullable=False, server_default="0"),
    Column("projected_seq", Integer, nullable=False, server_default="0"),
    # A Resume's child run (P1 Task 30): its parent, the lineage's root, the mode (`resume`)
    Column("parent_run_id", String),
    Column("lineage_id", String),
    Column("relaunch_mode", String),
    # What the engine said of the run (P1 Task 34): {cleanup, notemp, cluster_options}, the
    # last a flag, never the text; the API shows `cleanup` and `notemp`.
    Column("engine_settings", Json),
    # The run's own environment, {name, label, executor, slurm, local, state} (FU-P3-86a, api
    # §5.4): the source of every per-run executor decision; null for a run from a terminal.
    Column("environment", Json),
    # One module or one rule the run is limited to (api §5.10, #161); null: the whole pipeline.
    Column("target", Json),
    # Pinned runs come first in the runs list (FU-P3-115a, api §5 note of 2026-11-10)
    Column("pinned", Boolean, nullable=False, server_default="0"),
    # The launch's `default_resources` and `config_file`, with a `state` (FU-P3-110a, api §5.7);
    # null when the run has none.
    Column("default_resources", Json),
    Column("config_file", Json),
    # The launch's `set_resources` (Snakemake) and `process_overrides` (Nextflow), as sent (api
    # §5.7); null when the launch set none.
    Column("set_resources", Json),
    Column("process_overrides", Json),
    # The gates of the run, frozen when it was prepared (T12): [{stage_id, stage, gate, title,
    # checks, skip}] in stage order, `skip` the process globs of the later stages; null: none.
    Column("gate_plan", Json),
    # The Nextflow entry script other than `main.nf` (#351); null: `main.nf`, or Snakemake
    Column("main_script", String),
    # P4 T5 Lot 1: the owner, the only one who launches, cancels, resumes, deletes or shares the
    # run (plan §1); backfilled to `created_by`, which stays the audit trail of creation.
    Column("owner_principal_id", String, ForeignKey("principals.id")),
    # Set once the backfill has given an ended run its `attempt_metrics` (api §5.5)
    Column("metrics_filled", Boolean, nullable=False, server_default="0"),
    _check("runs", "state", RUN_STATES),
    _check("runs", "origin", RUN_ORIGINS, nullable=True),
    Index("ix_runs_project_created", "project_id", "created_at"),
    Index("ix_runs_state_project", "state", "project_id"),
    Index("ix_runs_parent", "parent_run_id"),
    Index("ix_runs_owner", "owner_principal_id"),
)

# Records of other tools linked to an object of Spectio (api §7): `labid:dataset/456`
external_refs = Table(
    "external_refs",
    metadata,
    *_base(),
    Column("project_id", String, ForeignKey("projects.id"), nullable=False),
    Column("object_type", String, nullable=False),
    Column("object_id", String, nullable=False),
    Column("ref", String, nullable=False),
    Column("kind", String, nullable=False),  # `<source>:<type>`, the start of `ref`
    Column("role", String),  # `spectio.refs.Role`; null: the caller did not say
    Column("name", String),
    UniqueConstraint("object_type", "object_id", "ref"),
    Index("ix_external_refs_ref", "ref"),
    Index("ix_external_refs_object", "object_type", "object_id"),
)

run_inputs = Table(
    "run_inputs",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("version", Integer, nullable=False),
    Column("kind", String, nullable=False),
    Column("content", Json),
    Column("checksum", String),
    _check("run_inputs", "kind", RUN_INPUT_KINDS),
)

launches = Table(
    "launches",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("n", Integer, nullable=False),
    Column("launch_dir", String),
    Column("pid", Integer),
    Column("pid_start_time", String),
    Column("host_boot_id", String),
    Column("head_host", String),  # a run from a terminal: its pointer's host (P1 Task 25)
    Column("engine_session_id", String),
    Column("head_native_id", String),
    Column("head_state", String),
    Column("started_at", UTCDateTime()),
    Column("exited_at", UTCDateTime()),
    Column("exit_code", Integer),
    Column("culprit_attempt_id", String),  # the launch's first TERMINATE failure (api §7.2)
    Column("until_stage", String),  # the gated stage this launch stops after (T12)
    UniqueConstraint("run_id", "n"),
)

runner_commands = Table(
    "runner_commands",
    metadata,
    *_base(),
    Column("runner_id", String, ForeignKey("runners.id")),
    Column("run_id", String, ForeignKey("runs.id")),
    Column("launch_id", String, ForeignKey("launches.id")),
    Column("kind", String, nullable=False),  # launch, cancel, resume, …: open-ended
    Column("payload", Json),
    Column("idempotency_key", String),
    Column("state", String, nullable=False),
    Column("lease_until", UTCDateTime()),
    Column("attempts", Integer, nullable=False, server_default="0"),
    _check("runner_commands", "state", COMMAND_STATES),
)

tasks = Table(
    "tasks",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("process_or_rule", String, nullable=False),
    Column("tag", String),
    Column("name", String),  # Nextflow's task name: the key of an untagged task (inbox #77)
    Column("state", String, nullable=False),
    Column("stage_id", String),  # a `run_stages.stage_id`, or none (P1 Task 27 sets it)
    _check("tasks", "state", TASK_STATES),
    Index("ix_tasks_run_key", "run_id", "process_or_rule", "tag", "name"),  # the projector's key
)

attempts = Table(
    "attempts",
    metadata,
    *_base(),
    Column("task_id", String, ForeignKey("tasks.id"), nullable=False),
    Column("n", Integer, nullable=False),
    Column("launch_n", Integer, nullable=False),
    Column("state", String, nullable=False),
    Column("ignored", Boolean, nullable=False, server_default="0"),
    Column("exit", Integer),
    Column("failure_class", String),
    Column("resources", Json),
    # Where its files are (P1 Task 28), each kept only under a root of the run (req. 13): the
    # Nextflow work directory, the executor's job ID, the Snakemake log paths [{path, kind}].
    Column("work_dir", String),
    Column("native_id", String),
    Column("logs", Json),
    # The SLURM state and reason from the engine's own message, {state, reason} (P1 Task 29):
    # Snakemake's SLURM executor plugin. `resources` holds the requested and measured values
    # of the trace or of `job_info` (and the job's benchmark path, relative to the launch dir).
    Column("scheduler", Json),
    # P1 Task 34 (migration 0010): the outputs of a Snakemake job's `job_info` (relative to
    # the launch directory, or `<TBD>`), and the SLURM request {request, custom_options}, never
    # the text of `slurm_extra` or `clusterOptions`.
    Column("outputs", Json),
    Column("slurm", Json),
    _check("attempts", "state", ATTEMPT_STATES),
    _check("attempts", "failure_class", FAILURE_CLASSES, nullable=True),
    UniqueConstraint("task_id", "launch_n", "n", name="uq_attempts_key"),  # api §8.2
)

# api §5.5 (migration 0030): one row per ended attempt, its identity copied from the run so
# that the across-runs filters read one indexed table. Never a path, host, account, QOS or command.
METRIC_INTEGERS = (
    "peak_rss_bytes",
    "peak_vmem_bytes",
    "rchar_bytes",
    "wchar_bytes",
    "read_bytes",
    "write_bytes",
)
METRIC_FLOATS = ("cpu_percent", "cpu_eff", "mem_eff", "realtime_s", "time_eff", "wait_s")
attempt_metrics = Table(
    "attempt_metrics",
    metadata,
    Column("attempt_id", String, ForeignKey("attempts.id"), primary_key=True),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("task_id", String, ForeignKey("tasks.id"), nullable=False),
    Column("attempt", Integer, nullable=False),
    Column("tag", String),
    Column("process_or_rule", String, nullable=False),
    Column("engine", String),
    Column("pipeline", String),
    Column("pipeline_version", String),
    Column("environment_id", String),
    Column("project_id", String, nullable=False),
    Column("owner_id", String),
    Column("run_state", String, nullable=False),
    Column("state", String, nullable=False),
    Column("submitted_at", UTCDateTime()),
    Column("started_at", UTCDateTime()),
    Column("ended_at", UTCDateTime()),
    Column("partition", String),
    Column("source", String),
    Column("cpus", Integer),
    Column("mem_bytes", BigInteger),
    Column("time_limit_s", BigInteger),
    *(Column(name, BigInteger) for name in METRIC_INTEGERS),
    *(Column(name, Float) for name in METRIC_FLOATS),
    Index("ix_attempt_metrics_ended", "project_id", "ended_at"),
    Index("ix_attempt_metrics_process", "project_id", "process_or_rule", "ended_at"),
    Index("ix_attempt_metrics_pipeline", "project_id", "pipeline", "process_or_rule", "ended_at"),
    Index("ix_attempt_metrics_partition", "project_id", "partition", "ended_at"),
    Index("ix_attempt_metrics_run", "run_id"),
)

events = Table(
    "events",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("seq", Integer, nullable=False),
    Column("event_id", String, nullable=False),
    Column("type", String, nullable=False),
    Column("source", String),
    Column("source_seq", Integer),
    Column("engine_time", UTCDateTime()),
    Column("received_at", UTCDateTime()),
    Column("actor_principal_id", String, ForeignKey("principals.id")),
    Column("actor_kind", String),
    Column("payload", Json),
    UniqueConstraint("run_id", "event_id"),
    Index("ix_events_run_seq", "run_id", "seq"),
    _check("events", "actor_kind", ACTOR_KINDS, nullable=True),
)

# api §7 `run_stages`, without `gate_id` (no gates in 0.0.1): P1 Task 27 fills it, Task 18 reads it.
run_stages = Table(
    "run_stages",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("stage_id", String, nullable=False),
    Column("position", Integer, nullable=False),
    Column("name", String),
    Column("source", String, nullable=False),
    Column("state", String, nullable=False),
    Column("task_counts", Json),
    Column("started_at", UTCDateTime()),
    Column("ended_at", UTCDateTime()),
    UniqueConstraint("run_id", "stage_id"),
    _check("run_stages", "source", STAGE_SOURCES),
    _check("run_stages", "state", STAGE_STATES),
)

# T12, api §7: a gate opens when the launch that stops at it succeeded (one per launch), with its
# checks as the run's plan froze them; `notes` are sentences the review page shows.
GATE_STATES = ("open", "decided", "expired", "superseded")
VERDICTS = ("pass", "fail", "provisional", "too_large", "error")
SEVERITIES = ("block", "warn", "info")
ACTIONS = ("approve", "apply", "go_back", "stop")

gates = Table(
    "gates",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("launch_id", String, ForeignKey("launches.id"), nullable=False),
    Column("stage_id", String, nullable=False),
    Column("gate_key", String, nullable=False),
    Column("title", String, nullable=False),
    Column("state", String, nullable=False),
    Column("checks", Json, nullable=False),
    Column("notes", Json, nullable=False),
    Column("opened_at", UTCDateTime(), nullable=False),
    UniqueConstraint("launch_id"),
    _check("gates", "state", GATE_STATES),
    Index("ix_gates_run", "run_id"),
    Index("ix_gates_state", "state", "opened_at"),
)

check_results = Table(
    "check_results",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("gate_id", String, ForeignKey("gates.id"), nullable=False),
    Column("stage_id", String, nullable=False),
    Column("check_key", String, nullable=False),
    Column("item_key", String),  # null: the check itself could not be read
    Column("value", Float),
    Column("verdict", String, nullable=False),
    Column("severity", String, nullable=False),
    Column("file", String),  # relative to the results directory
    Column("message", String),
    Column("evaluated_at", UTCDateTime(), nullable=False),
    _check("check_results", "verdict", VERDICTS),
    _check("check_results", "severity", SEVERITIES),
    Index("ix_check_results_gate", "gate_id"),
)

decisions = Table(
    "decisions",
    metadata,
    *_base(),
    Column("gate_id", String, ForeignKey("gates.id"), nullable=False),
    Column("principal_id", String, ForeignKey("principals.id")),  # null: the server itself
    Column("actor_kind", String, nullable=False),
    Column("action", String, nullable=False),
    Column("justification", String),
    _check("decisions", "actor_kind", ACTOR_KINDS),
    _check("decisions", "action", ACTIONS),
    Index("ix_decisions_gate", "gate_id"),
)

# The processes (Nextflow) or rules (Snakemake) of a run, in first-seen order, with their stage:
# Nextflow's from `onProcessCreate`; Snakemake's at the freeze, the rules of the detected stages,
# then those of the rule files that `rules.txt` lists (or all of them) in the rule files' order,
# then the `rules.txt` rules no rule file holds; any other from its first task (P1 Task 27,
# FU-P3-107, ui-spec §5.1). `GET /runs/{id}/processes` puts Snakemake rules with a job first.
# `ended`: `onProcessTerminate` was seen; `jobs_planned`: the rule's jobs in Snakemake's last
# `run_info`. Not in api §7, which keys processes by name only: the stage of a process with no
# task yet needs a row.
run_processes = Table(
    "run_processes",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("name", String, nullable=False),
    Column("position", Integer, nullable=False),
    Column("stage_id", String),
    Column("ended", Boolean, nullable=False, server_default="0"),
    Column("jobs_planned", Integer),
    Column("is_checkpoint", Boolean, nullable=False, server_default="0"),  # P1 Task 34
    UniqueConstraint("run_id", "name"),
)
OUTPUT_EVENT_KINDS = ("output", "temp_removed", "protected")
# A run's outputs (P1 Task 34): each output path of its jobs' `job_info` once (`output`), and
# the logger plugin's removal and write-protection texts for one of them, once each.
run_output_events = Table(
    "run_output_events",
    metadata,
    *_base(),
    Column("run_id", String, ForeignKey("runs.id"), nullable=False),
    Column("path", String, nullable=False),
    Column("kind", String, nullable=False),
    Column("at", UTCDateTime()),
    _check("run_output_events", "kind", OUTPUT_EVENT_KINDS),
    UniqueConstraint("run_id", "path", "kind"),
)

# The spool cursor and drop counts of a launch (P1 Assumption 11), written in the ingest
# transaction. Keyed by their natural key, so no id / created_at / created_by.
spool_cursors = Table(
    "spool_cursors",
    metadata,
    Column("launch_id", String, ForeignKey("launches.id"), primary_key=True),
    Column("file", String, primary_key=True),
    Column("offset", Integer, nullable=False),
)

spool_drops = Table(
    "spool_drops",
    metadata,
    Column("launch_id", String, ForeignKey("launches.id"), primary_key=True),
    Column("reason", String, primary_key=True),
    Column("count", Integer, nullable=False),
)

# The task of each Snakemake `jobid` in a launch: `job_finished` and `job_error` carry the jobid
# only (P1 Task 5). Written in the ingest transaction.
snakemake_jobs = Table(
    "snakemake_jobs",
    metadata,
    Column("launch_id", String, ForeignKey("launches.id"), primary_key=True),
    Column("jobid", Integer, primary_key=True),
    Column("task_id", String, ForeignKey("tasks.id"), nullable=False),
)

# Browser sessions (#375, auth §2): the SHA-256 of the session secret, never the secret, with when
# the session started and when it was last seen. Keyed by their own id, so no created_by.
# `principal_id` (P4 T5 Lot 1, migration `0019_multi_user`): who the session belongs to; null only
# for a row older than the migration, which central mode refuses.
sessions = Table(
    "sessions",
    metadata,
    Column("id", String, primary_key=True),
    Column("digest", LargeBinary, nullable=False),
    Column("created_at", UTCDateTime(), nullable=False),
    Column("last_seen_at", UTCDateTime(), nullable=False),
    Column("principal_id", String, ForeignKey("principals.id")),
    UniqueConstraint("digest", name="uq_sessions_digest"),
)

# P4 multi-user (plan §1, migration `0019_multi_user`): only what T5 needs of api §7. `single`
# mode ignores all of it: one implicit user owns everything, exactly as before.
INSTANCE_ROLES = ("admin", "user")
GROUP_SOURCES = ("admin", "unix")
GROUP_MEMBER_ROLES = ("member", "admin", "tutor")
RUNNER_CREDENTIAL_KINDS = ("registration", "runner")

# The instance-level half of a user principal: an instance admin runs the instance and reads every
# run, but changes only their own (decision 2026-12-22, `authz.can`).
users = Table(
    "users",
    metadata,
    Column("principal_id", String, ForeignKey("principals.id"), primary_key=True),
    Column("email", String),
    Column("instance_role", String, nullable=False),
    Column("disabled_at", UTCDateTime()),
    Column("created_at", UTCDateTime(), nullable=False),
    # The https URL of the sign-in provider's `picture` claim (migration 0021); the server
    # fetches it itself (`api.avatars`), a browser never does.
    Column("picture_url", String),
    UniqueConstraint("email", name="uq_users_email"),
    _check("users", "instance_role", INSTANCE_ROLES),
)

# The link between a person and an OIDC login (lot 2 mints these). Natural key, as `sessions`.
identities = Table(
    "identities",
    metadata,
    Column("principal_id", String, ForeignKey("principals.id"), nullable=False),
    Column("issuer", String, primary_key=True),
    Column("subject", String, primary_key=True),
    Column("email", String),  # what the provider verified at the last sign-in, or null (0029)
)

# A person's picture (migration 0021): the one they uploaded (`upload`) or the provider's, kept
# after the server fetched it (`provider`). The bytes were checked by `api.avatars.sniff`.
avatars = Table(
    "avatars",
    metadata,
    Column("principal_id", String, ForeignKey("principals.id"), primary_key=True),
    Column("source", String, primary_key=True),
    Column("content_type", String, nullable=False),
    Column("data", LargeBinary, nullable=False),
    Column("updated_at", UTCDateTime(), nullable=False),
    _check("avatars", "source", ("upload", "provider")),
)

# One OIDC sign-in in flight (P4 plan §2, migration `0020_oidc_logins`): `id` is the SHA-256 of
# the `state` sent to the provider, never the state; `browser` the digest of the cookie that binds
# the callback to the browser that started it. Read once and deleted (a replay finds nothing);
# rows older than the TTL are swept at every start and never match.
oidc_logins = Table(
    "oidc_logins",
    metadata,
    Column("id", String, primary_key=True),
    Column("provider", String, nullable=False),
    Column("nonce", String, nullable=False),
    Column("code_verifier", String, nullable=False),
    Column("return_to", String, nullable=False),
    Column("browser", String, nullable=False),
    Column("created_at", UTCDateTime(), nullable=False),
)

# A group someone may share a run with. Flat, no `parent_id` yet (plan §1).
groups = Table(
    "groups",
    metadata,
    *_base(),
    Column("name", String, nullable=False),
    Column("source", String, nullable=False),
    UniqueConstraint("name", name="uq_groups_name"),
    _check("groups", "source", GROUP_SOURCES),
)

group_members = Table(
    "group_members",
    metadata,
    Column("group_id", String, ForeignKey("groups.id"), primary_key=True),
    Column("principal_id", String, ForeignKey("principals.id"), primary_key=True),
    Column("role", String, nullable=False),
    _check("group_members", "role", GROUP_MEMBER_ROLES),
    Index("ix_group_members_principal", "principal_id"),
)

# A run with no row is private; sharing grants read to every member of the group (plan §1).
run_shares = Table(
    "run_shares",
    metadata,
    Column("run_id", String, ForeignKey("runs.id"), primary_key=True),
    Column("group_id", String, ForeignKey("groups.id"), primary_key=True),
    Column("shared_by", String, ForeignKey("principals.id")),
    Column("created_at", UTCDateTime(), nullable=False),
)

# Personal access tokens (auth spec §3.2, migration `0023_personal_access_tokens`): `sha256` is the
# digest of the `spt_` secret, which is never stored; `scopes` a space-separated, sorted list.
PAT_SCOPES = ("runs:launch", "runs:read")
personal_access_tokens = Table(
    "personal_access_tokens",
    metadata,
    Column("id", String, primary_key=True),
    Column("name", String, nullable=False),
    Column("user_id", String, ForeignKey("principals.id"), nullable=False),
    Column("sha256", LargeBinary, nullable=False),
    Column("scopes", String, nullable=False),
    Column("created_at", UTCDateTime(), nullable=False),
    Column("expires_at", UTCDateTime(), nullable=False),
    Column("revoked_at", UTCDateTime()),
    Column("last_used_at", UTCDateTime()),
    Column("last_ip", String),
    UniqueConstraint("sha256", name="uq_personal_access_tokens_sha256"),
)

# The catalog of central mode (local mode keeps `catalog.toml`): an entry per owner and name, a
# null owner marking a shared, published one. Lot 1 creates the table only.
catalog_entries = Table(
    "catalog_entries",
    metadata,
    Column("id", String, primary_key=True),
    Column("owner_principal_id", String, ForeignKey("principals.id")),
    Column("name", String, nullable=False),
    Column("body", Json),
    Column("published_by", String, ForeignKey("principals.id")),
    Column("published_at", UTCDateTime()),
    Column("created_at", UTCDateTime(), nullable=False),
    UniqueConstraint("owner_principal_id", "name", name="uq_catalog_entries_owner_name"),
)

# A runner's registration token and secret, stored hashed like `sessions` (lot 3 exchanges them).
runner_credentials = Table(
    "runner_credentials",
    metadata,
    Column("id", String, primary_key=True),
    Column("runner_id", String, ForeignKey("runners.id"), nullable=False),
    Column("digest", LargeBinary, nullable=False),
    Column("kind", String, nullable=False),
    Column("expires_at", UTCDateTime()),
    Column("revoked_at", UTCDateTime()),
    Column("last_used_at", UTCDateTime()),
    Column("created_at", UTCDateTime(), nullable=False),
    UniqueConstraint("digest", name="uq_runner_credentials_digest"),
    _check("runner_credentials", "kind", RUNNER_CREDENTIAL_KINDS),
)

# Instance-level actions (sign-in, admin changes, catalog publication, runner registration):
# append-only, no update or delete route, never pruned (plan §1; admin §3.4). Lot 5 writes it.
audit_log = Table(
    "audit_log",
    metadata,
    Column("id", String, primary_key=True),
    Column("principal_id", String, ForeignKey("principals.id")),
    Column("action", String, nullable=False),
    Column("object_type", String),
    Column("object_id", String),
    Column("diff", Json),
    Column("ip", String),
    Column("created_at", UTCDateTime(), nullable=False),
    Index("ix_audit_log_created", "created_at"),
)
