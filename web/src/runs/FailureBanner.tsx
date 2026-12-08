import { Button } from "@mantine/core";
import type { ReactNode } from "react";
import type { Failure, Process, RunDetail, Scheduler, ServerVersion, Task } from "../api";
import { Icon } from "../icons";
import { useServer } from "../server";
import { CopyButton } from "./CopyMenu";
import { Disclosure } from "./Disclosure";
import type { Detail } from "./JobPanel";
import { LogLines } from "./LogViewer";
import { bytes, nearLimit } from "./resources";
import { runDirectory } from "./RunHeader";
import { NearLimit, shortFailure } from "./RunState";
import { classWord, engineName, formatDuration, lastSegment, plural, words } from "./stateWord";

// The failed run's one failure banner, on the Summary above the same master-detail a running run has
// (Thomas, review round 4: "run failed à reprendre, pas clair, pas consistent"): the job that failed
// first, with its process, attempt, exit code, SLURM state and where it came from, memory and time
// asked and used, the engine's message, the last lines of its log, and "Show the job", which opens it
// in the process panel at the right (P1 Task 32 on Task 29's `failures`; ui-spec §4.4 note
// 2026-10-28, Failure summary). The other failed jobs are the Failed filter of the Tasks tab.

/** The classes of a run whose engine's head stopped with no end of its own (api §7.1). */
const HEAD_STOPS = new Set(["head_lost", "engine_fault"]);

const label = (f: Failure) => (f.tag ? `${lastSegment(f.process)} (${f.tag})` : lastSegment(f.process));

/** The last lines of a log tail shown in the banner; the whole tail is the job's log. */
const TAIL_LINES = 6;

/** Where the SLURM facts came from, in words; "SLURM accounting unavailable" when nowhere. */
function sources(s: Scheduler, slurm: boolean, engine: string | null): string {
  const asking = s.accounting === "pending" ? "asking sacct" : slurm ? "SLURM accounting unavailable" : "not measured";
  const used =
    s.usage_source === "sacct"
      ? "from sacct"
      : s.usage_source === "trace"
        ? engine === "snakemake"
          ? "from the benchmark file"
          : "from the Nextflow trace"
        : asking;
  if (!slurm) return `used: ${used}`;
  const state =
    s.state_source === "sacct" ? "from sacct" : s.state_source === "engine_message" ? "from the Snakemake SLURM plugin's message" : asking;
  return [`SLURM state: ${state}`, s.reason && `Reason: ${s.reason}`, `used: ${used}`].filter(Boolean).join(" · ");
}

/** The task the job panel opens on: what the failure knows of it, its stage from its process. */
function asTask(f: Failure, processes: Process[]): Task {
  const s = f.scheduler;
  return {
    id: f.task_id,
    process: f.process,
    tag: f.tag,
    name: null,
    state: "failed",
    stage_id: processes.find((p) => p.process === f.process)?.stage_id ?? null,
    attempt_n: f.attempt_n,
    resources: {
      cpus: null,
      memory_bytes: s.req_mem_bytes,
      time_s: s.time_limit_s,
      realtime_s: s.elapsed_s,
      cpu_percent: null,
      peak_rss_bytes: s.max_rss_bytes,
      source: null,
    },
  };
}

/** The failure the banner is about: the run's culprit (`failure.task_id`) among the failures the run
 * carries, else the first of them; none when the run carries none. */
export function failureCulprit(run: RunDetail): Failure | null {
  const culprit = (run.failure as { task_id?: unknown } | null)?.task_id;
  return run.failures.find((f) => f.task_id === culprit) ?? run.failures[0] ?? null;
}

