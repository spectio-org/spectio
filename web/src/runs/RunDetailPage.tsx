import { Button, Modal, SegmentedControl, Select, Tabs } from "@mantine/core";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, type Ref, Suspense, lazy, useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ApiError,
  type LogSource,
  type Page,
  type Process,
  type RunDetail,
  type ServerVersion,
  type Stage,
  type Task,
  cancelRun,
  getLog,
  type Inspected,
  getRun,
  inspect,
  listProcesses,
  listStages,
  listTasks,
  logUrl,
} from "../api";
import { Icon, type IconName, groupIcon } from "../icons";
import { type Section, effectiveDefault, schemaFields } from "../launch/schemaFields";
import { LiveStatus, useFrames } from "../live";
import { GRAPH_VIEW, useFeatures } from "./graph/features";
import { type GraphSearch, graphSearch } from "./graph/settings";

// the graph, with React Flow and dagre: a lazy chunk, out of the main bundle (issue #160)
const GraphPanel = lazy(() => import("./graph/GraphPanel").then((m) => ({ default: m.GraphPanel })));
import { useWho } from "../access";
import { useServer } from "../server";
import { HistoryPanel } from "./RunSharing";
import { usePageCrumb } from "../shell/crumb";
import { FoldSection } from "../shell/FoldSection";
import { usePhone } from "../shell/layout";
import { EmptyState, ErrorPanel } from "../shell/States";
import { Toolbar, ToolbarSearch } from "../shell/Toolbar";
import { useAccountingReads } from "./accounting";
import { IconChip } from "../shell/ui";
import { PillTabs } from "./RunVisuals";
import { ProcessFocus, ProcessRows, noneText, selectedProcess } from "./ProcessMaster";
import { CopyButton, useCopyStatus } from "./CopyMenu";
import { TASK_ID, taskSearch } from "./explorer";
import { Disclosure } from "./Disclosure";
import { FailureBanner, failureCulprit } from "./FailureBanner";
import { type Detail, JobPanel } from "./JobPanel";
import { LogLines, LogViewer, ToolButton } from "./LogViewer";
import { ByProcess } from "./ByProcess";
import { IdentityCells, IdentityHeads, identityColumns } from "./TaskIdentity";
import { bytes, isLow, isNear, nearLimit, percent, resourcesLine } from "./resources";
import { ResultsSection } from "./ResultsSection";
import { ResumeAction } from "./ResumeDialog";
import { RunHeader, runDirectory } from "./RunHeader";
import { CheckpointMark, Low, NearLimit, NameTip, ProcessName, Progress, TaskName, Word, runName, taskLabel } from "./RunState";
import {
  engineName,
  formatDuration,
  isTerminal,
  lastSegment,
  neededFirst,
  plural,
  processState,
  refresh,
  type Shown,
  stageWord,
  sum,
  taskWord,
  tone,
  total,
  words,
} from "./stateWord";

export const RUN_ID = /^run_[0-7][0-9A-HJKMNP-TV-Z]{25}$/; // api §7, as the server checks it
const CANCELLABLE = new Set(["queued", "running"]);
const LOGS: { source: LogSource; label: string }[] = [
  { source: "head-out", label: "Head output" },
  { source: "head-err", label: "Head errors" },
  { source: "engine", label: "Engine log" },
];

/** The run's log sources: Head errors only when its head wrote head.err (FU-P3-124). */
const logsOf = (run: RunDetail) => LOGS.filter((l) => l.source !== "head-err" || run.head_logs.includes("head-err"));

const TABS = ["summary", "results", "tasks", "parameters", "logs", "graph", "history"] as const;
type Tab = (typeof TABS)[number];

type RunSearch = { tab?: Tab; source?: LogSource; from?: "summary"; process?: string; p?: string; t?: string; task?: string; attempt?: number } & GraphSearch;

/** The run's URL keeps its tab, the log source on Logs (?tab=logs&source=engine, with &from=summary
 * when the Summary's last lines opened it: Logs then shows Back to Summary) and the process
 * on Tasks (?tab=tasks&process=ALIGN), so a view can be linked and reloaded; anything else falls
 * back to the Summary, the engine log and every process. The Summary keeps its process (`?p=ALIGN`)
 * and, when a job is open in its right panel, that job (`&t=<task id>`). `&task=<id>&attempt=<n>`
 * opens that job on that attempt (ui-spec §4.4.1, Back to the job). The Graph tab keeps its view
 * (?tab=graph&level=&layout=&overlay=&show=&q=&node=, graph/settings.ts). */
export function runSearch(search: Record<string, unknown>): RunSearch {
  return { ...tabSearch(search), ...taskSearch(search) };
}

function tabSearch(search: Record<string, unknown>): RunSearch {
  // "summary" stays in the URL: a finished run opens on Results unless a tab is chosen
  const tab = TABS.find((t) => t === search.tab);
  // the Summary's selected process (?p=), kept with the tab when it is named
  if (tab === undefined || tab === "summary") {
    const p = typeof search.p === "string" && search.p !== "" ? { p: search.p } : {};
    const t = typeof search.t === "string" && TASK_ID.test(search.t) ? { t: search.t } : {};
    if (p.p || t.t) return { ...(tab ? { tab } : {}), ...p, ...t };
  }
  // Tasks keeps its process, and the job open in it (`&t=`): a job opened there stays there
  if (tab === "tasks") {
    const process = typeof search.process === "string" && search.process !== "" ? { process: search.process } : {};
    const t = typeof search.t === "string" && TASK_ID.test(search.t) ? { t: search.t } : {};
    return { tab, ...process, ...t };
  }
  if (tab === "graph") return { tab, ...graphSearch(search) };
  if (tab !== "logs") return tab ? { tab } : {};
  const source = LOGS.find((l) => l.source === search.source)?.source ?? "engine";
  return search.from === "summary" ? { tab, source, from: "summary" } : { tab, source };
}

type Words = ReturnType<typeof words>;


/** A process's name as the button that opens its detail; the label names the row. */
function OpenProcess({ name, w, onOpen }: { name: string; w: Words; onOpen: (d: Detail) => void }) {
  return (
    <NameTip label={name}>
      <button type="button" className="sp-link-button sp-open" aria-label={`Open ${w.group} ${name}`} onClick={() => onOpen({ kind: "process", name })}>
        <ProcessName name={name} />
      </button>
    </NameTip>
  );
}

/** On the phone, one card per process (MLiteRunDetail; UX-PAR-10): name and state word, the
 * bar, then the counts the table has in columns. */
type Rows = { processes: Process[]; ended: boolean; open: string[]; label: string; w: Words; onOpen: (d: Detail) => void };

/** The process's name, and the "Checkpoint" mark of a checkpoint rule. */
function NameCell({ p, w, onOpen }: { p: Process; w: Words; onOpen: (d: Detail) => void }) {
  return (
    <>
      <OpenProcess name={p.process} w={w} onOpen={onOpen} />
      {p.is_checkpoint && <CheckpointMark />}
    </>
  );
}

function ProcessCards({ processes, ended, open, label, w, onOpen }: Rows) {
  return (
    <ul className="sp-cards-list" aria-label={label}>
      {neededFirst(processes).map((p) => {
        const all = total(p.counts);
        const done = sum(p.counts, "succeeded", "cached", "stored");
        const { state, word } = processState(p, ended, open);
        return (
          <li key={p.process} className="sp-row-card" data-rail="" data-tone={tone(state)} data-quiet={p.status === "not_needed" || undefined}>
            <span className="sp-row-card-top">
              <span>
                <NameCell p={p} w={w} onOpen={onOpen} />
              </span>
              <Word state={state} word={word} />
            </span>
            {all ? <Progress bar done={done} total={all} lower={p.lower_bound} unit={w.units} /> : <span className="sp-done">{noneText(p, w)}</span>}
            <span className="sp-muted">
              {sum(p.counts, "running")} running · {sum(p.counts, "submitted")} queued · {sum(p.counts, "pending")} pending ·{" "}
              {sum(p.counts, "failed")} failed · {p.retries} retried
            </span>
          </li>
        );
      })}
    </ul>
  );
}

