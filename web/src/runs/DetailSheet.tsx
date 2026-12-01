import { Button, Drawer } from "@mantine/core";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type Counts, type Process, type RunDetail, type Stage, type Task, type TaskFiles as Listing, getTaskFile, listTasks } from "../api";
import { Icon, type IconName } from "../icons";
import { useFrames } from "../live";
import { usePhone } from "../shell/layout";
import { IconChip, SectionCard, Tag, type TagTone } from "../shell/ui";
import { bytes, nearLimit } from "./resources";
import { efficiencyFacts } from "./ByProcess";
import { CheckpointMark, NearLimit, TaskName, Word, taskLabel } from "./RunState";
import { CopyButton } from "./CopyMenu";
import { Meter, SegBar } from "./RunVisuals";
import { Facts, SlurmFacts } from "./SlurmFacts";
import { TaskFiles } from "./TaskFiles";
import { taskName } from "./taskName";
import { type Shown, isTerminal, lastSegment, neededFirst, processState, refresh, stageWord, sum, taskWord, total, words, formatDuration } from "./stateWord";

// The detail of a stage, a process (a rule) or a task (a job), in a side sheet (LiteTaskFiles,
// MLiteTaskFilesSheet; P3-parD, Thomas 2026-10-31: "steps & stages pas clickable, pas de détails"):
// a 560 px right sheet on a desktop, a bottom sheet on the phone (UI-12); Mantine's Drawer is
// aria-modal, traps focus, closes on Escape and returns focus to its opener (ui-spec §4.11). Its head
// stays on top: the title, a task's state in icon and word, and Close. A stage lists its processes, a
// process its tasks (GET /tasks?process=, paged), a task what 0.0.1 serves of it; each view opens the
// next, and Back returns. A task shows its attempt, its resources and its files (TaskFiles, P1
// Task 32 on Tasks 28 and 29's routes).

/** `attempt`: a task's sheet reopened from the run's URL, on that attempt, focus on its title. */
export type Detail = { kind: "stage"; id: string } | { kind: "process"; name: string } | { kind: "task"; task: Task; attempt?: number };

interface Props {
  run: RunDetail;
  stages: Stage[];
  processes: Process[];
  /** The views opened, the shown one last. */
  views: Detail[];
  onOpen: (view: Detail) => void;
  onBack: () => void;
  onClose: () => void;
  onTasks: (process: string) => void;
}

function title(view: Detail, stages: Stage[]): string {
  if (view.kind === "process") return lastSegment(view.name);
  if (view.kind === "task") return taskLabel(view.task);
  const stage = stages.find((s) => s.id === view.id);
  return stage?.name ?? view.id;
}

/** "Stage 2 · Align", or "Not in a stage". */
function stageLine(id: string | null, stages: Stage[]): string {
  const stage = stages.find((s) => s.id === id);
  return stage ? `Stage ${stage.position} · ${stage.name ?? stage.id}` : "Not in a stage";
}

/** The counts as chips: done of all, then running, queued, pending, failed, cached and retried. */
function CountChips({ counts, retries, label }: { counts: Counts; retries: number; label: string }) {
  const chips = [
    { key: "done", text: `${sum(counts, "succeeded", "cached", "stored")} of ${total(counts)} done`, tone: "succeeded" },
    { key: "running", text: `${sum(counts, "running")} running`, tone: "running" },
    { key: "queued", text: `${sum(counts, "submitted")} queued`, tone: "queued" },
    { key: "pending", text: `${sum(counts, "pending")} pending`, tone: "queued" },
    { key: "failed", text: `${sum(counts, "failed")} failed`, tone: "failed" },
    { key: "cached", text: `${sum(counts, "cached", "stored")} cached`, tone: "cached" },
    { key: "retried", text: `${retries} retried`, tone: "review" },
  ];
  return (
    <ul className="sp-counts" aria-label={label}>
      {chips.map((chip) => (
        <li key={chip.key} className="sp-chip" data-tone={chip.tone}>
          {chip.text}
        </li>
      ))}
    </ul>
  );
}

/** A process's tasks, 50 at a time, each opening its detail, read again on each frame of an active
 * run (FU-P3-80). Every row has the same two columns, named by a header: the task, then its state. */
