import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Process, type RunDetail, type Stage, type Task, type TaskFiles as Listing, getTaskFile, listTasks } from "../api";
import { Icon, type IconName } from "../icons";
import { SectionCard, Tag, type TagTone } from "../shell/ui";
import { bytes, nearLimit, usedOf } from "./resources";
import { NearLimit, taskLabel } from "./RunState";
import { CopyButton } from "./CopyMenu";
import { Meter } from "./RunVisuals";
import { Facts, SlurmFacts } from "./SlurmFacts";
import { TaskFiles } from "./TaskFiles";
import { taskName } from "./taskName";
import { formatDuration, lastSegment, taskWord, words } from "./stateWord";

// A job (a task) opened at the same level as a process, in the Summary's master-detail: it takes the
// place of the process panel at the right, under a small "Process > job" breadcrumb that goes back
// to the process. Its sections are the ones the side sheet had: the job's facts, its resources asked
// against used, its timings, its result and exit code, its SLURM facts, its efficiency and its files
// (TaskFiles). The URL is `?p=<process>&t=<task id>` (RunDetailPage).

/** What the Summary's right panel can be asked to open: a process, or a job of one. `attempt`: a job
 * reopened from the run's URL (`&task=&attempt=`, back from a Preview), on that attempt. */
export type Detail = { kind: "process"; name: string } | { kind: "task"; task: Task; attempt?: number };

/** "Stage 2 · Align", or "Not in a stage". */
function stageLine(id: string | null, stages: Stage[]): string {
  const stage = stages.find((s) => s.id === id);
  return stage ? `Stage ${stage.position} · ${stage.name ?? stage.id}` : "Not in a stage";
}

/** "8 GB · 8 GB near limit": asked, then measured, the badge in words when near the limit. */
function Pair({ asked, used, near }: { asked: string; used: string; near?: boolean }) {
  return (
    <>
      {asked} · {used}
      <NearLimit on={!!near} />
    </>
  );
}

/** One resource as a row: its label, asked then used in words, and, once both are known, a meter of
 * used over asked (no empty bar while there is nothing to draw). */
function MeterRow({ label, value, used, asked }: { label: string; value: ReactNode; used: number | null; asked: number | null }) {
  const drawn = used !== null && asked !== null && asked > 0;
  return (
    <div className="sp-meter-row">
      <dt>{label}</dt>
      <dd>
        <span className="sp-meter-text">{value}</span>
        {drawn && <Meter used={used} asked={asked} />}
      </dd>
    </div>
  );
}

/** A task state as a Tag: the state's icon and word, in the tone of the state. */
const STATE_TAG: Record<string, { tone: TagTone; icon: IconName }> = {
  running: { tone: "info", icon: "play" },
  succeeded: { tone: "ok", icon: "check" },
  cached: { tone: "neutral", icon: "cached" },
  stored: { tone: "neutral", icon: "cached" },
  failed: { tone: "danger", icon: "cross" },
  aborted: { tone: "paused", icon: "slash" },
  submitted: { tone: "neutral", icon: "clock" },
  pending: { tone: "neutral", icon: "pause" },
};
function StateTag({ state }: { state: string }) {
  const { tone: t, icon } = STATE_TAG[state] ?? { tone: "neutral" as const, icon: "clock" as const };
  return (
    <Tag tone={t} icon={icon} className="sp-sheet-state">
      {taskWord(state)}
    </Tag>
  );
}

/** The exit code the attempt's `.exitcode` file holds, read once the listing names it present. */
function useExitCode(task: Task, listing: Listing | null): string | null {
  const [code, setCode] = useState<string | null>(null);
  const file = listing?.files.find((f) => f.kind === "exit" && f.state === "present");
  const attempt = listing?.attempt;
  useEffect(() => {
    setCode(null);
    if (!file || attempt === undefined) return;
    const controller = new AbortController();
    getTaskFile(task.id, attempt, file.name, controller.signal)
      .then((text) => setCode(text.trim().split("\n")[0] ?? null))
      .catch(() => undefined); // the row is extra: without it the files still say it
    return () => controller.abort();
  }, [task.id, attempt, file?.name]);
  return code;
}

