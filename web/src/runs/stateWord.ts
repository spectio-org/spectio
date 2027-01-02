// The words of the run, stage and process states (ui-spec §3.1 and the §4.4 note of 2026-10-28,
// "State word"), and the short formats the run screens share.
import type { Counts, Page, Process, RunState, Stage, Task } from "../api";

const RUN_WORDS: Record<RunState, string> = {
  preparing: "Preparing…",
  queued: "Queued",
  running: "Running",
  awaiting_review: "Awaiting review",
  pausing: "Pausing",
  paused: "Paused",
  succeeded: "Succeeded",
  failed: "Failed",
  cancelling: "Cancelling",
  cancelled: "Cancelled",
};

export const runWord = (state: RunState): string => RUN_WORDS[state] ?? state;

/** The run states that count as active (api §7.1; `preparing`: api §5.16). */
export const ACTIVE: string[] = ["preparing", "queued", "running", "pausing", "paused", "awaiting_review", "cancelling"];

/** The eight colour families of `--sp-state-*` (design/tokens/spectio-tokens.css). */
export type Tone = "queued" | "running" | "review" | "paused" | "succeeded" | "failed" | "cancelled" | "cached";

const TONES: Record<string, Tone> = {
  running: "running",
  Running: "running",
  awaiting_review: "review",
  "Awaiting review": "review",
  pausing: "paused",
  paused: "paused",
  succeeded: "succeeded",
  completed: "succeeded",
  Succeeded: "succeeded",
  failed: "failed",
  Failed: "failed",
  cancelling: "cancelled",
  cancelled: "cancelled",
  aborted: "cancelled",
  skipped: "cancelled",
  Stopped: "cancelled",
  "Not run": "cancelled",
  cached: "cached",
  stored: "cached",
  // the server's process statuses of ui-spec §5.2; awaiting_checkpoint stays queued
  up_to_date: "cached",
  not_needed: "cancelled",
  no_tasks: "cancelled",
};

/** The tone of a run, stage or task state, or of a stage or process word; queued otherwise
 * (pending, submitted, not started, not scheduled). */
export const tone = (state: string): Tone => TONES[state] ?? "queued";

const TASK_WORDS: Record<string, string> = {
  pending: "Pending",
  submitted: "Queued",
  running: "Running",
  succeeded: "Succeeded",
  failed: "Failed",
  cached: "Cached",
  stored: "Stored",
  aborted: "Aborted",
  not_scheduled: "Not scheduled",
};
export const taskWord = (state: string): string => TASK_WORDS[state] ?? state;

/** The engine's own words (UX-PAR-20): Snakemake has jobs and rules, Nextflow tasks and processes. */
export function words(engine: string | null) {
  return engine === "snakemake"
    ? { unit: "job", units: "jobs", Unit: "Job", Units: "Jobs", group: "rule", groups: "rules", Group: "Rule", Groups: "Rules" }
    : { unit: "task", units: "tasks", Unit: "Task", Units: "Tasks", group: "process", groups: "processes", Group: "Process", Groups: "Processes" };
}

/** "1 task", "3 jobs". */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const CLASS_WORDS: Record<string, string> = {
  oom: "out of memory",
  timeout: "time limit",
  preempted: "preempted",
  node_failure: "node failure",
  cancelled_external: "cancelled outside Spectio",
  image: "image error",
  tool_error: "tool error",
  engine_fault: "engine error",
  head_lost: "head lost",
  launch_error: "launch error",
  engine_missing: "engine missing",
  engine_version: "engine version",
  input_check: "input check",
};
/** The words of a failure class (the store's `failure_class` values). */
export const classWord = (value: string): string => CLASS_WORDS[value] ?? value.replace(/_/g, " ");

const ENGINE_NAMES: Record<string, string> = { nextflow: "Nextflow", snakemake: "Snakemake" };
/** "Nextflow", "Snakemake"; an unknown engine as the API names it. */
export const engineName = (engine: string | null): string => (engine ? (ENGINE_NAMES[engine] ?? engine) : "—");
export const isTerminal = (state: RunState): boolean =>
  state === "succeeded" || state === "failed" || state === "cancelled";

/** Every count, whatever its state. */
export const total = (counts: Counts) => Object.values(counts).reduce((a, b) => a + b, 0);
/** The last segment of a process name (`NFCORE:RNASEQ:ALIGN` → `ALIGN`). */
export const lastSegment = (name: string) => name.split(":").pop() ?? name;
/** A stage's name on one line. A detected stage is named after every step it starts with ("Fastq
 * check, Fastqc, Bwa index…"): its first step, and how many more. `full` is the name as given. */
export function stageName(s: { name: string | null; position: number }): { short: string; full: string } {
  const full = s.name ?? `Stage ${s.position}`;
  const parts = full.split(/, | \+ /);
  return { short: parts.length > 1 ? `${parts[0]} + ${parts.length - 1} more` : full, full };
}
export const sum = (counts: Counts, ...states: string[]) => states.reduce((n, s) => n + (counts[s] ?? 0), 0);