function ProcessTasks({ run, process, name, onOpen }: { run: RunDetail; process: string; name: string; onOpen: (t: Task) => void }) {
  const w = words(run.workflow.engine);
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reads = useRef(0); // only the latest first page is shown
  const first = (signal?: AbortSignal) => {
    const mine = ++reads.current;
    return listTasks(run.id, { process, limit: 50 }, signal)
      .then((page) => {
        if (mine !== reads.current) return;
        setShown((s) => refresh(s, page));
        setError(null);
      })
      .catch((e: Error) => signal?.aborted || mine !== reads.current || setError(e.message));
  };
  // a Load more in flight: a second click meanwhile would add the same page twice
  const [loading, setLoading] = useState(false);
  const more = (cursor: string) => {
    if (loading) return;
    setLoading(true);
    listTasks(run.id, { process, limit: 50, cursor })
      .then((page) => {
        setShown((s) => ({ rows: [...(s?.rows ?? []), ...(page.items ?? [])], next: page.next ?? null }));
        setError(null);
      })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    const controller = new AbortController();
    setShown(null);
    first(controller.signal);
    return () => controller.abort();
  }, [run.id, process]);
  useFrames(() => first(), run.id, !isTerminal(run.state));
  // a failed re-read keeps the rows (and the focused one) under the alert (CR-P3FU80-02)
  const alert = error && <p role="alert">The {w.units} could not be read: {error}</p>;
  if (shown === null) return alert || <p className="sp-muted">Loading the {w.units}…</p>;
  if (!shown.rows.length) return alert || <p className="sp-muted">No {w.unit} reported yet.</p>;
  return (
    <>
      {alert}
      <div className="sp-task-head" aria-hidden="true">
        <span>{w.Unit}</span>
        <span>State</span>
      </div>
      <ul className="sp-sheet-list sp-task-rows" aria-label={`${w.Units} of ${name}`}>
        {shown.rows.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              className="sp-sheet-row"
              aria-label={`Open ${w.unit} ${taskLabel(t)}, ${taskWord(t.state)}`}
              onClick={() => onOpen(t)}
            >
              <span className="sp-task-name">
                <TaskName task={t} />
              </span>
              <Word state={t.state} word={taskWord(t.state)} />
            </button>
          </li>
        ))}
      </ul>
      {shown.next && (
        <div>
          <Button variant="default" aria-busy={loading} disabled={loading} onClick={() => more(shown.next!)}>
            Load more {w.units}
          </Button>
        </div>
      )}
    </>
  );
}

/** What a checkpoint does, and what a resume skips (ui-spec §5.2; Snakemake's data-dependent
 * conditional execution, research note dag-temp-slurm-efficiency-2026-11-07 §2). */
const CHECKPOINT_LINE =
  "A checkpoint: once its jobs succeed, Snakemake updates the DAG from their outputs. A resume skips the jobs that finished and updates the DAG from the outputs they left.";

function ProcessView({ run, stages, process, onOpen, onTasks }: { run: RunDetail; stages: Stage[]; process: Process; onOpen: Props["onOpen"]; onTasks: Props["onTasks"] }) {
  const w = words(run.workflow.engine);
  const name = lastSegment(process.process);
  const { state, word } = processState(process, isTerminal(run.state), run.summary.open_checkpoints);
  const efficiency = efficiencyFacts(process.efficiency, w);
  return (
    <>
      <p className="sp-mono sp-sheet-name">{process.process}</p>
      <p className="sp-sub">
        <Word state={state} word={word} />
        {process.is_checkpoint && <CheckpointMark />}
        <span>{stageLine(process.stage_id, stages)}</span>
      </p>
      {process.is_checkpoint && <p className="sp-muted">{CHECKPOINT_LINE}</p>}
      <SegBar counts={process.counts} lower={process.lower_bound} size="lg" />
      <CountChips counts={process.counts} retries={process.retries} label={`${w.Units} of ${name} by state`} />
      {efficiency.length > 0 && (
        <SectionCard title="Efficiency" icon="pulse" section="runs" className="sp-sheet-card">
          <Facts facts={efficiency} />
        </SectionCard>
      )}
      <SectionCard
        title={w.Units}
        icon="list"
        section="runs"
        className="sp-sheet-card"
        actions={
          <Button variant="default" size="xs" aria-label={`Open ${name} in ${w.Units}`} onClick={() => onTasks(process.process)}>
            Open in {w.Units}
          </Button>
        }
      >
        <ProcessTasks run={run} process={process.process} name={name} onOpen={(task) => onOpen({ kind: "task", task })} />
      </SectionCard>
    </>
  );
}