function JobSections({ run, stages, processes, task, attempt, onProcess }: { run: RunDetail; stages: Stage[]; processes: Process[]; task: Task; attempt?: number; onProcess: (process: string) => void }) {
  const w = words(run.workflow.engine);
  const known = processes.some((p) => p.process === task.process);
  const r = task.resources;
  const used = usedOf(r); // "—", not "0 B" and "0 s", for a task that recorded nothing
  const near = nearLimit(r);
  // CON-SLURM-POLL-01: opening a job's SLURM facts reads that one task, which asks its job of
  // sacct while the run is live; the facts then show what the server has, for this task only
  // (another task's answer is never shown while the next one is read).
  const [fresh, setFresh] = useState<Task | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const exit = useExitCode(task, listing);
  const onSlurm = !!task.slurm;
  useEffect(() => {
    setFresh(null);
    if (!onSlurm) return;
    const controller = new AbortController();
    listTasks(run.id, { task: task.id, limit: 1 }, controller.signal)
      .then((page) => setFresh(page.items?.find((t) => t.id === task.id) ?? null))
      .catch(() => undefined); // the list's own facts stay
    return () => controller.abort();
  }, [run.id, task.id, onSlurm]);
  const cores = used.cpuPercent === null ? null : used.cpuPercent / 100;
  // the job's key facts in one grid: the process, its stage, the attempt, and the result once there is one
  const facts: [string, ReactNode][] = [
    [
      w.Group,
      known ? (
        <button type="button" className="sp-link-button" aria-label={`Open ${w.group} ${task.process}`} onClick={() => onProcess(task.process)}>
          <span className="sp-mono">{lastSegment(task.process)}</span> <Icon name="arrowRight" />
        </button>
      ) : (
        <span className="sp-mono">{task.process}</span>
      ),
    ],
    ["Stage", stageLine(task.stage_id, stages)],
    ["Last attempt", task.attempt_n ?? "—"],
    ...(exit !== null ? ([["Exit code", <Tag key="exit" tone={exit === "0" ? "ok" : "danger"} icon={exit === "0" ? "check" : "cross"}>{exit}</Tag>]] as [string, ReactNode][]) : []),
    ...(listing?.native_id ? ([["SLURM job ID", <span key="job" className="sp-mono">{listing.native_id}</span>]] as [string, ReactNode][]) : []),
  ];
  return (
    <>
      <div className="sp-job-top">
        <SectionCard title="Job" section="runs" className="sp-sheet-card">
          <Facts facts={facts} variant="sp-job-facts" />
        </SectionCard>
        <SectionCard title="Resources" section="runs" className="sp-sheet-card">
          <dl className="sp-meters">
            <MeterRow
              label="CPUs · CPU %"
              value={<Pair asked={r.cpus === null ? "—" : String(r.cpus)} used={used.cpuPercent === null ? "—" : `${Math.round(used.cpuPercent)} %`} />}
              used={cores}
              asked={r.cpus}
            />
            <MeterRow label="Memory, asked · peak" value={<Pair asked={bytes(r.memory_bytes)} used={bytes(used.peak)} near={near.memory} />} used={used.peak} asked={r.memory_bytes} />
            <MeterRow label="Time limit · duration" value={<Pair asked={formatDuration(r.time_s)} used={formatDuration(used.realtime)} near={near.time} />} used={used.realtime} asked={r.time_s} />
          </dl>
        </SectionCard>
      </div>
      <div className="sp-job-mid">
        <SlurmFacts task={fresh?.id === task.id ? fresh : task} />
      </div>
      <SectionCard title="Files" section="runs" className="sp-sheet-card">
        <TaskFiles run={run} task={task} attempt={attempt} onListing={setListing} />
      </SectionCard>
    </>
  );
}


interface Props {
  run: RunDetail;
  stages: Stage[];
  processes: Process[];
  task: Task;
  attempt?: number;
  /** The breadcrumb's "Process": back to the process panel. */
  onProcess: (process: string) => void;
}

/** The job's panel: the breadcrumb, a head with the rule, its state, ID and wildcards, then the
 * sections. It takes the focus when it opens, so a keyboard user lands on it. */
export function JobPanel({ run, stages, processes, task, attempt, onProcess }: Props) {
  const w = words(run.workflow.engine);
  const shown = useRef<HTMLElement>(null);
  useEffect(() => shown.current?.focus({ preventScroll: true }), [task.id]);
  const label = taskLabel(task);
  const { title, parts } = taskName(task);
  return (
    <section ref={shown} className="sp-focus sp-job" aria-label={`${label}, ${w.unit}`} tabIndex={-1}>
      <nav aria-label="Breadcrumb" className="sp-crumbs">
        <ol>
          <li>
            <button type="button" className="sp-link-button" aria-label={`Back to ${w.group} ${task.process}`} onClick={() => onProcess(task.process)}>
              <span className="sp-mono">{lastSegment(task.process)}</span>
            </button>
          </li>
          <li>
            <Icon name="chevronRight" />
            <span aria-current="page">{w.Unit}</span>
          </li>
        </ol>
      </nav>
      <header className="sp-job-head">
        <div className="sp-job-titles">
          <h3 className="sp-job-title">
            {/* the rule alone is shown; its parts are the tags below, and the whole label names the panel */}
            <span aria-hidden="true">{title}</span>
            <span className="sp-sr">{label}</span>
          </h3>
          <p className="sp-job-kind">
            <span>{w.Unit}</span>
            <span className="sp-mono">{task.id}</span>
            <CopyButton text={task.id} label="Copy" name={`Copy the ${w.unit} ID`} />
          </p>
          {parts.length > 0 && (
            <ul className="sp-sheet-parts" aria-label={run.workflow.engine === "snakemake" ? "Wildcards" : "Tag"}>
              {parts.map((p) => (
                <li key={`${p.key}=${p.value}`}>
                  <Tag tone="brand">{p.key === null ? p.value : `${p.key}: ${p.value}`}</Tag>
                </li>
              ))}
            </ul>
          )}
        </div>
        <StateTag state={task.state} />
      </header>
      <JobSections key={task.id} run={run} stages={stages} processes={processes} task={task} attempt={attempt} onProcess={onProcess} />
    </section>
  );
}