/** A process or rule has no stored state: its word comes from its task counts and says what is
 * happening now (#385): Failed (a task failed on its last attempt), Running (at least one task
 * runs), Queued (none runs, at least one waits in the scheduler), Pending (more to come, some may
 * be done), Succeeded (all done). `ended`: the run is terminal, so what had not finished is
 * Stopped and what never started is Not run. */
export function processWord(counts: Counts, ended: boolean): string {
  if (sum(counts, "failed") > 0) return "Failed";
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const done = sum(counts, "succeeded", "cached", "stored");
  if (total > 0 && done === total) return "Succeeded";
  if (ended) return sum(counts, "succeeded", "cached", "stored", "running", "aborted") === 0 ? "Not run" : "Stopped";
  if (sum(counts, "running") > 0) return "Running";
  return sum(counts, "submitted") > 0 ? "Queued" : "Pending";
}

/** A process's or rule's state and word: the server's status for the four states of ui-spec §5.2
 * (which its counts cannot tell), else `processWord`. `open`: the run's open checkpoints. */
export function processState(p: Process, ended: boolean, open: string[] = []): { state: string; word: string } {
  switch (p.status) {
    case "awaiting_checkpoint":
      return { state: p.status, word: open.length ? `Waiting for checkpoint ${open.join(", ")}` : "Waiting for a checkpoint" };
    case "not_needed":
      return { state: p.status, word: "Not needed in this run" };
    case "up_to_date":
      return { state: p.status, word: "Up to date" };
    case "no_tasks":
      return { state: p.status, word: "No task (condition or empty input)" };
    default: {
      const word = processWord(p.counts, ended);
      return { state: word, word };
    }
  }
}

/** Not needed last, the others in the server's order (ui-spec §5.2: "greyed but listed, after the others"). */
export const neededFirst = (processes: Process[]): Process[] =>
  [...processes].sort((a, b) => Number(a.status === "not_needed") - Number(b.status === "not_needed"));

/** The word of `run_stages.state`; `failed` reads Failed only when one of the stage's own tasks
 * failed, otherwise Stopped. */
export function stageWord(stage: Stage, ended: boolean): string {
  switch (stage.state) {
    case "completed":
      return "Succeeded";
    case "failed":
      return sum(stage.task_counts, "failed") > 0 ? "Failed" : "Stopped";
    case "skipped":
      return "Not run";
    case "running":
      return ended ? "Stopped" : "Running";
    case "awaiting_review":
      return "Awaiting review";
    default:
      return ended ? "Not run" : "Pending";
  }
}

/** "n of m stages done · k running", or null for a run with no stage. */
export function stagesLine(stages: Stage[]): string | null {
  if (!stages.length) return null;
  const done = stages.filter((s) => s.state === "completed").length;
  const running = stages.filter((s) => s.state === "running").length;
  return `${done} of ${stages.length} stages done · ${running} running`;
}

/** The last 6 characters of the ULID (ui-spec §4.4). */
export const shortId = (id: string): string => id.slice(-6);

/** The one duration format (ui-spec §12.8): "14 s", "38 min", "4 h", "2 h 3 min"; "—" when unknown. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return "—";
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.floor(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest ? `${Math.floor(minutes / 60)} h ${rest} min` : `${minutes / 60} h`;
}

/** A run's duration, from its start to its end ("—" before the start); `end` null: until now. */
export function duration(start: string | null, end: string | null, now = new Date()): string {
  if (!start) return "—";
  return formatDuration(((end ? new Date(end) : now).getTime() - new Date(start).getTime()) / 1000);
}

const EXECUTORS: Record<string, string> = { slurm: "SLURM", local: "Local" };
/** The server's executor as people write it (UX-PAR-33): "SLURM", "Local". */
export const executorLabel = (executor: string): string => EXECUTORS[executor] ?? executor.toUpperCase();

/** A list of tasks as shown: the rows, and the cursor of the next page. */
export type Shown = { rows: Task[]; next: string | null };

/** A refresh: the fresh first page, then the rows Load more added past it, and their cursor. */
export function refresh(shown: Shown | null, page: Page<Task>, sorted = false): Shown {
  const fresh = page.items ?? [];
  const last = fresh[fresh.length - 1];
  // a sorted list is not in id order: the tail is what stood below the first page
  const ids = new Set(sorted ? fresh.map((t) => t.id) : []);
  const after = (rows: Task[]) => (sorted ? rows.slice(fresh.length).filter((t) => !ids.has(t.id)) : rows.filter((t) => t.id > last!.id));
  const tail = shown && last && page.next ? after(shown.rows) : [];
  return tail.length ? { rows: [...fresh, ...tail], next: shown!.next } : { rows: fresh, next: page.next ?? null };
}