function StageView({ run, stage, processes, onOpen }: { run: RunDetail; stage: Stage; processes: Process[]; onOpen: Props["onOpen"] }) {
  const w = words(run.workflow.engine);
  const ended = isTerminal(run.state);
  const mine = processes.filter((p) => p.stage_id === stage.id);
  const word = stageWord(stage, ended);
  const name = stage.name ?? stage.id;
  return (
    <>
      <p className="sp-sub">
        <span>Stage {stage.position}</span>
        <span className="sp-chip">{stage.source === "declared" ? "Declared" : "Detected"}</span>
        <Word state={word} word={word} />
      </p>
      <SegBar counts={stage.task_counts} size="lg" />
      <CountChips counts={stage.task_counts} retries={mine.reduce((n, p) => n + p.retries, 0)} label={`${w.Units} of ${name} by state`} />
      <SectionCard title={w.Groups} icon="layers" section="runs" className="sp-sheet-card">
      {mine.length === 0 ? (
        <p className="sp-muted">No {w.group} reported in this stage yet.</p>
      ) : (
        <ul className="sp-sheet-list" aria-label={`${w.Groups} of ${name}`}>
          {neededFirst(mine).map((p) => {
            const { state, word: pw } = processState(p, ended, run.summary.open_checkpoints);
            return (
              <li key={p.process}>
                <button type="button" className="sp-sheet-row" aria-label={`Open ${w.group} ${p.process}`} onClick={() => onOpen({ kind: "process", name: p.process })}>
                  <span className="sp-mono sp-grow">{lastSegment(p.process)}</span>
                  <span className="sp-muted">
                    {sum(p.counts, "succeeded", "cached", "stored")} / {total(p.counts)}
                  </span>
                  <Word state={state} word={pw} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      </SectionCard>
    </>
  );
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

/** One resource as a row: its label, asked then used in words, and a meter of used over asked. */
function MeterRow({ label, value, used, asked }: { label: string; value: ReactNode; used: number | null; asked: number | null }) {
  return (
    <div className="sp-meter-row">
      <dt>{label}</dt>
      <dd>
        <span className="sp-meter-text">{value}</span>
        <Meter used={used} asked={asked} />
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

function TaskView({ run, stages, processes, task, attempt, onOpen }: { run: RunDetail; stages: Stage[]; processes: Process[]; task: Task; attempt?: number; onOpen: Props["onOpen"] }) {
  const w = words(run.workflow.engine);
  const known = processes.some((p) => p.process === task.process);
  const r = task.resources;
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
  const cores = r.cpu_percent === null ? null : r.cpu_percent / 100;
  const identity: [string, ReactNode][] = [
    ["Last attempt", task.attempt_n ?? "—"],
    [
      w.Group,
      known ? (
        <button type="button" className="sp-link-button" aria-label={`Open ${w.group} ${task.process}`} onClick={() => onOpen({ kind: "process", name: task.process })}>
          <span className="sp-mono">{lastSegment(task.process)}</span> <Icon name="arrowRight" />
        </button>
      ) : (
        <span className="sp-mono">{task.process}</span>
      ),
    ],
    ["Stage", stageLine(task.stage_id, stages)],
  ];
  const result: [string, ReactNode][] = [
    ...(exit !== null ? ([["Exit code", <Tag key="exit" tone={exit === "0" ? "ok" : "danger"} icon={exit === "0" ? "check" : "cross"}>{exit}</Tag>]] as [string, ReactNode][]) : []),
    ...(listing?.native_id ? ([["SLURM job ID", <span key="job" className="sp-mono">{listing.native_id}</span>]] as [string, ReactNode][]) : []),
  ];
  return (
    <>
      <SectionCard title="Job" icon="process" section="runs" className="sp-sheet-card">
        <Facts facts={identity} />
      </SectionCard>
      <SectionCard title="Resources" icon="cpu" section="runs" description="Asked, then used" className="sp-sheet-card">
        <dl className="sp-meters">
          <MeterRow
            label="CPUs · CPU %"
            value={<Pair asked={r.cpus === null ? "—" : String(r.cpus)} used={r.cpu_percent === null ? "—" : `${Math.round(r.cpu_percent)} %`} />}
            used={cores}
            asked={r.cpus}
          />
          <MeterRow label="Memory, asked · peak" value={<Pair asked={bytes(r.memory_bytes)} used={bytes(r.peak_rss_bytes)} near={near.memory} />} used={r.peak_rss_bytes} asked={r.memory_bytes} />
        </dl>
      </SectionCard>
      <SectionCard title="Timings" icon="clock" section="runs" description="Time limit, then the time it took" className="sp-sheet-card">
        <dl className="sp-meters">
          <MeterRow label="Time limit · duration" value={<Pair asked={formatDuration(r.time_s)} used={formatDuration(r.realtime_s)} near={near.time} />} used={r.realtime_s} asked={r.time_s} />
        </dl>
      </SectionCard>
      {result.length > 0 && (
        <SectionCard title="Result" icon="flag" section="runs" className="sp-sheet-card">
          <Facts facts={result} />
        </SectionCard>
      )}
      <SlurmFacts task={fresh?.id === task.id ? fresh : task} />
      <SectionCard title="Files" icon="folder" section="runs" description="Paths and the attempt's files" className="sp-sheet-card">
        <TaskFiles run={run} task={task} attempt={attempt} onListing={setListing} />
      </SectionCard>
    </>
  );
}

export function DetailSheet({ run, stages, processes, views, onOpen, onBack, onClose, onTasks }: Props) {
  const phone = usePhone();
  const w = words(run.workflow.engine);
  const view = views[views.length - 1] ?? null;
  const shown = useRef<HTMLElement>(null);
  const last = useRef<Detail | null>(null);
  // a new view in an open sheet takes the focus; the first one leaves it to the Drawer
  useEffect(() => {
    if (view && last.current && last.current !== view) shown.current?.focus();
    last.current = view;
  }, [view]);
  const name = view ? title(view, stages) : "";
  const taskParts = view?.kind === "task" ? taskName(view.task).parts : [];
  const previous = views.length > 1 ? title(views[views.length - 2], stages) : null;
  let body = null;
  if (view?.kind === "process") {
    const process = processes.find((p) => p.process === view.name);
    body = process ? <ProcessView run={run} stages={stages} process={process} onOpen={onOpen} onTasks={onTasks} /> : null;
  } else if (view?.kind === "stage") {
    const stage = stages.find((s) => s.id === view.id);
    body = stage ? <StageView run={run} stage={stage} processes={processes} onOpen={onOpen} /> : null;
  } else if (view?.kind === "task") {
    body = <TaskView key={view.task.id} run={run} stages={stages} processes={processes} task={view.task} attempt={view.attempt} onOpen={onOpen} />;
  }
  return (
    <Drawer.Root opened={view !== null} onClose={onClose} position={phone ? "bottom" : "right"} size={phone ? "90%" : 560} returnFocus>
      <Drawer.Overlay />
      <Drawer.Content className={phone ? "sp-sheet-bottom" : undefined}>
        <Drawer.Header className="sp-sheet-head">
          <IconChip icon={view?.kind === "stage" ? "layers" : "process"} size="lg" section="runs" />
          {/* reopened from the URL, the focus trap starts on the title (data-autofocus), not on Close */}
          <div className="sp-sheet-titles">
            <Drawer.Title className="sp-sheet-title">
              {view?.kind === "task" ? (
                <span {...(view.attempt ? { "data-autofocus": true, tabIndex: -1 } : {})}>
                  {/* the rule alone is shown; its parts are the tags below, and the whole label names the sheet */}
                  <span aria-hidden="true">{taskName(view.task).title}</span>
                  <span className="sp-sr">{name}</span>
                </span>
              ) : (
                name
              )}
            </Drawer.Title>
            {view?.kind === "task" && (
              <p className="sp-sheet-kind">
                <span>{w.Unit}</span>
                <span className="sp-mono">{view.task.id}</span>
                <CopyButton text={view.task.id} label="Copy" name={`Copy the ${w.unit} ID`} />
              </p>
            )}
            {taskParts.length > 0 && (
              <ul className="sp-sheet-parts" aria-label={run.workflow.engine === "snakemake" ? "Wildcards" : "Tag"}>
                {taskParts.map((p) => (
                  <li key={`${p.key}=${p.value}`}>
                    <Tag tone="brand">{p.key === null ? p.value : `${p.key}: ${p.value}`}</Tag>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {view?.kind === "task" && <StateTag state={view.task.state} />}
          <Drawer.CloseButton aria-label="Close" size={phone ? 44 : 36} icon={<Icon name="cross" />} />
        </Drawer.Header>
        <Drawer.Body>
          {view && (
            <section key={views.length} ref={shown} className="sp-sheet" aria-label={name} tabIndex={-1}>
              {previous && (
                <button type="button" className="sp-link-button" onClick={onBack}>
                  <Icon name="chevronLeft" /> Back to {previous}
                </button>
              )}
              {body ?? <p className="sp-muted">The server no longer reports it for this run.</p>}
            </section>
          )}
        </Drawer.Body>
      </Drawer.Content>
    </Drawer.Root>
  );
}