function JobFailure({ run, failure, processes, slurm, onOpen }: { run: RunDetail; failure: Failure; processes: Process[]; slurm: boolean; onOpen: (d: Detail) => void }) {
  const s = failure.scheduler;
  const name = label(failure);
  const snakemake = run.workflow.engine === "snakemake";
  const task = asTask(failure, processes);
  const near = nearLimit(task.resources);
  const facts: [string, ReactNode][] = [
    ["Attempt", failure.attempt_n],
    [slurm ? "SLURM job" : "Job ID", <span className="sp-mono">{failure.native_id ?? "—"}</span>],
    ["Exit code", <span className="sp-mono">{failure.exit_code ?? "—"}</span>],
    [
      "Memory, asked · used",
      <>
        {bytes(s.req_mem_bytes)} · {bytes(s.max_rss_bytes)}
        <NearLimit on={near.memory} />
      </>,
    ],
    [
      "Time, limit · used",
      <>
        {formatDuration(s.time_limit_s)} · {formatDuration(s.elapsed_s)}
        <NearLimit on={near.time} />
      </>,
    ],
  ];
  const tail = failure.log_tail?.trimEnd().split("\n").slice(-TAIL_LINES).join("\n");
  return (
    <article className="sp-failure" aria-label={`${name}, attempt ${failure.attempt_n}`}>
      <p className="sp-failure-head">
        <strong>{lastSegment(failure.process)}</strong>
        {failure.tag && <span className="sp-mono sp-muted">{failure.tag}</span>}
        {s.state && (
          <span className="sp-chip sp-mono" data-tone="failed">
            {s.state}
          </span>
        )}
      </p>
      <dl className="sp-facts sp-failure-facts">
        {facts.map(([term, value]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {failure.message && <p className="sp-failure-message">{failure.message}</p>}
      {tail && (
        <pre className="sp-code sp-log-tail sp-nowrap" tabIndex={0} aria-label={`${name}, last lines`}>
          <LogLines text={tail} />
        </pre>
      )}
      <div className="sp-failure-actions">
        <Button variant="default" size="xs" leftSection={<Icon name="process" size="button" />} aria-label={`Show the job ${name}`} onClick={() => onOpen({ kind: "task", task })}>
          Show the job
        </Button>
        {failure.work_dir && (
          <CopyButton
            text={failure.work_dir}
            label={snakemake ? "Copy launch directory" : "Copy work directory"}
            name={`Copy the ${snakemake ? "launch" : "work"} directory of ${name}`}
          />
        )}
        <span className="sp-muted">{sources(s, slurm, run.workflow.engine)}</span>
      </div>
    </article>
  );
}

/** The one failure banner of a failed run: the run's own message said once (short, the whole text
 * behind a button), the job that failed first, and what to do next (the engine log, Resume, the other
 * failed jobs). */
export function FailureBanner({
  run,
  processes,
  server,
  resume,
  onTasks,
  onLogs,
  onOpen,
}: {
  run: RunDetail;
  processes: Process[];
  server: ServerVersion | null;
  /** The Resume the header also offers, here where the question is. */
  resume: ReactNode;
  onTasks: () => void;
  onLogs: () => void;
  onOpen: (d: Detail) => void;
}) {
  const slurm = useServer()?.executor === "slurm";
  const failure = run.failure as { class?: unknown; message?: unknown } | null;
  const kind = typeof failure?.class === "string" ? failure.class : null;
  const said = typeof failure?.message === "string" ? failure.message.trim() : "";
  // left out when the job's own card already shows it unchanged (CR-P3T32-04)
  const message = run.failures.some((f) => f.message?.trim() === said) ? "" : said;
  // the message short: its paths relative to the pipeline (or the run's launch directory, where the engine works)
  const dir = runDirectory(run, server);
  const short = message ? shortFailure(message, [run.workflow.location, dir ? `${dir}/launch` : null].filter((r): r is string => !!r)) : "";
  const w = words(run.workflow.engine);
  const failed = run.summary.tasks.failed;
  const culprit = failureCulprit(run);
  // the engine's head stopped (killed, lost) and no job failed on its own: the engine failed, and
  // the job it cut is context, never the cause (minikube, 2026-12-07)
  const headStop = !!kind && HEAD_STOPS.has(kind) && run.failures.every((f) => f.stopped_with_head);
  const headline =
    failed > 0 && !headStop ? `${plural(failed, w.unit, w.units)} failed, and the run stopped` : kind ? `The run stopped: ${classWord(kind)}` : "The run stopped";
  const others = failed > 0 && (!culprit || run.failures_total > 1);
  return (
    <section className="sp-failbanner" aria-label="Why it failed" data-rail="" data-tone="failed">
      <header className="sp-failbanner-head">
        <span className="sp-failbanner-icon" aria-hidden="true">
          <Icon name="cross" />
        </span>
        <h2 className="sp-failbanner-title">{short || headline}</h2>
        {kind && (
          <span className="sp-chip" data-tone="failed">
            {classWord(kind)}
          </span>
        )}
        <span className="sp-failbanner-actions">
          <Button variant="default" size="xs" leftSection={<Icon name="file" size="button" />} onClick={onLogs}>
            Open the engine log
          </Button>
          {resume}
        </span>
      </header>
      {message && (
        <Disclosure label="Show full message">
          <pre className="sp-code">{message}</pre>
        </Disclosure>
      )}
      {culprit && headStop && <p className="sp-failbanner-context">{`Running when ${engineName(run.workflow.engine)} stopped, for context:`}</p>}
      {culprit && <JobFailure run={run} failure={culprit} processes={processes} slurm={slurm} onOpen={onOpen} />}
      {others && (
        <p className="sp-failbanner-more">
          {culprit && `Showing 1 of ${run.failures_total} failed ${w.units}. `}
          <button type="button" className="sp-link-button" onClick={onTasks}>
            {w.Units}, filtered to Failed <Icon name="arrowRight" />
          </button>
        </p>
      )}
    </section>
  );
}
