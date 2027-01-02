import { Button } from "@mantine/core";
import type { CellKeyDownEvent, ColDef } from "ag-grid-community";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { type Process, type RunDetail, type Task, listTasks } from "../api";
import { Icon, type IconName } from "../icons";
import { useFrames } from "../live";
import { Tag } from "../shell/ui";
import { BarTip, tallies } from "./BarTip";
import { bytes, percent, usedOf } from "./resources";
import { LazyGrid } from "./LazyGrid";
import { CheckpointMark, NameTip, ProcessName, Progress, Word, taskLabel } from "./RunState";
import { type IdentityColumn, identityColumns } from "./TaskIdentity";
import { taskName } from "./taskName";
import { Meter, RangeMark, SegBar, SegLegend, StateDot } from "./RunVisuals";
import { formatDuration, isTerminal, lastSegment, processState, sum, taskWord, total, type words } from "./stateWord";

// The Summary's master-detail (Run C): the processes (rules) as compact rows on the left, the
// selected one on the right with its counts, its resource meters and its running, queued and
// failed tasks as rows that open the job in the same panel. The selection is the URL's `?p=`; without it the
// first running process is shown, else the first failed one, else the first.

type Words = ReturnType<typeof words>;

/** What a checkpoint does, and what a resume skips (ui-spec §5.2; Snakemake's data-dependent
 * conditional execution, research note dag-temp-slurm-efficiency-2026-11-07 §2). */
const CHECKPOINT_LINE =
  "A checkpoint: once its jobs succeed, Snakemake updates the DAG from their outputs. A resume skips the jobs that finished and updates the DAG from the outputs they left.";

const QUIET = new Set(["not_needed", "up_to_date", "no_tasks"]); // states with no job to come

/** "0 jobs yet", or "0 jobs" once no job is to come (the run has ended, or the process's state says
 * so): the cell of a process with no job. */
export const noneText = (p: Process, w: Words, ended: boolean): string =>
  ended || QUIET.has(p.status ?? "") ? `0 ${w.units}` : `0 ${w.units} yet`;

/** The process shown: the chosen one if the run has it, else the first running, else the first
 * failed, else the first listed. */
export function selectedProcess(processes: Process[], chosen: string | undefined): Process | undefined {
  return (
    processes.find((p) => p.process === chosen) ??
    processes.find((p) => sum(p.counts, "running") > 0) ??
    processes.find((p) => sum(p.counts, "failed") > 0) ??
    processes[0]
  );
}

/** What a process is doing besides its bar, in words with an icon each. */
export function ProcessNotes({ p }: { p: Process }) {
  const note = (key: string, tone: string, icon: IconName, n: number) => ({ key, tone, icon, n });
  const notes = [
    note("running", "running", "play", sum(p.counts, "running")),
    note("queued", "queued", "clock", sum(p.counts, "submitted")),
    note("pending", "queued", "pause", sum(p.counts, "pending")),
    note("failed", "failed", "cross", sum(p.counts, "failed")),
    note("retried", "review", "reload", p.retries),
    note("cached", "cached", "cached", sum(p.counts, "cached", "stored")),
  ].filter((n) => n.n > 0);
  if (!notes.length) return null;
  return (
    <span className="sp-pnotes">
      {notes.map((n) => (
        <span key={n.key} data-tone={n.tone}>
          <Icon name={n.icon} />
          {n.n} {n.key}
        </span>
      ))}
    </span>
  );
}

/** The master: one button per process, on one line: dot, name, bar, count. The state word is the
 * node's tooltip and the row's accessible description; pressing the row shows the process at the
 * right. */
