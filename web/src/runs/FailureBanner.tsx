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
import { NearLimit, cause, shortFailure } from "./RunState";
import { Meter } from "./RunVisuals";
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

/** Used of asked, with a bar against the limit; the limit alone when the use was not measured. */
function Asked({ used, asked, format, near }: { used: number | null; asked: number | null; format: (n: number | null) => string; near: boolean }) {
  if (used === null) return <>{format(asked)} asked</>;
  return (
    <>
      {format(used)} of {format(asked)}
      <NearLimit on={near} />
      <Meter used={used} asked={asked} />
    </>
  );
}

function JobFailure({ run, failure, processes, slurm, onOpen, children }: { run: RunDetail; failure: Failure; processes: Process[]; slurm: boolean; onOpen: (d: Detail) => void; /** The run's other actions, after the job's own. */ children: ReactNode }) {
  const s = failure.scheduler;
  const name = label(failure);
  const snakemake = run.workflow.engine === "snakemake";
  const task = asTask(failure, processes);
  const near = nearLimit(task.resources);
  // what was not recorded is left out, not shown as a dash
  const facts = ([
    [snakemake ? "Job" : "Task", <span className="sp-mono">{failure.tag ?? lastSegment(failure.process)}</span>],
    [slurm ? "SLURM job" : "Job ID", failure.native_id && <span className="sp-mono">{failure.native_id}</span>],
    ["Memory", (s.max_rss_bytes !== null || s.req_mem_bytes !== null) && <Asked used={s.max_rss_bytes} asked={s.req_mem_bytes} format={bytes} near={near.memory} />],
    ["Time", (s.elapsed_s !== null || s.time_limit_s !== null) && <Asked used={s.elapsed_s} asked={s.time_limit_s} format={formatDuration} near={near.time} />],
    [
      failure.exit_code === null ? "Attempt" : "Exit code",
      failure.exit_code === null ? (
        failure.attempt_n
      ) : (
        <>
          <span className="sp-mono">{failure.exit_code}</span>, attempt {failure.attempt_n}
        </>
      ),
    ],
  ] as [string, ReactNode][]).filter(([, value]) => value);
  const message = failure.message && cause(failure.message) ? failure.message : null;
  const tail = failure.log_tail?.trimEnd().split("\n").slice(-TAIL_LINES).join("\n");
  return (
    <article className="sp-failure" aria-label={`${name}, attempt ${failure.attempt_n}`}>
      <div className="sp-failure-body">
        <dl className="sp-failure-facts">
          {facts.map(([term, value]) => (
            <div key={term}>
              <dt>{term}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="sp-failure-said">
          {message ? <p className="sp-failure-message">{message}</p> : !tail && <p className="sp-muted">The engine gave no cause: the {snakemake ? "job" : "task"}'s log may say it.</p>}
          {tail && (
            <pre className="sp-code sp-log-tail sp-nowrap" tabIndex={0} aria-label={`${name}, last lines`}>
              <LogLines text={tail} />
            </pre>
          )}
          {(slurm || s.usage_source) && <p className="sp-muted">{sources(s, slurm, run.workflow.engine)}</p>}
        </div>
      </div>
      <div className="sp-failure-actions">
        <Button variant="default" size="xs" leftSection={<Icon name="file" size="button" />} aria-label={`Open the log of ${name}`} onClick={() => onOpen({ kind: "task", task })}>
          Open the {snakemake ? "job" : "task"}'s log
        </Button>
        {children}
        {failure.work_dir && (
          <CopyButton
            text={failure.work_dir}
            label={snakemake ? "Copy launch directory" : "Copy work directory"}
            name={`Copy the ${snakemake ? "launch" : "work"} directory of ${name}`}
          />
        )}
      </div>
    </article>
  );
}

/** The one failure card of a failed run, first on the Summary: the cause, the run's own message said
 * once (short, the whole text behind a button; whole for a run that failed before any task), the job
 * that failed first with its key numbers and last lines, and what to do next. */
export function FailureBanner({
  run,
  processes,
  server,
  resume,
  onTasks,
  onLogs,
  onParams,
  onOpen,
}: {
  run: RunDetail;
  processes: Process[];
  server: ServerVersion | null;
  /** Resume, for a run that failed before any task: the header's button is then Copy to a new launch. */
  resume: ReactNode;
  onTasks: () => void;
  onLogs: () => void;
  onParams: () => void;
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
  const named = culprit && !headStop;
  const headline = named
    ? kind
      ? `${classWord(kind).replace(/^./, (c) => c.toUpperCase())} in ${lastSegment(culprit.process)}`
      : `${lastSegment(culprit.process)} failed`
    : short || (failed > 0 && !headStop ? `${plural(failed, w.unit, w.units)} failed, and the run stopped` : kind ? `The run stopped: ${classWord(kind)}` : "The run stopped");
  const early = run.summary.tasks.total === 0;
  const engineLog = (
    <Button variant="subtle" size="xs" onClick={onLogs}>
      Engine log
    </Button>
  );
  const others = failed > 0 && (!culprit || run.failures_total > 1) && (
    <Button variant="default" size="xs" leftSection={<Icon name="list" size="button" />} onClick={onTasks}>
      See the {plural(run.failures_total || failed, `failed ${w.unit}`, `failed ${w.units}`)}
    </Button>
  );
  return (
    <section className="sp-failbanner" aria-label="Why it failed" data-rail="" data-tone="failed">
      <header className="sp-failbanner-head">
        <span className="sp-failbanner-icon" aria-hidden="true">
          <Icon name="cross" />
        </span>
        <h2 className="sp-failbanner-title">{headline}</h2>
        {!named && kind && (
          <span className="sp-chip" data-tone="failed">
            {classWord(kind)}
          </span>
        )}
        {culprit?.scheduler.state && (
          <span className="sp-chip sp-mono" data-tone="failed">
            {culprit.scheduler.state}
          </span>
        )}
        {culprit && run.failures_total > 1 && (
          <span className="sp-muted">
            1 of {run.failures_total} failed {w.units}
          </span>
        )}
      </header>
      {named && short && <p className="sp-failbanner-message">{short}</p>}
      {message && !early && (named || message !== short) && (
        <Disclosure label="Show full message">
          <pre className="sp-code">{message}</pre>
        </Disclosure>
      )}
      {early && message && message !== short && <pre className="sp-code">{message}</pre>}
      {culprit && headStop && <p className="sp-failbanner-context">{`Running when ${engineName(run.workflow.engine)} stopped, for context:`}</p>}
      {culprit ? (
        <>
          <JobFailure run={run} failure={culprit} processes={processes} slurm={slurm} onOpen={onOpen}>
            {others}
            {engineLog}
          </JobFailure>
          {resume}
        </>
      ) : (
        <div className="sp-failure-actions">
          {others}
          <Button variant="default" size="xs" leftSection={<Icon name="file" size="button" />} onClick={onLogs}>
            Open the engine log
          </Button>
          {early && (
            <Button variant="default" size="xs" leftSection={<Icon name="sliders" size="button" />} onClick={onParams}>
              See the parameters
            </Button>
          )}
          {resume}
        </div>
      )}
    </section>
  );
}