type TableRows = Rows & { selected?: string; onSelect: (process: string) => void };

/** The processes of a group: on the phone one card each, on a desktop the master's compact rows. */
function ProcessTable({ processes, ended, open, label, w, onOpen, selected, onSelect }: TableRows) {
  const phone = usePhone();
  if (!processes.length) return <p className="sp-muted">No {w.unit} started.</p>;
  if (phone) return <ProcessCards processes={processes} ended={ended} open={open} label={label} w={w} onOpen={onOpen} />;
  return <ProcessRows processes={neededFirst(processes)} ended={ended} open={open} label={label} w={w} selected={selected} onSelect={onSelect} />;
}

/** A Snakemake target run as the chain Launch showed (ui-spec §4.15): the rules it runs in pipeline
 * order, each with its jobs done and its state's tone, the target last; then the rules it does not
 * need, dimmed. The process table below keeps the counts. */
function TargetSteps({ run, steps, outside, ended, open }: { run: RunDetail; steps: Process[]; outside: string[]; ended: boolean; open: string[] }) {
  const target = run.target?.name;
  return (
    <div className="sp-target-steps">
      <ol className="sp-steps" aria-label="Steps to the target">
        {[...steps]
          .sort((x, y) => (x.pipeline_order ?? 0) - (y.pipeline_order ?? 0))
          .map((p) => {
            const { state, word } = processState(p, ended, open);
            const done = sum(p.counts, "succeeded", "cached", "stored");
            return (
              <li key={p.process} className="sp-step" data-tone={tone(state)} data-target={p.process === target || undefined}>
                <ProcessName name={p.process} />
                <span className="sp-step-count">
                  <Word state={state} word={word} /> <Progress done={done} total={total(p.counts)} lower={p.lower_bound} />
                  {p.process === target && " · target"}
                </span>
              </li>
            );
          })}
      </ol>
      {outside.length > 0 && (
        <ul className="sp-steps sp-steps-out" aria-label="Rules outside the target">
          {outside.map((r) => (
            <li key={r} className="sp-step">
              <span className="sp-mono">{r}</span>
              <span className="sp-step-count">not needed</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Stages in position order, each opening to its processes; or the flat list (ui-spec §4.4 note). */
function StagesOrProcesses({
  run,
  stages,
  processes,
  selected,
  onSelect,
  job,
  picked,
  onList,
  onTasks,
  onTasksOf,
  onOpen,
}: {
  run: RunDetail;
  stages: Stage[];
  processes: Process[];
  /** The process shown at the right (`?p=`), and the choice of another. */
  selected: string | undefined;
  onSelect: (process: string) => void;
  /** The job open at the right (`&t=`): it takes the process panel's place. */
  job: { task: Task; attempt?: number } | null;
  /** A process was chosen (`?p=`): on the phone it replaces the cards, with a way back (`onList`). */
  picked: boolean;
  onList: () => void;
  onTasks: () => void;
  /** The Tasks tab on one process, every state. */
  onTasksOf: (process: string) => void;
  onOpen: (d: Detail) => void;
}) {
  const phone = usePhone();
  const ended = isTerminal(run.state);
  const w = words(run.workflow.engine);
  const engine = engineName(run.workflow.engine);
  const open = run.summary.open_checkpoints ?? [];
  const updates = run.summary.dag_updates ?? 0;
  // a target run lists what it runs; the rules it does not need are listed apart (ui-spec §4.15)
  const outside = run.target ? processes.filter((p) => p.status === "not_needed").map((p) => p.process) : [];
  const listed = outside.length ? processes.filter((p) => p.status !== "not_needed") : processes;
  const note = (
    <>
      {run.stall && (
        <p role="status" className="sp-note">
          {`${run.stall.tasks === 1 ? "1 task is" : `${run.stall.tasks} tasks are`} running but their SLURM jobs are gone from squeue and sacct since ${new Date(run.stall.since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`}
        </p>
      )}
      {run.stages_note && (
        <p role="note" className="sp-muted">
          {run.stages_note}
        </p>
      )}
      {processes.length > 0 && processes.every((p) => p.status === "up_to_date") && (
        <p role="note" className="sp-note">
          Nothing to run: all outputs are up to date
        </p>
      )}
      {open.length > 0 && (
        <p role="note" className="sp-note">
          The DAG grows after checkpoint {open.join(", ")}: more {w.units} may come.
        </p>
      )}
      {/* the old and new totals and the checkpoint's name are not served yet (FU-P3-54) */}
      {updates > 0 && (
        <p className="sp-muted">
          DAG updated after a checkpoint{updates > 1 ? ` (${updates} times)` : ""}: the {w.unit} count includes the new {w.units}.
        </p>
      )}
    </>
  );
  const legend = (
    <p className="sp-legend">
      Failed: a {w.unit} failed on its last attempt. Running: at least one {w.unit} is running. Queued: none is
      running and some wait in the scheduler. Pending: more {w.units} are to come, even when some are done. Succeeded:
      every {w.unit} succeeded or was reused. Stopped: the run ended before it finished.{" "}
      {run.workflow.engine === "snakemake"
        ? `Waiting for checkpoint: its jobs may appear once the checkpoint ends. Up to date: its outputs already exist. ${
            run.target
              ? "Outside the target: the rule is not needed to make the target."
              : "Not needed in this run: the targets or an input function left it out."
          } "at least": a checkpoint is open and more jobs may come.`
        : "No task (condition or empty input): a when: condition was false, or its input was empty. Processes the script does not call in this run are not listed."}
    </p>
  );
  // the long legend waits behind its button (inbox #161)
  const legendBox = <Disclosure label="What the states mean">{legend}</Disclosure>;
  // Run C: the list at the left, the chosen process at the right (a desktop; the phone keeps its cards)
  const focus = selectedProcess(processes, selected);
  // back from a job, the process panel takes the focus the job's panel had
  const hadJob = useRef(false);
  const fromJob = hadJob.current && !job;
  hadJob.current = !!job;
  const detail = job ? (
    <JobPanel
      run={run}
      stages={stages}
      processes={processes}
      task={job.task}
      attempt={job.attempt}
      onProcess={(process) => onOpen({ kind: "process", name: process })}
    />
  ) : focus ? (
    <ProcessFocus
      key={focus.process}
      run={run}
      p={focus}
      ended={ended}
      open={open}
      w={w}
      focusOnMount={fromJob}
      onOpenTask={(task) => onOpen({ kind: "task", task })}
      onTasks={() => onTasksOf(focus.process)}
    />
  ) : null;
  // the phone has no side by side: a chosen process or a job replaces the cards, with a way back
  const master = (list: ReactNode) =>
    !detail || (phone && !job && !picked) ? (
      list
    ) : phone ? (
      <>
        <button type="button" className="sp-link-button sp-logs-back" onClick={onList}>
          <Icon name="chevronLeft" /> All {w.groups}
        </button>
        {detail}
      </>
    ) : (
      <div className="sp-master">
        <div className="sp-master-list">{list}</div>
        {detail}
      </div>
    );
  const pick = { selected: focus?.process, onSelect };
  if (!stages.length) {
    return (
      <FoldSection id="processes" screen="run" icon="list" title={w.Groups} summary={plural(processes.length, w.group, w.groups)} card>
        {note}
        {!run.target && <p className="sp-muted">No stages for this pipeline: {w.groups} as the engine reports them.</p>}
        {run.target && run.target.kind !== "module" && listed.length > 0 && (
          <TargetSteps run={run} steps={listed} outside={outside} ended={ended} open={open} />
        )}
        {master(<ProcessTable processes={listed} ended={ended} open={open} label={w.Groups} w={w} onOpen={onOpen} {...pick} />)}
        {legendBox}
      </FoldSection>
    );
  }
  const loose = processes.filter((p) => !stages.some((s) => s.id === p.stage_id));
  const running = stages.filter((s) => s.state === "running").length;
  return (
    <FoldSection id="stages" screen="run" icon="layers" title="Stages" summary={`${plural(stages.length, "stage", "stages")} · ${running} running`} card>
      {note}
      {master(
      <div className="sp-stage-list">
      <p className="sp-intro">
        {plural(stages.length, "stage", "stages")}, in order, each with its {w.groups} in the order {engine} first reported
        them. Open a stage to see its {w.groups}. A stage declared in <span className="sp-mono">spectio.yml</span> shows
        Declared; a detected one shows Detected and is for display only.{" "}
        <button type="button" className="sp-link-button" onClick={onTasks}>
          All {w.units} <Icon name="arrowRight" />
        </button>
      </p>
      {stages.map((stage) => {
        const all = total(stage.task_counts);
        const done = sum(stage.task_counts, "succeeded", "cached", "stored");
        const mine = processes.filter((p) => p.stage_id === stage.id);
        const word = stageWord(stage, ended);
        return (
          <details key={stage.id} className="sp-stage" open={stage.state === "running" || mine.some((p) => p.process === focus?.process)}>
            <summary>
              <span className="sp-stage-n">{stage.position}</span>
              <span className="sp-stage-name">
                <strong>{stage.name ?? stage.id}</strong>{" "}
                <span className="sp-chip">{stage.source === "declared" ? "Declared" : "Detected"}</span>
                <span className="sp-muted">{plural(mine.length, w.group, w.groups)}</span>
              </span>
              <Word state={word} word={word} />
              <Progress bar done={done} total={all} />
              <span className="sp-chev">
                <Icon name="chevronDown" />
              </span>
            </summary>
            <ProcessTable processes={mine} ended={ended} open={open} label={`${w.Groups} of ${stage.name ?? stage.id}`} w={w} onOpen={onOpen} {...pick} />
          </details>
        );
      })}
      {loose.length > 0 && (
        <details className="sp-stage">
          <summary>
            <span className="sp-stage-name">
              <strong>Not in a stage</strong>
            </span>
            <span className="sp-chev">
              <Icon name="chevronDown" />
            </span>
          </summary>
          <ProcessTable processes={loose} ended={ended} open={open} label={`${w.Groups} not in a stage`} w={w} onOpen={onOpen} {...pick} />
        </details>
      )}
      </div>
      )}
      {legendBox}
    </FoldSection>
  );
}
// What may go into the copied commands: a host name, a tmux session name, a local head's
// `<pid>.<start>`. Anything else shows no commands, and each value is quoted (SEC-P3PARA-01).
const HOST_NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/;
const SESSION_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const LOCAL_HEAD = /^([0-9]{1,10})\.[0-9]{1,20}$/;

/** How to look at the head by hand: ssh and tmux attach with tmux heads (P1 Task 10, the exact
 * session as dev-env §15.3 req. 11 targets it); the process with the local executor, whose head
 * has no terminal (P1 Task 9). */
function HeadByHand({ run, server }: { run: RunDetail; server: ServerVersion | null }) {
  const head = run.head!;
  const local = server?.executor === "local";
  const session = head.session ?? "";
  const pid = LOCAL_HEAD.exec(session)?.[1];
  if (local ? pid === undefined : !HOST_NAME.test(head.node) || !SESSION_NAME.test(session)) return null;
  const commands = local ? `ps -o pid,etime,args --sid ${pid}` : `ssh -- '${head.node}'\ntmux attach -t '=${session}'`;
  return (
    <FoldSection id="attach" screen="run" icon="terminal" title="Open the head by hand" summary={local ? `process ${pid}` : `tmux on ${head.node}`} card>
      <p className="sp-muted">
        {local
          ? `The engine runs as process ${pid}, in its own session on ${head.node}, with no terminal to attach to. To see it and what it started:`
          : `The engine runs in its own tmux session on ${head.node}. Attach to watch it or to act on it; detach with Ctrl-b d and the run goes on.`}
      </p>
      <pre className="sp-code">{commands}</pre>
      <CopyButton text={commands} label="Copy commands" name="Copy the commands to open the head by hand" />
    </FoldSection>
  );
}

/** The last lines of a log, read when the section opens and again on each frame of an active run. */
function LogTail({ id, source, ended, onAll, openerRef }: { id: string; source: LogSource; ended: boolean; onAll: (s: LogSource) => void; openerRef: Ref<HTMLButtonElement> }) {
  const [text, setText] = useState<string | null>(null);
  const [frames, setFrames] = useState(0); // read again on each frame while the run is active (FU-P3-80)
  useFrames(() => setFrames((n) => n + 1), id, !ended);
  useEffect(() => {
    const controller = new AbortController();
    getLog(id, source, controller.signal)
      .then((t) => setText(t.trimEnd().split("\n").slice(-6).join("\n") || (ended ? "Empty." : "Empty so far.")))
      .catch((e: ApiError) => controller.signal.aborted || setText(e.status === 404 ? "Not written yet." : `Could not read it: ${e.message}`));
    return () => controller.abort();
  }, [id, source, ended, frames]);
  const label = LOGS.find((l) => l.source === source)!.label;
  return (
    <>
      {/* a click on the lines opens the full log too, not a text selection; the button below is the keyboard's way (FU-P3-88a) */}
      <pre className="sp-code sp-log-tail sp-nowrap" data-opens tabIndex={0} aria-label={`${label}, last lines`} onClick={() => { if (!window.getSelection()?.toString()) onAll(source); }}>
        {text === null ? "Loading…" : <LogLines text={text} />}
      </pre>
      <button ref={openerRef} type="button" className="sp-link-button" onClick={() => onAll(source)}>
        Open the full {label.toLowerCase()} <Icon name="arrowRight" />
      </button>
    </>
  );
}

function ParamsList({ params }: { params: RunDetail["params"] }) {
  const entries = Object.entries(params);
  if (!entries.length) return <p className="sp-muted">No parameters were set at launch.</p>;
  return (
    <dl className="sp-params">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt className="sp-mono">{key}</dt>
          <dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The Summary's aside (LiteRunDetail, LiteRunFailed; UX-PAR-23): the parts the 0.0.1 API serves.
 * Results and reports come with P1 Task 31. */
function SummaryAside({ run, server, onLogs, logOpener, resultsTab }: { run: RunDetail; server: ServerVersion | null; onLogs: (s: LogSource) => void; logOpener: Ref<HTMLButtonElement>; resultsTab: boolean }) {
  const head = run.head;
  const errs = run.state === "failed" && run.head_logs.includes("head-err"); // FU-P3-124
  const params = Object.keys(run.params).length;
  return (
    <aside className="sp-aside" aria-label="About this run">
      {head?.alive && head.session && run.origin !== "cli-observed" && <HeadByHand run={run} server={server} />}
      <FoldSection
        id={errs ? "head-err" : "engine-log"}
        screen="run"
        icon="file"
        title={errs ? "Head errors · last lines" : "Engine log · last lines"}
        card
      >
        <LogTail id={run.id} source={errs ? "head-err" : "engine"} ended={isTerminal(run.state)} onAll={onLogs} openerRef={logOpener} />
      </FoldSection>
      {head && !head.alive && run.origin !== "cli-observed" && (
        <FoldSection
          id="head-ended"
          screen="run"
          icon="power"
          title="The head has ended"
          summary={head.exit_code != null ? `exit ${head.exit_code}` : undefined}
          defaultOpen={false}
          card
        >
          <p className="sp-muted">
            The engine's head on {head.node} has ended
            {head.exit_code != null ? ` with exit code ${head.exit_code}` : ""}. Its output and errors stay in Logs.
          </p>
        </FoldSection>
      )}
      {run.origin !== "cli-observed" && !resultsTab && <ResultsSection run={run} />}
      {/* folded at every visit: the one-line summary says how many were set, the fold shows them */}
      <FoldSection id="params" icon="sliders" title="Parameters" summary={`${params} set at launch`} defaultOpen={false} card>
        <ParamsList params={run.params} />
      </FoldSection>
    </aside>
  );
}

/** The Tasks tab's state filters, as on LiteRunTasks; Retried waits for a retry filter on /tasks. */
const TASK_FILTERS: { label: string; states: string[] | null; icon: IconName; tone: string }[] = [
  { label: "All", states: null, icon: "list", tone: "queued" },
  { label: "Running", states: ["running"], icon: "play", tone: "running" },
  { label: "Queued", states: ["submitted"], icon: "clock", tone: "queued" },
  { label: "Pending", states: ["pending"], icon: "pause", tone: "queued" },
  { label: "Succeeded", states: ["succeeded"], icon: "check", tone: "succeeded" },
  { label: "Failed", states: ["failed"], icon: "cross", tone: "failed" },
];

const EFF_SOURCE = "From sacct when the job has ended; before that from the engine's trace or benchmark";

/** A job's efficiency on the phone: "CPU eff. 34 % · Mem eff. 3 %, low"; while it runs, when it
 * will be measured. */
function efficiencyLine(t: Task): string | null {
  const e = t.efficiency;
  if (!e) return null;
  if (e.state === "running") return "Measured when the job ends";
  if (e.cpu === null && e.mem === null) return null;
  const flag = (r: number | null, memory: boolean) => (isLow(r) ? ", low" : memory && isNear(r) ? ", near limit" : "");
  return `CPU eff. ${percent(e.cpu)}${flag(e.cpu, false)} · Mem eff. ${percent(e.mem)}${flag(e.mem, true)}`;
}

/** The Tasks tab's two views (ui-spec §4.4 note 2026-11-07): the list, and By process (By rule), as
 * an icon pill tab bar (Run C). */
function ViewTabs({ view, setView, w }: { view: "list" | "process"; setView: (v: "list" | "process") => void; w: Words }) {
  return (
    <PillTabs
      id="view"
      label={`${w.Units} view`}
      value={view}
      onChange={setView}
      tabs={[
        { key: "list", label: `${w.Unit} list`, icon: "list" },
        { key: "process", label: `By ${w.group}`, icon: "process" },
      ]}
    />
  );
}

/** A task's process (rule) and, on a second dimmed line, its tag (wildcards) as the button that opens
 * its detail; the label names the row, whole (#385). */
function OpenTask({ task, w, onOpen }: { task: Task; w: Words; onOpen: (d: Detail) => void }) {
  return (
    <NameTip label={taskLabel(task)}>
      <button type="button" className="sp-link-button sp-open sp-open-task" aria-label={`Open ${w.unit} ${taskLabel(task)}`} onClick={() => onOpen({ kind: "task", task })}>
        <TaskName task={task} />
      </button>
    </NameTip>
  );
}

/** The row's Files button: the task's detail, which shows its files; the name names the row
 * (ui-spec §4.4 note 2026-10-28, Job files). */
function FilesButton({ task, onOpen, wide = false }: { task: Task; onOpen: (d: Detail) => void; wide?: boolean }) {
  const attempt = task.attempt_n === null ? "" : `, attempt ${task.attempt_n}`;
  return (
    <Button
      variant="default"
      size={wide ? "md" : "xs"}
      fullWidth={wide}
      className={wide ? "sp-files-button" : "sp-files-icon"}
      leftSection={<Icon name="file" size="button" />}
      aria-label={`Files of ${taskLabel(task)}${attempt}`}
      onClick={() => onOpen({ kind: "task", task })}
    >
      {wide ? "Files" : <span className="sp-sr">Files</span>}
    </Button>
  );
}

function TasksPanel({
  run,
  processes,
  filter,
  setFilter,
  process,
  setProcess,
  onOpen,
}: {
  run: RunDetail;
  processes: Process[];
  filter: number;
  setFilter: (i: number) => void;
  process: string;
  setProcess: (process: string) => void;
  onOpen: (d: Detail) => void;
}) {
  const id = run.id;
  const w = words(run.workflow.engine);
  const phone = usePhone();
  const effSource = useId();
  const [view, setView] = useState<"list" | "process">("list");
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<string | null>(null);
  const states = TASK_FILTERS[filter].states?.join(",") ?? "";
  const loads = useRef(0); // only the latest response is shown

  const load = useCallback(
    (merge: boolean) => {
      const mine = ++loads.current;
      listTasks(id, { state: states, process, limit: 50 })
        .then((page) => {
          if (mine !== loads.current) return;
          setShown((s) => (merge ? refresh(s, page) : { rows: page.items ?? [], next: page.next ?? null }));
          setError(null);
        })
        .catch((e: Error) => mine === loads.current && setError(e.message));
    },
    [id, states, process],
  );
  useEffect(() => {
    setShown(null);
    load(false);
  }, [load]);
  const active = !isTerminal(run.state);
  useFrames(() => load(true), id, active);

  const more = () => {
    const mine = loads.current;
    listTasks(id, { state: states, process, limit: 50, cursor: shown?.next })
      .then((page) => {
        if (mine !== loads.current) return;
        setShown((s) => ({ rows: [...(s?.rows ?? []), ...(page.items ?? [])], next: page.next ?? null }));
      })
      .catch((e: Error) => setError(e.message));
  };

  const counts = process ? (processes.find((p) => p.process === process)?.counts ?? {}) : run.task_counts;
  const count = (states: string[] | null) => (states ? sum(counts, ...states) : total(counts));
  const tasks = shown?.rows ?? null;
  const identity = identityColumns(tasks ?? [], w);
  // one toolbar for both views (ui-spec §12.6), the view tabs first so they keep focus on a switch
  const toolbar = (
    <Toolbar
      label={`${w.Units} tools`}
      filters={
        <>
          {view === "list" && (
            <>
              <div className="sp-segments sp-pilltabs" role="group" aria-label={`Show ${w.units}`}>
                {TASK_FILTERS.map((f, i) => (
                  <button key={f.label} type="button" data-tone={f.tone} aria-pressed={filter === i} onClick={() => setFilter(i)}>
                    <Icon name={f.icon} />
                    {f.label}
                    <span className="sp-count">{count(f.states)}</span>
                  </button>
                ))}
              </div>
              <Select
                size="sm"
                className="sp-task-group"
                aria-label={w.Group}
                allowDeselect={false}
                value={process}
                onChange={(value) => setProcess(value ?? "")}
                data={[
                  { value: "", label: `All ${w.groups} (${processes.length})` },
                  ...processes.map((p) => ({ value: p.process, label: `${lastSegment(p.process)} (${total(p.counts)})` })),
                  ...(process && !processes.some((p) => p.process === process) ? [{ value: process, label: lastSegment(process) }] : []),
                ]}
              />
            </>
          )}
        </>
      }
      caption={
        view === "list" && (
          <>
            In the order {engineName(run.workflow.engine)} first reported them
            {active && <LiveStatus />}
          </>
        )
      }
    />
  );
  // the board puts the view switcher in the panel header, at the right
  const head = (
    <header className="sp-panel-head">
      <span className="sp-panel-title">
        <IconChip icon="list" size="sm" section="runs" />
        <h3>{w.Units}</h3>
      </span>
      <ViewTabs view={view} setView={setView} w={w} />
    </header>
  );
  if (view === "process") {
    return (
      <section className="sp-runs" aria-label={w.Units}>
        {head}
        {toolbar}
        <div role="tabpanel" id="view-panel-list" aria-labelledby="view-list" hidden />
        <div role="tabpanel" id="view-panel-process" aria-labelledby="view-process">
          <ByProcess
            processes={processes}
            w={w}
            onShow={(name) => {
              setView("list");
              setProcess(name);
            }}
          />
        </div>
      </section>
    );
  }
  return (
    <section className="sp-runs" aria-label={w.Units}>
      {head}
      {toolbar}
      <div role="tabpanel" id="view-panel-process" aria-labelledby="view-process" hidden />
      <div role="tabpanel" id="view-panel-list" aria-labelledby="view-list" className="sp-runs">
        {error && <p role="alert">The {w.units} could not be read: {error}</p>}
        {tasks === null && !error && <p className="sp-muted">Loading the {w.units}…</p>}
        {tasks?.length === 0 && <p className="sp-empty">No {w.unit} matches these filters.</p>}
        {!!tasks?.length && phone && (
          <ul className="sp-cards-list" aria-label={w.Units}>
            {tasks.map((t) => (
              <li key={t.id} className="sp-row-card sp-task" data-rail="" data-tone={tone(t.state)}>
                <span className="sp-row-card-top">
                  <OpenTask task={t} w={w} onOpen={onOpen} />
                  <Word state={t.state} word={taskWord(t.state)} />
                </span>
                <span className="sp-muted">
                  {t.attempt_n !== null && `attempt ${t.attempt_n} · `}
                  {resourcesLine(t.resources)}
                </span>
                {efficiencyLine(t) && <span className="sp-muted">{efficiencyLine(t)}</span>}
                <FilesButton task={t} onOpen={onOpen} wide />
              </li>
            ))}
          </ul>
        )}
        {!!tasks?.length && !phone && (
          <div className="sp-table-wrap">
            <table className="sp-table" data-density="compact" aria-label={w.Units}>
              <thead>
                <tr>
                  <IdentityHeads columns={identity} showProcess={!process} w={w} />
                  <th scope="col">State</th>
                  <th scope="col" className="sp-num">Attempt</th>
                  <th scope="col" className="sp-num">Duration</th>
                  <th scope="col" className="sp-num" data-narrow="">CPUs asked</th>
                  <th scope="col" className="sp-num" data-narrow="">CPU %</th>
                  <th scope="col" className="sp-num">Memory asked</th>
                  <th scope="col" className="sp-num">Peak memory</th>
                  <th scope="col" className="sp-num">Time limit</th>
                  <th scope="col" className="sp-num sp-nowrap-cell" aria-describedby={effSource}>
                    CPU eff.
                  </th>
                  <th scope="col" className="sp-num sp-nowrap-cell" aria-describedby={effSource}>
                    Mem eff.
                  </th>
                  <th scope="col">
                    <span className="sp-sr">Files</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((t) => {
                  const r = t.resources;
                  const near = nearLimit(r);
                  return (
                    <tr key={t.id}>
                      <IdentityCells task={t} columns={identity} showProcess={!process} w={w} tone={tone(t.state)} onOpen={(task) => onOpen({ kind: "task", task })} />
                      <td>
                        <Word state={t.state} word={taskWord(t.state)} />
                      </td>
                      <td className="sp-num">{t.attempt_n ?? "—"}</td>
                      <td className="sp-num sp-nowrap-cell">
                        {formatDuration(r.realtime_s)}
                        <NearLimit on={near.time} />
                      </td>
                      <td className="sp-num" data-narrow="">{r.cpus ?? "—"}</td>
                      <td className="sp-num" data-narrow="">{r.cpu_percent === null ? "—" : `${Math.round(r.cpu_percent)} %`}</td>
                      <td className="sp-num sp-nowrap-cell">{bytes(r.memory_bytes)}</td>
                      <td className="sp-num sp-nowrap-cell">
                        {bytes(r.peak_rss_bytes)}
                        <NearLimit on={near.memory} />
                      </td>
                      <td className="sp-num sp-nowrap-cell">{formatDuration(r.time_s)}</td>
                      <td className="sp-num sp-nowrap-cell">
                        {percent(t.efficiency?.cpu)}
                        <Low on={isLow(t.efficiency?.cpu)} />
                      </td>
                      <td className="sp-num sp-nowrap-cell">
                        {percent(t.efficiency?.mem)}
                        <Low on={isLow(t.efficiency?.mem)} />
                        <NearLimit on={isNear(t.efficiency?.mem)} />
                      </td>
                      <td>
                        <FilesButton task={t} onOpen={onOpen} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!!tasks?.length && !phone && (
          <p className="sp-muted">
            CPU eff. and Mem eff.: <span id={effSource}>{EFF_SOURCE}</span>. "low": under 25 %.
          </p>
        )}
        {!!tasks?.length && (
          <p className="sp-foot-line">
            {tasks.length} of {plural(count(TASK_FILTERS[filter].states), w.unit, w.units)}
          </p>
        )}
        {shown?.next && (
          <div>
            <Button variant="default" onClick={more}>
              Load more {w.units}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

const DESCRIPTIONS: Record<LogSource, (engine: string) => string> = {
  "head-out": () => "The engine's standard output in its head",
  "head-err": () => "The head's standard error",
  engine: (engine) => `${engine}'s log of this run`,
};

/** The log's file on the server, as the runner writes it under the run's launch directory
 * (api/logs.py): known for a driven run only. Snakemake's engine log is the newest *.log of a
 * directory, whose name the API does not serve. */
function logFile(run: RunDetail, server: ServerVersion | null, source: LogSource): { path: string; note?: string } | null {
  const directory = runDirectory(run, server);
  if (!directory) return null;
  const launch = `${directory}/launch`;
  if (source === "head-out") return { path: `${launch}/.spectio/head.out` };
  if (source === "head-err") return { path: `${launch}/.spectio/head.err` };
  if (run.workflow.engine === "nextflow") return { path: `${launch}/.nextflow.log` };
  if (run.workflow.engine === "snakemake") return { path: `${launch}/.snakemake/log/`, note: "the newest .log there" };
  return null;
}

function LogsPanel({
  run,
  server,
  source: asked,
  setSource,
  onTasks,
  onBack,
}: {
  run: RunDetail;
  server: ServerVersion | null;
  source: LogSource;
  setSource: (s: LogSource) => void;
  onTasks: () => void;
  /** Back to Summary, when the Summary's last lines opened Logs (FU-P3-88a) */
  onBack?: () => void;
}) {
  const sources = logsOf(run);
  const source = sources.some((l) => l.source === asked) ? asked : "engine";
  const [text, setText] = useState<string | null>(null);
  // a read that did not give the text: "missing" (404, not written yet) or the error's message
  const [failure, setFailure] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [said, copy] = useCopyStatus();
  const w = words(run.workflow.engine);
  useEffect(() => {
    const controller = new AbortController();
    setText(null);
    setFailure(null);
    getLog(run.id, source, controller.signal)
      .then(setText)
      .catch((e: ApiError) => controller.signal.aborted || setFailure(e.status === 404 ? "missing" : e.message));
    return () => controller.abort();
  }, [run.id, source, reloads]);
  const reload = () => setReloads((n) => n + 1);
  const label = LOGS.find((l) => l.source === source)!.label;
  const file = logFile(run, server, source);
  const download = () => {
    const url = URL.createObjectURL(new Blob([text ?? ""], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${runName(run)}-${source}.log`;
    // Attached, and revoked after the click: Firefox and some Safari versions drop the download otherwise.
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  return (
    <section className="sp-runs sp-logs" aria-label="Logs">
      {onBack && (
        <button type="button" className="sp-link-button sp-logs-back" onClick={onBack}>
          <Icon name="chevronLeft" /> Back to Summary
        </button>
      )}
      {file && (
        <div className="sp-log-file">
          <span id="log-file-label" className="sp-muted">
            File
          </span>
          <code aria-labelledby="log-file-label">{file.path}</code>
          {file.note && <span className="sp-muted">{file.note}</span>}
          <CopyButton text={file.path} label="Copy" name={`Copy the ${label.toLowerCase()} path`} />
        </div>
      )}
      <LogViewer
        text={text}
        label={label}
        filters={<SegmentedControl size="sm" aria-label="Log" value={source} onChange={(value) => setSource(value as LogSource)} data={sources.map((l) => ({ value: l.source, label: l.label }))} />}
        actions={
          <>
            <ToolButton label="Reload" icon="reload" onClick={reload} />
            <ToolButton label={`Copy the ${label.toLowerCase()}`} icon="copy" disabled={text === null} onClick={() => copy({ label, what: `the ${label.toLowerCase()}`, text: text ?? "" })} />
            <ToolButton label="Download last 64 KiB" icon="download" disabled={text === null} onClick={download} />
            <ToolButton label="Open raw (opens in a new tab)" icon="externalLink" href={logUrl(run.id, source)} />
          </>
        }
        placeholder={
          failure === "missing" ? (
            <EmptyState icon="file">This log is not written yet.</EmptyState>
          ) : failure ? (
            <ErrorPanel onRetry={reload}>
              The {label.toLowerCase()} could not be read: {failure}
            </ErrorPanel>
          ) : undefined
        }
      />
      <p className="sp-muted sp-log-caption">{DESCRIPTIONS[source](engineName(run.workflow.engine))} · last 64 KiB · loaded when you open it <span role="status">{said}</span>
      </p>
      <p className="sp-log-note">
        <Icon name="file" />
        <span>
          {run.workflow.engine === "snakemake"
            ? "Each job's own log, as its rule declares it, is not in these logs:"
            : "Each task's own files (.command.log, .command.err, .command.sh …) stay in its work directory, not in these logs:"}{" "}
          <button type="button" className="sp-link-button" onClick={onTasks}>
            open a {w.unit} in {w.Units} <Icon name="arrowRight" />
          </button>
        </span>
      </p>
    </section>
  );
}

/** One parameter of the Parameters tab: its dotted key, its value, and whether the launch changed it
 * from the pipeline's default. */
interface ParamRow {
  key: string;
  value: unknown;
  changed: boolean;
}
interface ParamGroup {
  title: string;
  icon: IconName;
  rows: ParamRow[];
}

const valueAt = (params: Record<string, unknown>, path: string[]): unknown =>
  path.reduce<unknown>((at, part) => (at !== null && typeof at === "object" && !Array.isArray(at) && Object.hasOwn(at, part) ? (at as Record<string, unknown>)[part] : undefined), params);
const valueText = (value: unknown): string => (value === undefined ? "not set" : typeof value === "string" ? value : JSON.stringify(value));

/** The run's parameters in the schema's groups (Launch's sections): in each, the values the launch
 * set that differ from the effective default, then the defaults. A value no field of the schema
 * holds goes to "Other parameters"; without a schema, one group of every value set at launch. */
export function paramGroups(params: RunDetail["params"], sections: Section[], defaults?: Inspected["defaults"]): ParamGroup[] {
  const all = Object.entries(params).map(([key, value]) => ({ key, value, changed: true }));
  if (!sections.length) return all.length ? [{ title: "Parameters", icon: "sliders", rows: all }] : [];
  const held = new Set(sections.flatMap((s) => s.fields.map((f) => f.path[0])));
  const groups: ParamGroup[] = sections.map((section) => ({
    title: section.title,
    icon: groupIcon(section.icon),
    rows: section.fields.map((field) => {
      const value = valueAt(params, field.path);
      const fallback = effectiveDefault(field, defaults)?.value;
      const changed = value !== undefined && JSON.stringify(value) !== JSON.stringify(fallback);
      return { key: field.key, value: changed ? value : value ?? fallback, changed };
    }),
  }));
  const other = all.filter((row) => !held.has(row.key));
  if (other.length) groups.push({ title: "Other parameters", icon: "sliders", rows: other });
  return groups;
}

/** Label/value rows: the key and the value in mono, a long value wrapped. */
function ParamRows({ rows, quiet = false }: { rows: ParamRow[]; quiet?: boolean }) {
  return (
    <dl className="sp-param-rows" data-quiet={quiet || undefined}>
      {rows.map((row) => (
        <div key={row.key}>
          <dt className="sp-mono">{row.key}</dt>
          <dd className="sp-mono">{valueText(row.value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One group: its changed values, then its defaults behind "N defaults" (open while filtering). */
function ParamGroupCard({ group, filtering }: { group: ParamGroup; filtering: boolean }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const changed = group.rows.filter((r) => r.changed);
  const defaults = group.rows.filter((r) => !r.changed);
  const shown = open || filtering;
  return (
    <section className="sp-param-group" aria-labelledby={`${id}-title`}>
      <header className="sp-param-group-head">
        <IconChip icon={group.icon} size="sm" section="runs" />
        <h4 id={`${id}-title`}>{group.title}</h4>
        <span className="sp-muted">
          {changed.length} changed{defaults.length ? ` · ${plural(defaults.length, "default", "defaults")}` : ""}
        </span>
      </header>
      {changed.length > 0 ? <ParamRows rows={changed} /> : <p className="sp-muted">Nothing changed: every value is the pipeline's default.</p>}
      {defaults.length > 0 && (
        <>
          <div id={`${id}-defaults`} hidden={!shown}>
            {shown && <ParamRows rows={defaults} quiet />}
          </div>
          {!filtering && (
            <button type="button" className="sp-param-more" aria-expanded={shown} aria-controls={`${id}-defaults`} aria-label={`${plural(defaults.length, "default", "defaults")} of ${group.title}`} onClick={() => setOpen(!open)}>
              {plural(defaults.length, "default", "defaults")} <Icon name="chevronDown" />
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** The Parameters tab (ui-spec §12.6, §12.7; UI-10; board Proposal-Run-G): a filter in the
 * toolbar, then the parameters in a card, grouped as the pipeline's schema groups them (read with
 * `workflows:inspect` when the tab opens), changed values first, the defaults folded. */
function ParamsPanel({ run }: { run: RunDetail }) {
  const [query, setQuery] = useState("");
  const [schema, setSchema] = useState<{ sections: Section[]; defaults?: Inspected["defaults"] } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    // the schema of the revision the run launched, not the pipeline's current one
    inspect(run.workflow.location, run.workflow.revision ?? null, controller.signal, null, undefined, run.profiles.join(",") || null)
      .then((found) => setSchema({ sections: schemaFields(found.schema, [], run.workflow.engine === "snakemake"), defaults: found.defaults }))
      .catch(() => controller.signal.aborted || setSchema(null)); // no schema: one group of what was set
    return () => controller.abort();
  }, [run.workflow.location, run.workflow.revision, run.workflow.engine, run.profiles.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = paramGroups(run.params, schema?.sections ?? [], schema?.defaults);
  if (groups.length === 0) return <EmptyState icon="sliders">No parameters were set at launch.</EmptyState>;
  const needle = query.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => !needle || `${r.key} ${valueText(r.value)}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.rows.length > 0);
  const rows = groups.flatMap((g) => g.rows);
  const changed = rows.filter((r) => r.changed).length;
  const meta = needle
    ? `${shown.reduce((n, g) => n + g.rows.length, 0)} of ${rows.length}`
    : schema?.sections.length
      ? `${changed} changed · ${plural(rows.length - changed, "default", "defaults")}`
      : `${rows.length} set at launch`;
  return (
    <section className="sp-runs" aria-label="Parameters">
      <Toolbar label="Parameters tools" search={<ToolbarSearch label="Filter the parameters" value={query} onChange={setQuery} />} />
      <div className="sp-card sp-params-card">
        <header className="sp-panel-head">
          <span className="sp-panel-title">
            <IconChip icon="sliders" size="sm" section="runs" />
            <h3>Parameters</h3>
          </span>
          <span className="sp-muted">{meta}</span>
        </header>
        {shown.length === 0 ? (
          <EmptyState icon="search">No parameter matches this filter.</EmptyState>
        ) : schema?.sections.length ? (
          shown.map((g) => <ParamGroupCard key={g.title} group={g} filtering={!!needle} />)
        ) : (
          <ParamRows rows={shown[0].rows} />
        )}
      </div>
    </section>
  );
}

/** The not-found state inside the shell: for a run, and for any path the router does not know
 * (such as a malformed run id, /runs/%E0, which matches no route). */
export function NotFound({ run = true }: { run?: boolean }) {
  const title = run ? "No such run" : "Page not found";
  useEffect(() => {
    document.title = `${title} · Spectio`;
  }, [title]);
  return (
    <div className="sp-runs">
      <h1 className="sp-page-title">{title}</h1>
      <p>Spectio has no {run ? "run" : "page"} at this address.</p>
      <div>
        <Button component={Link} to={run ? "/runs" : "/"}>
          {run ? "All runs" : "Home"}
        </Button>
      </div>
    </div>
  );
}

/** Cancel's confirm (LiteCancelDialog; UX-PAR-29): what stops, and how, for this server's executor. */
function CancelDialog({ run, server, opened, onClose, onConfirm }: { run: RunDetail; server: ServerVersion | null; opened: boolean; onClose: () => void; onConfirm: () => void }) {
  const local = server?.executor === "local";
  const w = words(run.workflow.engine);
  const running = sum(run.task_counts, "running");
  const pending = sum(run.task_counts, "pending", "submitted");
  return (
    <Modal opened={opened} onClose={onClose} title="Cancel this run?" returnFocus centered classNames={{ title: "sp-sheet-title" }}>
      <p>
        {local
          ? "Spectio stops its head with signals, and the engine stops its tasks."
          : "Spectio interrupts its head in the tmux session, and the engine stops its tasks."}
      </p>
      <p>
        {runName(run)} has {running} running and {pending} pending {w.units}; they will not finish. Results already
        written stay in the output directory.
      </p>
      <p className="sp-note">
        {local
          ? "SIGTERM to the head's process group, then SIGKILL after 60 s if it still runs."
          : "Ctrl-C to the engine in its tmux session, then SIGTERM and SIGKILL after 60 s each."}{" "}
        The run shows Cancelling, then Cancelled.
      </p>
      <div className="sp-dialog-foot">
        <Button variant="default" data-autofocus onClick={onClose}>
          Keep running
        </Button>
        <Button color="failed" onClick={onConfirm}>
          Cancel the run
        </Button>
      </div>
    </Modal>
  );
}

const FIND_PAGES = 10; // of 200 tasks: the first 2,000 tasks of a run, in ID order

/** One task of the run by its ID, from the run's task listing (no route reads one task alone yet:
 * `GET /tasks/{id}` is FU-P3-96), so a task past the first 2,000 is not found. */
export async function findTask(runId: string, taskId: string, signal: AbortSignal): Promise<Task | null> {
  let cursor: string | null = null;
  for (let n = 0; n < FIND_PAGES; n += 1) {
    const page: Page<Task> = await listTasks(runId, { limit: 200, cursor }, signal);
    const found = page.items.find((t) => t.id === taskId);
    if (found) return found;
    cursor = page.next;
    if (!cursor) return null;
  }
  return null;
}

/** A run tab as depictio's project tabs draw it: the section's icon in a chip, the name, and under it
 * a line of what the tab holds. The line is the tab's description, not part of its name. */
function RunTab({ value, icon, label, meta }: { value: Tab; icon: IconName; label: string; meta: string }) {
  const described = useId();
  return (
    <Tabs.Tab
      value={value}
      className="sp-run-tab"
      leftSection={
        <span className="sp-run-tab-icon">
          <Icon name={icon} />
        </span>
      }
      aria-describedby={described}
    >
      <span className="sp-run-tab-label">{label}</span>
      <span id={described} className="sp-run-tab-meta" aria-hidden="true">
        {meta}
      </span>
    </Tabs.Tab>
  );
}

/** The run detail (ui-spec §4.4, 0.0.1): the shared header with Cancel, the facts and counts, then
 * Summary (why it failed, stages or processes, and the aside), Tasks, Parameters and Logs;
 * refetched on each stream frame for the run until it ends. */
export function RunDetailPage({ id }: { id: string }) {
  const valid = RUN_ID.test(id);
  const server = useServer();
  const [run, setRun] = useState<RunDetail | null>(null);
  const [processes, setProcesses] = useState<Process[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [missing, setMissing] = useState(!valid);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  // the root route passes unknown keys through, so the page reads the search through runSearch too
  const search = runSearch(useSearch({ from: "/runs/$id" }));
  const navigate = useNavigate({ from: "/runs/$id" });
  const graphOn = useFeatures().includes(GRAPH_VIEW);
  // a finished run has a Results tab, first, and opens on it unless the URL names a tab or a job
  const resultsTab = run?.state === "succeeded" && run.origin !== "cli-observed";
  const { central } = useWho();
  // a job in the URL (?t=, or &task=&attempt= from a Preview) is open in the Summary's right panel
  const { task: legacyTask, attempt: openAttempt } = search;
  const jobId = search.t ?? legacyTask;
  const hidden = (search.tab === "graph" && !graphOn) || (search.tab === "history" && !central) || (search.tab === "results" && !resultsTab);
  const tab: Tab = hidden ? "summary" : search.tab ?? (resultsTab && !jobId ? "results" : "summary");
  const logSource = search.source ?? "engine";
  // the last log source shown, so Logs reopens on it after another tab (also after Back or Forward)
  const lastSource = useRef(logSource);
  if (tab === "logs") lastSource.current = logSource;
  // each view is a history entry: Back and Forward step through them (FU-P3-109)
  const go = useCallback(
    (to: Tab, opts: { source?: LogSource; process?: string; from?: "summary" } = {}) => {
      if (to === "logs") lastSource.current = opts.source ?? lastSource.current;
      return navigate({ search: runSearch({ tab: to, source: lastSource.current, process: opts.process, from: opts.from }) });
    },
    [navigate],
  );
  const [taskFilter, setTaskFilter] = useState<number | null>(null);
  // the job open in the Summary's right panel: set when one is pressed, else read from the URL's id
  const [job, setJob] = useState<{ task: Task; attempt?: number } | null>(null);
  const [jobLost, setJobLost] = useState(false);
  useEffect(() => {
    setJobLost(false);
    if (!valid || !jobId || job?.task.id === jobId) return;
    const controller = new AbortController();
    // not found or not read: the page shows the process, and says so
    findTask(id, jobId, controller.signal)
      .then((task) => (task ? setJob({ task, attempt: search.t ? undefined : openAttempt }) : setJobLost(true)))
      .catch(() => controller.signal.aborted || setJobLost(true));
    return () => controller.abort();
  }, [id, valid, jobId, openAttempt]);
  const openJob = job && jobId === job.task.id ? job : null;
  const title = useRef<HTMLHeadingElement>(null);
  const panels = { tasks: useRef<HTMLDivElement>(null), logs: useRef<HTMLDivElement>(null) };
  const focusPanel = useRef(false);
  // Back to Summary from Logs: focus returns to the last lines' button that opened it (FU-P3-88a)
  const logOpener = useRef<HTMLButtonElement>(null);
  const focusOpener = useRef(false);
  useEffect(() => {
    if (focusPanel.current && (tab === "tasks" || tab === "logs")) panels[tab].current?.focus();
    if (focusOpener.current && tab === "summary") logOpener.current?.focus();
    focusPanel.current = false;
    focusOpener.current = false;
  }, [tab, logSource, search.process]);

  const load = useCallback(() => {
    if (!valid) return;
    Promise.all([getRun(id), listProcesses(id), listStages(id)])
      .then(([r, p, s]) => {
        setRun(r);
        setProcesses(p.items ?? []);
        setStages(s.items ?? []);
        setError(null);
      })
      .catch((e: ApiError) => (e.status === 404 ? setMissing(true) : setError(e.message)));
  }, [id, valid]);
  useEffect(load, [load]);
  useFrames(load, id, valid && !(run && isTerminal(run.state)));
  useAccountingReads(load, id, !!run && isTerminal(run.state), processes); // sacct lands after the end (FU-P3-119)

  const name = run ? runName(run) : null;
  usePageCrumb(name);
  useEffect(() => {
    if (name) document.title = `${name} · Spectio`;
  }, [name]);

  if (missing) return <NotFound />;
  if (!run) {
    return (
      <div className="sp-runs">
        {error ? <p role="alert">The run could not be read: {error}</p> : <p className="sp-muted">Loading the run…</p>}
      </div>
    );
  }

  const canCancel = CANCELLABLE.has(run.state) && run.origin !== "cli-observed";
  const confirm = () => {
    setAsking(false);
    cancelRun(id)
      .then((r) => {
        setRun(r);
        setCancelError(null);
        title.current?.focus(); // the Cancel button is gone once the run is cancelling
      })
      .catch((e: Error) => setCancelError(e.message));
  };
  // A failed run's Tasks tab starts at Failed.
  const filter = taskFilter ?? (run.state === "failed" ? TASK_FILTERS.findIndex((f) => f.label === "Failed") : 0);
  // A count chip or Why it failed opens Tasks on that state, with focus on its panel.
  // Already on that view, the URL does not change and the effect does not run: focus it here.
  const focusTasks = (process?: string) => {
    if (tab === "tasks" && search.process === process) panels.tasks.current?.focus();
    else focusPanel.current = true;
  };
  const showTasks = (label: string) => {
    setTaskFilter(Math.max(0, TASK_FILTERS.findIndex((f) => f.label === label)));
    focusTasks();
    go("tasks");
  };
  // The Summary's last lines open Logs on the same source, with focus on its panel and a way back.
  const showLogs = (source: LogSource) => {
    focusPanel.current = true;
    go("logs", { source, from: "summary" });
  };
  const backToSummary = () => {
    focusOpener.current = true;
    go("summary");
  };
  // Open in Tasks: the Tasks tab on that process, every state.
  const showProcess = (process: string) => {
    setTaskFilter(0);
    focusTasks(process);
    go("tasks", { process });
  };
  // A process or a job opens where it was pressed when that tab can show it: on Tasks a process
  // filters the list and a job opens in the tab (?tab=tasks&t=). Elsewhere (the Summary, the
  // Graph, the failure banner) it opens in the Summary's master-detail (?p=, &t=).
  const openDetail = (view: Detail) => {
    if (view.kind === "process") return tab === "tasks" ? showProcess(view.name) : navigate({ search: runSearch({ tab: "summary", p: view.name }) });
    setJob({ task: view.task, attempt: view.attempt });
    const where = tab === "tasks" ? { tab: "tasks", process: search.process } : { tab: "summary", p: view.task.process };
    return navigate({ search: runSearch({ ...where, t: view.task.id }) });
  };
  const w = words(run.workflow.engine);

  return (
    <div className="sp-runs sp-run-c">
      <RunHeader
        run={run}
        stages={stages}
        processes={processes}
        server={server}
        titleRef={title}
        canCancel={canCancel}
        onCancel={() => setAsking(true)}
        cancelError={cancelError}
        onChip={showTasks}
        onRun={setRun}
        summaryTab={tab === "summary"}
      />
      {jobLost && <p role="status">This {w.unit} could not be reopened.</p>}
      <CancelDialog run={run} server={server} opened={asking} onClose={() => setAsking(false)} onConfirm={confirm} />

      <Tabs className="sp-run-tabs" value={tab} onChange={(t) => go(TABS.find((x) => x === t) ?? "summary")} keepMounted={false}>
        {/* the tabs' own strip, apart from the header: it sticks under the top bar (run-c.css) */}
        <div className="sp-run-tabs-bar">
          <Tabs.List>
            {resultsTab && <RunTab value="results" icon="folder" label="Results" meta="Files and reports" />}
            <RunTab value="summary" icon="pulse" label="Summary" meta={plural(processes.length, w.group, w.groups)} />
            <RunTab
              value="tasks"
              icon="list"
              label={w.Units}
              meta={`${run.summary.tasks.total} ${w.units}${run.summary.tasks.failed > 0 ? ` · ${run.summary.tasks.failed} failed` : ""}`}
            />
            <RunTab value="parameters" icon="sliders" label="Parameters" meta={`${Object.keys(run.params).length} set`} />
            <RunTab value="logs" icon="terminal" label="Logs" meta={plural(logsOf(run).length, "source", "sources")} />
            {graphOn && <RunTab value="graph" icon="route" label="Graph" meta={`${w.Groups} and their links`} />}
            {central && <RunTab value="history" icon="history" label="History" meta="Who changed what" />}
          </Tabs.List>
        </div>
        {resultsTab && (
          <Tabs.Panel value="results" pt="md">
            <ResultsSection run={run} explorer />
          </Tabs.Panel>
        )}
        <Tabs.Panel value="summary" pt="md">
          <div className="sp-detail-grid">
            <div className="sp-runs">
              {run.state === "failed" && (
                <FailureBanner
                  run={run}
                  processes={processes}
                  server={server}
                  resume={run.origin !== "cli-observed" ? <ResumeAction run={run} server={server} /> : null}
                  onTasks={() => showTasks("Failed")}
                  onLogs={() => showLogs("engine")}
                  onOpen={openDetail}
                />
              )}
              <StagesOrProcesses
                run={run}
                stages={stages}
                processes={processes}
                selected={search.p ?? openJob?.task.process ?? (run.state === "failed" ? failureCulprit(run)?.process : undefined)}
                onSelect={(p) => navigate({ search: (prev) => runSearch({ ...prev, p, t: undefined, task: undefined, attempt: undefined }), replace: true, resetScroll: false })}
                job={openJob}
                picked={search.p !== undefined || !!openJob}
                onList={() => navigate({ search: runSearch({ tab: "summary" }), resetScroll: false })}
                onTasks={() => go("tasks")}
                onTasksOf={showProcess}
                onOpen={openDetail}
              />
            </div>
            <SummaryAside run={run} server={server} onLogs={showLogs} logOpener={logOpener} resultsTab={resultsTab} />
          </div>
        </Tabs.Panel>
        <Tabs.Panel value="tasks" pt="md" ref={panels.tasks} tabIndex={-1}>
          {openJob && tab === "tasks" ? (
            <div className="sp-runs">
              <button type="button" className="sp-link-button sp-logs-back" onClick={() => (focusPanel.current = true, go("tasks", { process: search.process }))}>
                <Icon name="chevronLeft" /> All {w.units}
              </button>
              <JobPanel run={run} stages={stages} processes={processes} task={openJob.task} attempt={openJob.attempt} onProcess={showProcess} />
            </div>
          ) : (
          <TasksPanel
            run={run}
            processes={processes}
            filter={filter}
            setFilter={setTaskFilter}
            process={search.process ?? ""}
            setProcess={(process) => go("tasks", { process })}
            onOpen={openDetail}
          />
          )}
        </Tabs.Panel>
        <Tabs.Panel value="parameters" pt="md">
          <ParamsPanel run={run} />
        </Tabs.Panel>
        <Tabs.Panel value="logs" pt="md" ref={panels.logs} tabIndex={-1}>
          <LogsPanel
            run={run}
            server={server}
            source={logSource}
            setSource={(source) => go("logs", { source, from: search.from })}
            onTasks={() => go("tasks")}
            onBack={search.from ? backToSummary : undefined}
          />
        </Tabs.Panel>
        {central && (
          <Tabs.Panel value="history" pt="md">
            <HistoryPanel runId={run.id} />
          </Tabs.Panel>
        )}
        {graphOn && (
          <Tabs.Panel value="graph" pt="md">
            <Suspense fallback={<p className="sp-muted">Loading the graph…</p>}>
              <GraphPanel
                run={run}
                search={graphSearch(search)}
                onSearch={(graph) => navigate({ search: runSearch({ tab: "graph", ...graph }), resetScroll: false })}
                onOpen={openDetail}
                onTasks={showProcess}
              />
            </Suspense>
          </Tabs.Panel>
        )}
      </Tabs>
    </div>
  );
}