export function ProcessRows({
  processes,
  ended,
  open,
  label,
  w,
  selected,
  onSelect,
}: {
  processes: Process[];
  ended: boolean;
  open: string[];
  label: string;
  w: Words;
  selected: string | undefined;
  onSelect: (process: string) => void;
}) {
  const id = useId();
  if (!processes.length) return <p className="sp-muted">No {w.unit} started.</p>;
  return (
    <ul className="sp-prows" aria-label={label}>
      {processes.map((p, i) => {
        const all = total(p.counts);
        const done = sum(p.counts, "succeeded", "cached", "stored");
        const { state, word } = processState(p, ended, open);
        const described = `${id}-${i}`;
        return (
          <li key={p.process} data-quiet={p.status === "not_needed" || undefined}>
            <button
              type="button"
              className="sp-prow"
              aria-current={p.process === selected || undefined}
              aria-label={`Show ${w.group} ${p.process}`}
              aria-describedby={described}
              onClick={() => onSelect(p.process)}
            >
              <StateDot state={state} title={word} progress={all ? done / all : 0} />
              <span className="sp-prow-name">
                <ProcessName name={p.process} />
                {p.is_checkpoint && <CheckpointMark />}
              </span>
              {all > 0 ? (
                <BarTip title={lastSegment(p.process)} lines={tallies(p.counts)} note={word}>
                  <span className="sp-prog-bar">
                    <SegBar counts={p.counts} lower={p.lower_bound} />
                  </span>
                </BarTip>
              ) : (
                <span />
              )}
              <span className="sp-prow-count">
                {all ? <Progress done={done} total={all} lower={p.lower_bound} /> : <span className="sp-done">{noneText(p, w, ended)}</span>}
              </span>
              <span id={described} className="sp-sr">
                {word}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** The values a task shows in the identifying columns, by column key (as `TaskIdentity` reads them). */
function identityValues(t: Task): Record<string, string> {
  if (t.wildcards && Object.keys(t.wildcards).length) return t.wildcards;
  return Object.fromEntries(taskName(t).parts.map((p) => [p.key ?? "", p.value]));
}

const num = { cellClass: "sp-num", headerClass: "ag-right-aligned-header" };

/** The in-flight table's columns (ui-spec §4.13): one per identifying value, never the process (the
 * table is its own), then state, attempt, CPU %, memory peak of asked as a meter, elapsed. The
 * first identifying cell is the button that opens the job. */
function taskColumns(columns: IdentityColumn[], w: Words, onOpen: (t: Task) => void): ColDef<Task>[] {
  const identity = columns.map((c, i): ColDef<Task> => {
    const value = (t: Task) => identityValues(t)[c.key] ?? (c.key === "" ? (t.name ?? "—") : "—");
    return {
      colId: `id:${c.key}`,
      headerName: c.label,
      flex: 1,
      minWidth: 110,
      valueGetter: ({ data }) => (data ? value(data) : ""),
      cellRenderer:
        i === 0
          ? ({ data: t }: { data: Task | undefined }) =>
              t && (
                <NameTip label={taskLabel(t)}>
                  <button type="button" className="sp-link-button sp-open sp-open-task" aria-label={`Open ${w.unit} ${taskLabel(t)}`} onClick={() => onOpen(t)}>
                    <span className="sp-wild-value">{value(t)}</span>
                  </button>
                </NameTip>
              )
          : ({ data: t }: { data: Task | undefined }) => t && <span className="sp-wild-value">{value(t)}</span>,
    };
  });
  return [
    ...identity,
    { colId: "state", headerName: "State", width: 124, valueGetter: ({ data }) => (data ? taskWord(data.state) : ""), cellRenderer: ({ data: t }: { data: Task | undefined }) => t && <Word state={t.state} word={taskWord(t.state)} /> },
    { colId: "attempt", headerName: "Attempt", width: 100, ...num, valueGetter: ({ data }) => data?.attempt_n ?? null, valueFormatter: ({ value }) => (value === null ? "—" : String(value)) },
    { colId: "cpu", headerName: "CPU %", width: 100, ...num, valueGetter: ({ data }) => data?.resources.cpu_percent ?? null, valueFormatter: ({ value }) => (value === null ? "—" : `${Math.round(value)} %`) },
    {
      colId: "memory",
      headerName: "Memory, peak of asked",
      flex: 1.4,
      minWidth: 200,
      valueGetter: ({ data }) => data?.resources.peak_rss_bytes ?? null,
      cellRenderer: ({ data: t }: { data: Task | undefined }) =>
        t && (
          <span className="sp-mem-cell">
            <Meter used={t.resources.peak_rss_bytes} asked={t.resources.memory_bytes} />
            <span>{t.resources.peak_rss_bytes === null ? "—" : `${bytes(t.resources.peak_rss_bytes)} of ${bytes(t.resources.memory_bytes)}`}</span>
          </span>
        ),
    },
    { colId: "elapsed", headerName: "Elapsed", width: 110, ...num, valueGetter: ({ data }) => data?.resources.realtime_s ?? null, valueFormatter: ({ value }) => formatDuration(value) },
  ];
}

/** Enter on the first cell opens the job: AG Grid keeps Tab and Enter, so the button is no tab stop. */
const openOnEnter = (e: CellKeyDownEvent<Task>) => {
  const key = e.event as KeyboardEvent | null | undefined;
  const cell = key?.target as HTMLElement | undefined;
  if (key?.key !== "Enter" || cell?.getAttribute("role") !== "gridcell") return;
  const button = cell.querySelector<HTMLElement>("button.sp-open-task");
  if (!button) return;
  key.preventDefault();
  button.click();
};

/** The process's running, queued and failed tasks, read when it is chosen and again on each frame of
 * an active run. */
function InFlight({ run, p, w, onOpen }: { run: RunDetail; p: Process; w: Words; onOpen: (t: Task) => void }) {
  const [rows, setRows] = useState<Task[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const reads = useRef(0); // only the latest read is shown
  const read = (signal?: AbortSignal) => {
    const mine = ++reads.current;
    return listTasks(run.id, { state: "running,submitted,failed", process: p.process, limit: 50 }, signal)
      .then((page) => {
        if (mine !== reads.current) return;
        setRows(page.items ?? []);
        setFailure(null);
      })
      .catch((e: Error) => signal?.aborted || mine !== reads.current || setFailure(e.message));
  };
  useEffect(() => {
    const controller = new AbortController();
    setRows(null);
    read(controller.signal);
    return () => controller.abort();
  }, [run.id, p.process]);
  useFrames(() => read(), run.id, !isTerminal(run.state));
  if (failure) return <p className="sp-muted">The {w.units} could not be read: {failure}</p>;
  if (rows === null) return <p className="sp-muted">Loading the {w.units}…</p>;
  if (!rows.length) return <p className="sp-muted">No {w.unit} of this {w.group} is running, queued or failed.</p>;
  return <InFlightGrid rows={rows} p={p} w={w} onOpen={onOpen} />;
}

function InFlightGrid({ rows, p, w, onOpen }: { rows: Task[]; p: Process; w: Words; onOpen: (t: Task) => void }) {
  const columns = useMemo(() => identityColumns(rows, w), [rows, w]);
  const defs = useMemo(() => taskColumns(columns, w, onOpen), [columns, w, onOpen]);
  return (
    <LazyGrid<Task>
      loadingLine={`Loading the ${w.units}…`}
      label={`${w.Units} of ${lastSegment(p.process)} in flight`}
      className="sp-grid-runs"
      rowData={rows}
      columnDefs={defs}
      defaultColDef={{ sortable: true, suppressHeaderMenuButton: true }}
      rowHeight={40}
      headerHeight={40}
      getRowId={({ data }) => data.id}
      getRowStyle={({ data }) => (data ? { "--tone": `var(--sp-state-${data.state === "failed" ? "failed" : data.state === "running" ? "running" : "queued"})` } : undefined)}
      domLayout="autoHeight"
      onCellKeyDown={openOnEnter}
    />
  );
}

/** The shortest, median and longest realtime of the tasks that have one. */
export function spread(tasks: Task[]): { min: number; median: number; max: number } | null {
  const v = tasks.map((t) => usedOf(t.resources).realtime).filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return { min: v[0], median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, max: v[v.length - 1] };
}

/** What a finished process did, from its tasks: how long they took (shortest, median, longest) and
 * the most memory one used, read once when the process is chosen. */
function ProcessSummary({ run, p, w, onTasks }: { run: RunDetail; p: Process; w: Words; onTasks: () => void }) {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setTasks(null);
    setFailure(null);
    listTasks(run.id, { process: p.process, limit: 200 }, controller.signal)
      .then((page) => setTasks(page.items ?? []))
      .catch((e: Error) => controller.signal.aborted || setFailure(e.message));
    return () => controller.abort();
  }, [run.id, p.process]);
  if (failure) return <p className="sp-muted">The {w.units} could not be read: {failure}</p>;
  if (tasks === null) return <p className="sp-muted">Loading the {w.units}…</p>;
  const time = spread(tasks);
  const heaviest = tasks.reduce<Task | null>((a, t) => ((t.resources.peak_rss_bytes ?? -1) > (a?.resources.peak_rss_bytes ?? -1) ? t : a), null);
  const peak = heaviest ? usedOf(heaviest.resources).peak : null;
  const e = p.efficiency;
  const limit = e?.requested.time_limit_s ?? null;
  return (
    <>
      <div role="group" aria-label={`${lastSegment(p.process)} summary`}>
      {time && (
        <div className="sp-durations">
          <span className="sp-durations-k">Duration</span>
          <RangeMark min={time.min} median={time.median} max={time.max} scale={limit ?? time.max} />
          <dl className="sp-durations-v">
            <div>
              <dt>Shortest</dt>
              <dd>{formatDuration(time.min)}</dd>
            </div>
            <div>
              <dt>Median</dt>
              <dd>{formatDuration(time.median)}</dd>
            </div>
            <div>
              <dt>Longest</dt>
              <dd>{formatDuration(time.max)}</dd>
              {limit !== null && <span className="sp-muted"> · limit {formatDuration(limit)}</span>}
            </div>
          </dl>
        </div>
      )}
      {!e && peak !== null && (
        <dl className="sp-figures" data-thirds="">
          <Figure label="Peak memory" value={`${bytes(peak)} of ${bytes(heaviest?.resources.memory_bytes ?? null)}`} meter={{ used: peak, asked: heaviest?.resources.memory_bytes ?? null }} />
        </dl>
      )}
      </div>
      {!time && peak === null && <p className="sp-muted">No timing or memory was recorded for these {w.units}.</p>}
      <div>
        <Button variant="default" size="xs" rightSection={<Icon name="arrowRight" size="button" />} onClick={onTasks}>
          See the {tasks.length} {tasks.length === 1 ? w.unit : w.units}
        </Button>
      </div>
    </>
  );
}

/** One figure of the strip: a label, the value, and optionally a meter under it. */
function Figure({ label, value, meter }: { label: string; value: string; meter?: { used: number | null; asked: number | null } }) {
  return (
    <div className="sp-figure" data-meter={meter ? "" : undefined}>
      <dt>{label}</dt>
      <dd>
        <span>{value}</span>
        {meter && <Meter used={meter.used} asked={meter.asked} />}
      </dd>
    </div>
  );
}

/** The detail: the selected process's head, its figures and meters, and its tasks in flight. */
export function ProcessFocus({
  run,
  p,
  ended,
  open,
  w,
  focusOnMount,
  onOpenTask,
  onTasks,
}: {
  run: RunDetail;
  p: Process;
  ended: boolean;
  open: string[];
  w: Words;
  /** Back from a job: the panel takes the focus the job's panel had. */
  focusOnMount?: boolean;
  onOpenTask: (t: Task) => void;
  onTasks: () => void;
}) {
  const name = lastSegment(p.process);
  const { state, word } = processState(p, ended, open);
  const done = sum(p.counts, "succeeded", "cached", "stored");
  const all = total(p.counts);
  const running = sum(p.counts, "running");
  const queued = sum(p.counts, "submitted");
  const failed = sum(p.counts, "failed");
  const live = (ended ? failed : running + queued + failed) > 0; // else the process is done, or has not begun
  const e = p.efficiency;
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focusOnMount) panel.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section ref={panel} className="sp-focus" aria-label={`${name}, selected ${w.group}`} tabIndex={-1}>
      <header className="sp-focus-head">
        <StateDot state={state} progress={all ? done / all : 0} />
        <h3 className="sp-focus-name sp-mono">
          <span aria-hidden="true">{name}</span>
          <span className="sp-sr">{p.process}</span>
          {name !== p.process && (
            <span className="sp-focus-path" aria-hidden="true">
              in {p.process.slice(0, -name.length - 1).split(":").join(" › ")}
            </span>
          )}
        </h3>
        <span className="sp-focus-facts">
          <Word state={state} word={word} />
          {p.retries > 0 && (
            <Tag tone="warn" icon="reload">
              {p.retries} retried
            </Tag>
          )}
          {p.is_checkpoint && <CheckpointMark />}
        </span>
        <span className="sp-focus-actions">
          <Button variant="default" size="xs" aria-label={`Open ${name} in ${w.Units}`} onClick={onTasks}>
            All {w.units}
          </Button>
        </span>
      </header>
      {p.is_checkpoint && <p className="sp-muted">{CHECKPOINT_LINE}</p>}
      {/* done, cached, running, queued and failed as one bar, its legend the counts */}
      <div className="sp-focus-bar">
        <SegBar counts={p.counts} lower={p.lower_bound} size="lg" />
        <div className="sp-focus-legend">
          <span className="sp-focus-done">{all ? <><Progress done={done} total={all} lower={p.lower_bound} /> done</> : noneText(p, w, ended)}</span>
          <SegLegend counts={p.counts} label={`${name} ${w.units} by state`} />
        </div>
      </div>
      {e && (
        // a zero peak or longest is no metric (a local `exec` process): "—", not "0 B" and "0 s"
        <dl className="sp-figures" aria-label={`${name} figures`}>
          <Figure label="Peak memory" value={`${bytes(e.used.peak_rss_bytes_max || null)} of ${bytes(e.requested.mem_bytes)}`} meter={{ used: e.used.peak_rss_bytes_max || null, asked: e.requested.mem_bytes }} />
          <Figure label="CPU efficiency" value={percent(e.cpu_mean || null)} meter={{ used: e.cpu_mean || null, asked: 1 }} />
          <Figure label="Longest" value={`${formatDuration(e.used.elapsed_s_max || null)} of ${formatDuration(e.requested.time_limit_s)}`} meter={{ used: e.used.elapsed_s_max || null, asked: e.requested.time_limit_s }} />
        </dl>
      )}
      <div className="sp-focus-tasks">
        {live ? (
          <>
            <h4 className="sp-focus-h">
              {ended ? (
                `Failed ${w.units}`
              ) : (
                <>
                  In flight <span className="sp-muted">running, queued and failed</span>
                </>
              )}
            </h4>
            <InFlight run={run} p={p} w={w} onOpen={onOpenTask} />
          </>
        ) : done > 0 ? (
          <>
            <h4 className="sp-focus-h">
              Summary <span className="sp-muted">over its {w.units}</span>
            </h4>
            <ProcessSummary run={run} p={p} w={w} onTasks={onTasks} />
          </>
        ) : (
          <p className="sp-muted">No {w.unit} of this {w.group} has started.</p>
        )}
      </div>
    </section>
  );
}
