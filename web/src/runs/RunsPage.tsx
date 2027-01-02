import { ActionIcon, Button, Drawer, NativeSelect, Pagination, SegmentedControl, Tooltip, VisuallyHidden } from "@mantine/core";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { useMediaQuery } from "@mantine/hooks";
import type { CellKeyDownEvent, ColDef, ColumnMovedEvent, FullWidthCellKeyDownEvent, SortChangedEvent } from "ag-grid-community";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { type Run, type RunsSort, type Summary, cancelRun, listRuns, runsSummary, setPinned } from "../api";
import { type IconName, Icon } from "../icons";
import { LiveStatus, nextSeq, useFrames } from "../live";
import { sharedSummary } from "../shared";
import { useServer } from "../server";
import { TargetTail, targetText } from "./target";
import { usePhone } from "../shell/layout";
import { Ago } from "../shell/Ago";
import { PageHead } from "../shell/PageHead";
import { ToolbarSearch } from "../shell/Toolbar";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { IconChip, RowActions, Tag, type TagTone } from "../shell/ui";
import { PipelineMark } from "../shell/EngineMark";
import "../shell/table/table.css";
import "./runs-table.css";
import { TableDisplayMenu, type TableDensity } from "../shell/table/TableDisplayMenu";
import { type ColumnDef as PickerColumn, useTableColumns } from "../shell/table/useTableColumns";
import { TrailCell, hasTrail } from "./DataTrail";
import { DeleteRuns } from "./DeleteRuns";
import { LazyGrid } from "./LazyGrid";
import { keepRunsPlace, readRunsPlace, scroller } from "./runsPlace";
import { inOrder, useColumnOrder } from "./useColumnOrder";
import { RunLink, TONE_ICONS, failureText, progressText, runName, stateContext, tasksText } from "./RunState";
import { type Tone, ACTIVE, classWord, duration, isTerminal, plural, runWord, shortId, sum, tone, words } from "./stateWord";
import { CancelDialog } from "./RunDetailPage";
import { BarTip, tallies } from "./BarTip";
import { FILTER_KEYS, FilterChips, RunsFilterFields, RunsFilterMenu, type RunsFilterValues, readFilters, serverFilters } from "./RunsFilters";
import { SegBar } from "./RunVisuals";
import { copyText } from "./CopyMenu";

/** A run's start as ui-spec §12.8 dates it ("2 h ago", then "2026-10-28 07:01"). */
const Started = ({ run, dateOnly }: { run: Run; dateOnly?: boolean }) => <Ago iso={run.started_at ?? run.created_at} dateOnly={dateOnly} />;

/** The state filters; `key` is the `?state=` of the URL, so Home's cards link to one (UX-PAR-12).
 * Each item's icon is the one its states' words wear (`TONE_ICONS`, #161, inbox Thomas). */
export const FILTERS: { key: string; label: string; states: string[] | null; icon: IconName }[] = [
  { key: "all", label: "All", states: null, icon: "list" },
  { key: "active", label: "Active", states: ACTIVE, icon: "play" },
  { key: "failed", label: "Failed", states: ["failed"], icon: "cross" },
  { key: "succeeded", label: "Succeeded", states: ["succeeded"], icon: "check" },
  { key: "cancelled", label: "Cancelled", states: ["cancelled"], icon: "slash" },
];

/** The list's orders (`?sort=`, FU-P3-115b) and the footer's words for each; none is newest first. */
const SORTS: Partial<Record<RunsSort, string>> = {
  name: "by name",
  "-name": "by name, Z to A",
  state: "by state",
  "-state": "by state, Z to A",
  started_at: "oldest started first",
  "-started_at": "latest started first",
  duration: "shortest first",
  "-duration": "longest first",
};

type RunsSearch = RunsFilterValues & { state?: string; q?: string; sort?: RunsSort; /** From 2: the first page is not written. */ page?: number };

/** The `/runs` search params: a known filter key, or none, the name filter and the sort when set,
 * the other filters and the page. */
export function runsSearch(search: Record<string, unknown>): RunsSearch {
  const { state, q, sort, page } = search;
  return {
    ...(typeof state === "string" && FILTERS.some((f) => f.key === state && f.key !== "all") ? { state } : {}),
    ...(typeof q === "string" && q !== "" ? { q } : {}),
    ...(typeof sort === "string" && Object.hasOwn(SORTS, sort) ? { sort: sort as RunsSort } : {}),
    ...readFilters(search),
    ...(Number.isInteger(Number(page)) && Number(page) > 1 ? { page: Number(page) } : {}),
  };
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    /** What a delete on Run detail said, shown in the runs page's status line (UX-P3FU115B-04). */
    said?: string[];
  }
}

/** The page's selection and pin action, read by the grid's cells and the phone's cards. */
const Rows = createContext<{ selected: Set<string>; toggle: (ids: string[], on: boolean) => void; pin: (run: Run) => void; cancel: (run: Run) => void; remove: (run: Run) => void; ids: string[] }>({
  selected: new Set(),
  toggle: () => {},
  pin: () => {},
  cancel: () => {},
  remove: () => {},
  ids: [],
});

/** A row's box, a native checkbox named after its run (ui-spec §4.3 note of 2026-11-10). */
function SelectBox({ run }: { run: Run }) {
  const { selected, toggle } = useContext(Rows);
  // the label is its hit area, 44 px on the phone's card (UX-P3FU115B-02)
  return (
    <label className="sp-row-hit">
      <input
        type="checkbox"
        className="sp-row-check"
        aria-label={`Select run ${runName(run)}`}
        checked={selected.has(run.id)}
        onChange={(e) => toggle([run.id], e.currentTarget.checked)}
      />
    </label>
  );
}

/** The header's box; Space on its header cell ticks it, as on a row's Select cell. */
function SelectAll() {
  const { selected, toggle, ids } = useContext(Rows);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const cell = box.current?.closest<HTMLElement>(".ag-header-cell");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " " && e.target === cell) {
        e.preventDefault();
        box.current?.click();
      }
    };
    cell?.addEventListener("keydown", onKey);
    return () => cell?.removeEventListener("keydown", onKey);
  }, []);
  const some = ids.filter((id) => selected.has(id)).length;
  // mixed while some runs of the page are selected, not all (UX-P3FU115B-08)
  useEffect(() => {
    if (box.current) box.current.indeterminate = some > 0 && some < ids.length;
  });
  return (
    <input
      ref={box}
      type="checkbox"
      className="sp-row-check"
      aria-label="Select all runs on this page"
      checked={ids.length > 0 && some === ids.length}
      onChange={(e) => toggle(ids, e.currentTarget.checked)}
    />
  );
}

/** The pin toggle of a row (aria-pressed); pinned runs come first in every sort. */
function PinButton({ run }: { run: Run }) {
  const { pin } = useContext(Rows);
  return (
    <button type="button" className="sp-pin" aria-pressed={!!run.pinned} aria-label={`Pin run ${runName(run)}`} onClick={() => pin(run)}>
      <Icon name="star" />
    </button>
  );
}

/** "known so far" while a Nextflow run runs: its total grows as processes start (UX-PAR-17). */
const knownSoFar = (run: Run) =>
  run.workflow.engine === "nextflow" && !isTerminal(run.state) && !!run.summary.tasks.total;

/** How a run's tasks stand, as its bar draws them, and the bar's own detail. */
function TaskBar({ run }: { run: Run }) {
  const { total, lower_bound: lower } = run.summary.tasks;
  const bar = (
    <span className="sp-prog-bar">
      <SegBar counts={run.task_counts} of={total} lower={lower} size="sm" />
    </span>
  );
  const lines = tallies(run.task_counts, total);
  if (!lines.length) return bar;
  return (
    <BarTip title={`${words(run.workflow.engine).Units} of ${runName(run)}`} lines={lines} note={knownSoFar(run) ? "Known so far: more may come" : undefined}>
      {bar}
    </BarTip>
  );
}

const TALLIES: { key: string; word: string; icon: IconName; states: string[] }[] = [
  { key: "succeeded", word: "succeeded", icon: "check", states: ["succeeded"] },
  { key: "cached", word: "cached", icon: "cached", states: ["cached", "stored"] },
  { key: "running", word: "running", icon: "play", states: ["running"] },
  { key: "failed", word: "failed", icon: "cross", states: ["failed"] },
];

/** The succeeded, cached, running and failed tasks, each an icon and its count, those at zero left
 * out. A screen reader gets the word. */
function TaskTallies({ run }: { run: Run }) {
  const shown = TALLIES.map((t) => ({ ...t, n: sum(run.task_counts, ...t.states) })).filter((t) => t.n > 0);
  if (!shown.length) return null;
  return (
    <span className="sp-tallies">
      {shown.map((t) => (
        <span key={t.key} data-seg={t.key}>
          <Icon name={t.icon} />
          {t.n}
          <span className="sp-sr"> {t.word} </span>
        </span>
      ))}
    </span>
  );
}

/** "24 / 32" (the unit for a screen reader and in the bar's detail), how many succeeded, run and
 * failed while the count alone does not say it, then the bar. */
function TasksCell({ run }: { run: Run }) {
  const t = run.summary.tasks;
  const { units } = words(run.workflow.engine);
  if (!t.total) return <span className="sp-prog-none">{isTerminal(run.state) ? `No ${words(run.workflow.engine).unit} started` : "—"}</span>;
  const clean = sum(run.task_counts, "succeeded") === t.total;
  return (
    <span className="sp-prog-cell" data-tone={tone(run.state)}>
      <span className="sp-prog-text">
        <span className="sp-done">
          <b>{progressText(t.done, t.total, t.lower_bound)}</b>
          <span className="sp-sr"> {units}{knownSoFar(run) ? " known so far" : ""}</span>
        </span>
        {!clean && <TaskTallies run={run} />}
      </span>
      <TaskBar run={run} />
    </span>
  );
}

const STATE_TONES: Record<Tone, TagTone> = { queued: "neutral", running: "info", review: "warn", paused: "paused", succeeded: "ok", failed: "danger", cancelled: "neutral", cached: "ok" };

/** The run's state as the kit's one Tag: icon and word. */
function StateTag({ run }: { run: Run }) {
  const t = tone(run.state);
  return (
    <Tag tone={STATE_TONES[t]} icon={TONE_ICONS[t]}>
      {runWord(run.state)}
    </Tag>
  );
}

/** The one short line under the state (ui-spec §4.3): what runs, what failed, how far it got. */
function stateLine(run: Run, count = true): string {
  const t = run.summary.tasks;
  const { unit, units } = words(run.workflow.engine);
  if (run.state === "succeeded") return ""; // the word says it
  if (run.state === "cancelled") return t.total ? `at ${t.done} of ${t.total} ${units}` : "";
  if (run.state === "failed") {
    const kind = typeof run.failure?.class === "string" ? classWord(run.failure.class) : "";
    if (!kind) return failureText(run);
    return `${kind[0].toUpperCase()}${kind.slice(1)}${count && t.failed > 0 ? `, ${plural(t.failed, unit, units)}` : ""}`;
  }
  return stateContext(run);
}

/** A pipeline's location as the list writes it: a URL without its scheme, credentials, GitHub host
 * and `.git`; a local path gives way to the pipeline's name. */
function pipelinePlace({ location, name }: Run["workflow"]): string {
  if (/^[a-z+]+:\/\//i.test(location)) return location.replace(/^[a-z+]+:\/\/([^/@]*@)?(github\.com\/)?/i, "").replace(/\.git$/, "");
  return /^[./~]/.test(location) ? (name ?? location) : location;
}

/** Logo, version Tag, location in monospace. The version is the manifest's, else the revision
 * launched, else a module target's. */
function PipelineLine({ run }: { run: Run }) {
  const w = run.workflow;
  const version = w.version ?? w.revision ?? (run.target?.kind === "module" ? run.target.version : null);
  return (
    <span className="sp-pipeline">
      <PipelineMark engine={w.engine} name={w.name} size={18} />
      {version && (
        <Tag tone="ok" className="sp-ver">
          {/^[0-9a-f]{40}$/.test(version) ? <span title={version}>{version.slice(0, 7)}</span> : version}
        </Tag>
      )}
      <span className="sp-place">{pipelinePlace(w)}</span>
    </span>
  );
}

/** A run started from a terminal (observed or adopted). */
const fromTerminal = (run: Run) => run.origin === "cli-observed" || run.origin === "cli-adopted";

/** Where the run ran: the environment's label over its partition; a run from a terminal has no
 * environment, so its head's host. Null when the API says neither. */
function whereOf(run: Run): [string, string] | null {
  const env = run.environment;
  const label = env?.label ?? env?.name;
  if (label) return [label, env?.slurm?.partition ?? env?.executor ?? ""];
  return fromTerminal(run) && run.head ? [run.head.node, "no environment"] : null;
}

function Where({ run }: { run: Run }) {
  const where = whereOf(run);
  if (!where) return <span className="sp-muted">—</span>;
  return (
    <span className="sp-two">
      <span className="sp-one">{where[0]}</span>
      <span className="sp-one sp-place">{where[1]}</span>
    </span>
  );
}

/** Whether the grid's cell around `ref` is the focused element: AG Grid moves focus from cell to
 * cell (arrow keys, Tab) and never into a cell's own link, so a cell's tooltip opens on the cell's
 * focus (#353); Escape closes it until the cell is focused again (a controlled Mantine tooltip
 * ignores Escape). Outside the grid (the phone's card) it stays false. */
function useCellFocus() {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const cell = ref.current?.closest<HTMLElement>(".ag-cell");
    if (!cell) return;
    setOpen(document.activeElement === cell); // a renderer remounted in the focused cell
    const on = (e: FocusEvent) => setOpen(e.target === cell);
    const off = () => setOpen(false);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    cell.addEventListener("focusin", on);
    cell.addEventListener("focusout", off);
    cell.addEventListener("keydown", escape);
    return () => {
      cell.removeEventListener("focusin", on);
      cell.removeEventListener("focusout", off);
      cell.removeEventListener("keydown", escape);
    };
  }, []);
  return [ref, open] as const;
}

/** A cell's clamped text, whole in a tooltip on hover, on focus inside it and on its grid cell's
 * focus (ui-spec §12.8). */
function CellTip({ label, className, children }: { label: string; className: string; children: ReactNode }) {
  const [ref, cellFocused] = useCellFocus();
  return (
    <Tooltip label={label} opened={cellFocused || undefined} events={{ hover: true, focus: true, touch: false }} multiline maw={360}>
      <span ref={ref} className={className}>
        {children}
      </span>
    </Tooltip>
  );
}

const RunName = ({ run }: { run: Run }) => (
  <CellTip label={runName(run)} className="sp-run-name">
    <RunLink run={run} />
  </CellTip>
);

/** What a Workflow cell says, whole: the pipeline and its version, the target, and the changed
 * checksum, which the cell shows in full and the tooltip repeats (#353). */
function whatRan(run: Run): string {
  const w = run.workflow;
  const t = run.target;
  return [[w.name ?? w.location, w.version].filter(Boolean).join(" "), t && targetText(t), t?.checksum_changed && "checksum changed"]
    .filter(Boolean)
    .join(" · ");
}

/** A pipeline as two readable parts: its own name, and whose it is ("rnaseq", "nf-core"); a module
 * run is its module, whose workflow is only the wrapper Spectio wrote. */
function pipelineParts(run: Run): { name: string; owner: string; version: string | null } {
  const { target, workflow: w } = run;
  const module = target?.kind === "module";
  const whole = module ? target.name : (w.name ?? pipelinePlace(w)).replace(/\/+$/, "");
  const cut = module ? whole.indexOf("/") : whole.lastIndexOf("/");
  const version = module ? target.version : (w.version ?? w.revision);
  const place = pipelinePlace(w);
  const remote = /^[a-z+]+:\/\//i.test(w.location) && place.includes("/") ? place.split("/").slice(0, -1).join("/") : "";
  return {
    name: whole.slice(cut + 1),
    owner: cut > 0 && !/^[./~]/.test(whole) ? whole.slice(0, cut) : module ? "" : remote || "local directory",
    version: version ? (/^[0-9a-f]{40}$/.test(version) ? version.slice(0, 7) : version) : null,
  };
}

/** The Pipeline cell: its logo and name, then whose it is and its version, muted; a module, a rule
 * or a changed checksum as Tags on that line. `whatRan` is its tooltip (#353). */
const WorkflowCell = ({ run }: { run: Run }) => {
  const { name, owner, version } = pipelineParts(run);
  const module = run.target?.kind === "module";
  return (
    <CellTip label={whatRan(run)} className="sp-what-ran">
      <PipelineMark engine={run.workflow.engine} name={run.workflow.name ?? run.target?.name ?? null} size={20} />
      <span className="sp-two">
        <span className="sp-one sp-what-name">{name}</span>
        <span className="sp-what-sub">
          <span className="sp-one">{[owner, version].filter(Boolean).join(" · ")}</span>
          {module ? (
            <>
              <Tag tone="sky">{run.target!.more > 0 ? `Module + ${run.target!.more}` : "Module"}</Tag>
              {run.target!.checksum_changed && (
                <Tag tone="warn" icon="warn">
                  <span className="sp-sr">checksum changed</span>
                </Tag>
              )}
            </>
          ) : (
            <TargetTail target={run.target} compact />
          )}
        </span>
      </span>
    </CellTip>
  );
};

const StateCell = ({ run }: { run: Run }) => {
  const line = stateLine(run, false);
  return (
    <span className="sp-two">
      <span>
        <StateTag run={run} />
      </span>
      {line && (
        <CellTip label={line} className="sp-one sp-state-line">
          {line}
        </CellTip>
      )}
    </span>
  );
};

/** The run's two row actions, icons named after the run: Logs while it lives (and for a run from a
 * terminal, which cannot be copied), else Copy to a new launch; then Cancel, or Delete once ended. */
function RunAction({ run, slot }: { run: Run; slot: "main" | "end" }) {
  const { cancel, remove } = useContext(Rows);
  const name = runName(run);
  const ended = isTerminal(run.state);
  if (slot === "main") {
    const copy = ended && run.origin !== "cli-observed";
    return (
      <RowActions
        name={name}
        main={
          copy
            ? { label: "Copy to a new launch", icon: "copy", renderRoot: (props) => <Link to="/launch" search={{ from: run.id }} {...props} /> }
            : { label: "Logs", icon: "file", renderRoot: (props) => <Link to="/runs/$id" params={{ id: run.id }} search={{ tab: "logs" }} {...props} /> }
        }
      />
    );
  }
  if (ended) return <RowActions name={name} edit={{ label: "Delete", icon: "trash", destructive: true, onClick: () => remove(run) }} />;
  if (!CANCELLABLE.has(run.state) || run.origin === "cli-observed") return null;
  return <RowActions name={name} edit={{ label: "Cancel", icon: "slash", onClick: () => cancel(run) }} />;
}

const CANCELLABLE = new Set(["preparing", "queued", "running"]); // api §5.16, as Run detail has it

/** A run as a card, for the phone (board Proposal-Runs-A; UX-PAR-10): the state and duration,
 * the name, the pipeline, the bar, then the tasks and the state's line. The runs list gives its
 * box and its pin (UX-P3FU115B-06); Home gives neither. */
export function RunCard({ run, select, pin }: { run: Run; select?: ReactNode; pin?: ReactNode }) {
  const { units } = words(run.workflow.engine);
  const line = stateLine(run);
  return (
    <li className="sp-run-card" data-rail="" data-tone={tone(run.state)}>
      {select}
      <span className="sp-run-card-body">
        <span className="sp-run-card-top">
          <StateTag run={run} />
          <span>{duration(run.started_at, run.ended_at)}</span>
        </span>
        {pin ? <RunName run={run} /> : <RunLink run={run} />}
        <PipelineLine run={run} />
        {(run.target || fromTerminal(run)) && (
          <span className="sp-run-card-line">
            <TargetTail target={run.target} />
            {fromTerminal(run) && <Tag icon="terminal">From a terminal</Tag>}
          </span>
        )}
        <TaskBar run={run} />
        <span className={run.state === "failed" ? "sp-bad-inline" : undefined}>
          {tasksText(run)} {units}
          {knownSoFar(run) && " known so far"}
          {line && ` · ${line}`}
        </span>
        {(hasTrail(run, "from") || hasTrail(run, "to")) && (
          <span className="sp-run-card-trail">
            {hasTrail(run, "from") && <TrailCell run={run} end="from" />}
            {hasTrail(run, "to") && <TrailCell run={run} end="to" />}
          </span>
        )}
      </span>
      {pin}
    </li>
  );
}

/** The 0.0.1 columns (ui-spec §4.3) after the select box. Run, State, Started and Duration sort
 * on the server (`colId` is the `sort=` key): the grid keeps the API's order (`comparator` 0) and
 * filters nothing. The state rail is the row's left edge, in its tone. */
const serverOrder = () => 0;
/** A narrow column of one control: the pin, a row action. */
const ONE_CONTROL = { flex: 0, width: 36, minWidth: 36, suppressMovable: true, cellClass: "sp-tight-cell", headerClass: "sp-tight-cell sp-head-sr" };
const COLUMNS: ColDef<Run>[] = [
  {
    colId: "select",
    headerName: "",
    suppressMovable: true,
    lockPosition: "left",
    flex: 0,
    width: 40,
    minWidth: 40,
    headerComponent: SelectAll,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <SelectBox run={run} />,
  },
  { ...ONE_CONTROL, width: 36, minWidth: 36, colId: "pin", headerName: "Pinned", lockPosition: "left", cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <PinButton run={run} /> },
  {
    headerName: "Run",
    colId: "name",
    flex: 1,
    minWidth: 226,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && (
      <span className="sp-two sp-run-cell">
        <RunName run={run} />
        <span className="sp-run-sub">
          <span className="sp-id">{shortId(run.id)}</span>
          {fromTerminal(run) && <Tag icon="terminal">From a terminal</Tag>}
        </span>
      </span>
    ),
  },
  {
    headerName: "Pipeline",
    colId: "workflow",
    flex: 1,
    minWidth: 220,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <WorkflowCell run={run} />,
  },
  {
    headerName: "State",
    colId: "state",
    flex: 0,
    width: 138,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <StateCell run={run} />,
  },
  {
    headerName: "Data from",
    colId: "data_from",
    flex: 0,
    width: 150,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <TrailCell run={run} end="from" />,
  },
  {
    headerName: "Results in",
    colId: "results_in",
    flex: 0,
    width: 150,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <TrailCell run={run} end="to" />,
  },
  {
    headerName: "Tasks",
    colId: "progress",
    flex: 0,
    width: 184,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <TasksCell run={run} />,
  },
  { headerName: "Where", colId: "where", flex: 0, width: 122, cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <Where run={run} /> },
  // Duration reads left, as board Proposal-Runs-A draws it
  { headerName: "Started", colId: "started_at", flex: 0, width: 110, cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <span style={{ whiteSpace: "nowrap" }}><Started run={run} dateOnly /></span> },
  {
    headerName: "Duration",
    colId: "duration",
    flex: 0,
    width: 104,
    valueGetter: ({ data: run }) => (run ? duration(run.started_at, run.ended_at) : ""),
  },
  { ...ONE_CONTROL, width: 38, minWidth: 38, colId: "act_main", headerName: "Open or copy", lockPosition: "right", cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <RunAction run={run} slot="main" /> },
  { ...ONE_CONTROL, width: 42, minWidth: 42, colId: "act_end", headerName: "Cancel or delete", lockPosition: "right", cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <RunAction run={run} slot="end" /> },
];
/** The columns that are always there and keep their place, at the start and at the end. */
const FIXED_START = ["select", "pin"];
const FIXED_END = ["act_main", "act_end"];
const isFixed = (id = "") => FIXED_START.includes(id) || FIXED_END.includes(id);

/** One height for every row of the list (#353, board Proposal-RunsList-A): two lines, 20 and 18 px,
 * in 60 px, whatever the names. */
export const ROW_HEIGHT = 60;
/** The compact density's row height: each cell on one line (runs-table.css). */
export const ROW_HEIGHT_COMPACT = 40;

/** The columns the picker lists, in their default order; the Run column cannot be hidden. The choice
 * is remembered in this browser, as the other tables' are (useTableColumns). */
type RunColumn = "name" | "state" | "workflow" | "data_from" | "results_in" | "progress" | "where" | "started_at" | "duration";
const PICKER: PickerColumn<RunColumn>[] = [
  { key: "name", label: "Run", alwaysVisible: true },
  { key: "workflow", label: "Pipeline" },
  { key: "state", label: "State" },
  { key: "progress", label: "Tasks" },
  { key: "started_at", label: "Started" },
  { key: "duration", label: "Duration" },
  // drawn only when a run on the page has one (`trail`)
  { key: "data_from", label: "Data from" },
  { key: "results_in", label: "Results in" },
  // one value for most rows: a click away, in the table's menu
  { key: "where", label: "Where", defaultVisible: false },
];
const COLUMNS_KEY = "spectio.runs.columns.v2";
const ORDER_KEY = "spectio.runs.columnOrder.v2";
const DENSITY_KEY = "spectio.runs.tableDensity.v1";
const DEFAULT_DENSITY: TableDensity = "cozy";

const SORTABLE = new Set(["name", "state", "started_at", "duration"]);

/** AG Grid keeps Tab and Enter for its cells, so a cell's controls are not tab stops: Enter on the
 * Run cell follows its link, Enter or Space on a pin or action cell presses it, Space on a Select
 * cell ticks its box
 * (ui-spec §4.13). A key on the control itself is the control's own. */
const onCellKey = (e: CellKeyDownEvent<Run> | FullWidthCellKeyDownEvent<Run>) => {
  const key = e.event as KeyboardEvent | null | undefined;
  const cell = key?.target as HTMLElement | undefined;
  if (!key || !cell || cell.getAttribute("role") !== "gridcell" || !("colDef" in e)) return;
  const keys: Record<string, Record<string, string>> = {
    name: { Enter: "a.sp-run-link" },
    pin: { Enter: "button.sp-pin", " ": "button.sp-pin" },
    act_main: { Enter: "a, button", " ": "a, button" },
    act_end: { Enter: "button", " ": "button" },
    select: { " ": "input.sp-row-check" },
    data_from: { Enter: "a" },
    results_in: { Enter: "a" },
  };
  const target = keys[e.colDef.colId ?? ""]?.[key.key];
  if (!target) return;
  key.preventDefault();
  cell.querySelector<HTMLElement>(target)?.click();
};

const PAGE_SIZES = [25, 50, 100, 200]; // the server answers 200 at most
const DEFAULT_PAGE_SIZE = 50;
const PAGE_SIZE_KEY = "spectio.runs.pageSize.v1";

/** A choice this browser keeps; `null` when there is none or the storage is blocked. */
function kept(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function keep(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}

/** One page of the list, and how many runs the filters keep. */
type List = { rows: Run[]; total: number };

/** A count as the filter shows it: "12.4k" above 999; its accessible name keeps the number. */
const shortCount = (n: number) => (n > 999 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n));

const count = (summary: Summary | null, states: string[] | null) =>
  (summary?.groups ?? [])
    .filter((g) => states === null || states.includes(g.key))
    .reduce((sum, g) => sum + g.count, 0);

/** The "Launch a workflow" empty state (ui-spec §11): says why, and the next step. */
export function NoRuns() {
  return (
    <div className="sp-runs-empty">
      <IconChip icon="runs" size="lg" section="runs" />
      <p className="sp-runs-empty-title">No runs yet.</p>
      <p>A run appears here as soon as it starts, from this page, the API or a terminal.</p>
      <Button component={Link} to="/launch">
        Launch a workflow
      </Button>
    </div>
  );
}

/** The runs list (ui-spec §4.3): filters and search asked of the server and kept in the URL, pages,
 * refreshed from the stream. */
export function RunsPage() {
  const search = runsSearch(useSearch({ from: "/runs" })); // the root route passes unknown values through
  const navigate = useNavigate({ from: "/runs" });
  const filter = Math.max(0, FILTERS.findIndex((f) => f.key === search.state));
  const q = search.q ?? "";
  const sort = search.sort;
  const page = search.page ?? 1;
  const values: RunsFilterValues = Object.fromEntries(FILTER_KEYS.filter((k) => search[k]).map((k) => [k, search[k]]));
  const filterKey = JSON.stringify(values);
  // Each change keeps the other params, but the page: another list starts at its first page. The
  // name filter lands 250 ms after typing, a click may come between.
  const setSearch = (change: RunsSearch) =>
    navigate({ search: (prev) => runsSearch({ ...prev, page: undefined, ...change }), replace: true });
  const setFilter = (key: string) => {
    setSaid([]);
    setSearch({ state: FILTERS.find((f) => f.key === key)?.states ? key : undefined });
  };
  const server = useServer();
  const phone = usePhone();
  // UX-G3a-05: Started drops below 1100 px. Below the columns' minimum widths (#353) the grid scrolls sideways.
  const narrow = useMediaQuery("(max-width: 1099.98px)") ?? false;
  const columnState = useTableColumns<RunColumn>(COLUMNS_KEY, PICKER);
  const [order, setOrder] = useColumnOrder(ORDER_KEY);
  const [density, setDensity] = useState<TableDensity>(() => (kept(DENSITY_KEY) === "compact" ? "compact" : DEFAULT_DENSITY));
  const changeDensity = (next: TableDensity) => {
    setDensity(next);
    keep(DENSITY_KEY, next);
  };
  const [size, setSize] = useState(() => PAGE_SIZES.find((n) => String(n) === kept(PAGE_SIZE_KEY)) ?? DEFAULT_PAGE_SIZE);
  const changeSize = (next: number) => {
    setSize(next);
    keep(PAGE_SIZE_KEY, String(next));
    // the first run shown stays on screen
    goTo(Math.floor(((page - 1) * size) / next) + 1);
  };
  const [typed, setTyped] = useState(q);
  // The q this page last wrote: a q from elsewhere (a link that drops it) re-seeds the box, while
  // the page's own write never trims what the user is still typing (CR-P3PARA-09).
  const written = useRef(q);
  const [list, setList] = useState<List | null>(null);
  // the runs by state under the search and the filters, for the state buttons
  const [matching, setMatching] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const states = FILTERS[filter].states?.join(",");
  // back on the list as it was left: the same selection and place (runsPlace.ts)
  const placeKey = JSON.stringify([states, q, filterKey, sort, page, size]);
  const searchText = JSON.stringify(search);
  const left = useRef(readRunsPlace());
  const back = useRef(!!left.current && JSON.stringify(runsSearch(left.current.search as Record<string, unknown>)) === searchText);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(back.current ? left.current?.selected : []));
  const scrolled = useRef(back.current ? (left.current?.scroll ?? 0) : 0);
  // the filters' sheet: under its button, or from the bottom on the phone
  const [filtersShown, setFiltersShown] = useState(false);
  // the row whose Cancel or Delete was pressed, and the button that gets the focus back
  const [cancelling, setCancelling] = useState<Run | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState<Run | null>(null);
  const [removing, setRemoving] = useState(false);
  const opener = useRef<HTMLElement | null>(null);
  // what the last delete or pin said, focused after a delete: Delete… has gone with the selection
  const arrived = useRouterState({ select: (s) => s.location.state?.said });
  const [said, setSaid] = useState<string[]>(arrived ?? []);
  const saidLine = useRef<HTMLDivElement>(null);
  // the run whose pin was just pressed, and what it asked for: focus follows its row (FU-P3-116)
  const pinning = useRef<{ id: string; pinned: boolean } | null>(null);
  // a delete on Run detail lands here: focus its lines, as after a delete from the table
  useEffect(() => {
    if (arrived?.length) saidLine.current?.focus();
  }, [arrived]);
  const shownKey = useRef(placeKey);
  useEffect(() => {
    if (shownKey.current === placeKey) return; // the first view keeps the selection it came back to
    shownKey.current = placeKey;
    setSelected(new Set());
  }, [placeKey]);
  const place = useRef({ search, selected: [...selected], scroll: 0 });
  useEffect(() => {
    place.current = { search: JSON.parse(searchText) as RunsSearch, selected: [...selected], scroll: scrolled.current };
    keepRunsPlace(place.current);
  }, [searchText, selected]);
  // the chosen item stays in view where the control scrolls sideways (the phone, ui-spec §12.6)
  useEffect(() => {
    document.querySelector(".sp-runs .sp-seg input:checked")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [filter]);

  useEffect(() => {
    document.title = "Runs · Spectio";
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (typed.trim() === q) return; // nothing new: the page of the URL stays
      written.current = typed.trim();
      setSearch({ q: written.current });
    }, 250);
    return () => clearTimeout(timer);
  }, [typed]);
  useEffect(() => {
    if (q === written.current) return;
    written.current = q;
    setTyped(q);
  }, [q]);

  // A response is dropped once the filters change (the query's signal is aborted), and a first
  // page once a newer one was asked for: an older response can land last.
  const query = useRef(new AbortController());
  const loads = useRef(0);
  const load = useCallback(
    (since = 0) => {
      const { signal } = query.current;
      const mine = ++loads.current;
      const stale = () => signal.aborted || mine !== loads.current;
      const filters = { q, ...serverFilters(JSON.parse(filterKey) as RunsFilterValues) };
      const offset = (page - 1) * size;
      Promise.all([
        listRuns({ state: states, sort, ...filters, limit: size, offset: offset || undefined }, signal),
        sharedSummary(since),
        q || filterKey !== "{}" ? runsSummary(filters, signal) : null,
      ])
        .then(([found, every, some]) => {
          if (stale()) return;
          const rows = found.items ?? [];
          const total = found.total ?? offset + rows.length;
          setMatching(some ?? every);
          setError(null);
          // runs were deleted, or a page typed in the URL is past the end: the last page
          if (!rows.length && page > 1) setSearch({ page: Math.max(1, Math.ceil(total / size)) });
          else setList({ rows, total });
        })
        .catch((e: Error) => stale() || setError(e.message));
    },
    [states, q, sort, filterKey, page, size],
  );
  useEffect(() => {
    const controller = new AbortController();
    query.current = controller;
    load();
    return () => controller.abort();
  }, [load]);
  useFrames((frame) => load(frame));

  const runs = list?.rows ?? null;
  const ready = runs !== null;
  // the scroll position comes back once the rows are drawn (the grid loads on first use), and is
  // given up when the reader scrolls first
  useEffect(() => {
    if (!ready) return;
    const box = scroller();
    const source = box === document.scrollingElement ? window : box;
    const target = scrolled.current;
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const until = Date.now() + 2000;
    const settle = () => {
      box.scrollTop = target;
      if (box.scrollTop < target - 1 && Date.now() < until) frame = requestAnimationFrame(settle);
      else frame = 0;
    };
    if (target > 0) settle();
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
    };
    const moved = () => {
      if (frame) return;
      scrolled.current = box.scrollTop;
      clearTimeout(timer);
      timer = setTimeout(() => keepRunsPlace({ ...place.current, scroll: scrolled.current }), 150);
    };
    source.addEventListener("scroll", moved, { passive: true });
    source.addEventListener("wheel", stop, { passive: true });
    source.addEventListener("touchstart", stop, { passive: true });
    return () => {
      stop();
      clearTimeout(timer);
      source.removeEventListener("scroll", moved);
      source.removeEventListener("wheel", stop);
      source.removeEventListener("touchstart", stop);
      keepRunsPlace({ ...place.current, scroll: scrolled.current });
    };
  }, [ready]);
  const pages = Math.max(1, Math.ceil((list?.total ?? 0) / size));
  const top = useRef<HTMLDivElement>(null);
  /** Another page, its first row in view. */
  const goTo = (to: number) => {
    setSaid([]);
    setSearch({ page: to });
    if ((top.current?.getBoundingClientRect().top ?? 0) < 0) top.current?.scrollIntoView?.({ block: "start" });
  };

  const chosen = (runs ?? []).filter((r) => selected.has(r.id)); // a row that left the page is not acted on
  const live = chosen.filter((r) => !isTerminal(r.state)).length;
  const why = live
    ? `${plural(live, "selected run has", "selected runs have")} not ended: cancel ${live === 1 ? "it" : "them"} first`
    : chosen.length > 200
      ? "At most 200 runs at once: clear some first"
      : null;
  const rows = {
    selected,
    ids: (runs ?? []).map((r) => r.id),
    toggle: (ids: string[], on: boolean) => {
      setSaid([]); // what the last delete or pin said goes with the next action (UX-P3FU115B-11)
      setSelected((was) => {
        const now = new Set(was);
        for (const id of ids) on ? now.add(id) : now.delete(id);
        return now;
      });
    },
    cancel: (run: Run) => {
      setSaid([]);
      setCancelling(run);
      setAsking(true);
    },
    remove: (run: Run) => {
      setSaid([]);
      opener.current = document.activeElement as HTMLElement | null;
      setDeleting(run);
      setRemoving(true);
    },
    pin: (run: Run) => {
      // a phone card keeps its key, so its pin keeps the focus: only the grid's row needs to be followed
      pinning.current = phone ? null : { id: run.id, pinned: !run.pinned };
      setPinned(run.id, !run.pinned)
        .then(() => {
          setSaid([]);
          load(nextSeq());
        })
        .catch((e: Error) => {
          pinning.current = null;
          setSaid([`${runName(run)} was not pinned: ${e.message}`]);
        });
    },
  };
  /** Once the pinned run's row has moved and shows its new state, focus goes to its Pin button,
   * not to the cell now at its old row index; the grid's focused cell follows the focus. */
  const onRowData = () =>
    setTimeout(() => {
      const want = pinning.current;
      const button = want && document.querySelector<HTMLElement>(`.ag-row[row-id="${CSS.escape(want.id)}"] button.sp-pin`);
      if (!want) return;
      // on the phone, or once the run left the filtered list, there is no button to wait for
      // (CR-P3FU116-03): stop waiting, so a later update takes no focus
      if (!button) {
        pinning.current = null;
        return;
      }
      if ((button.getAttribute("aria-pressed") === "true") !== want.pinned) return;
      pinning.current = null;
      button.focus();
    });
  const confirmCancel = () => {
    const run = cancelling!;
    setAsking(false);
    cancelRun(run.id)
      .then(() => {
        setSaid([`Cancelling ${runName(run)}`]);
        load(nextSeq());
        // the Cancel button goes once the run is cancelling
        setTimeout(() => saidLine.current?.focus());
      })
      .catch((e: Error) => setSaid([`${runName(run)} was not cancelled: ${e.message}`]));
  };
  const copyLink = () =>
    copyText(window.location.href)
      .then(() => setSaid(["Copied the link to this list"]))
      .catch(() => setSaid(["Could not copy the link: the browser gave no clipboard"]));
  const clearFilters = () => {
    setTyped("");
    written.current = "";
    navigate({ search: (prev) => runsSearch({ sort: prev.sort }), replace: true });
  };
  const deleted = (lines: string[], ids: string[]) => {
    const gone = new Set(ids);
    setList((l) => l && { rows: l.rows.filter((r) => !gone.has(r.id)), total: l.total - gone.size });
    setSelected(new Set());
    setSaid(lines);
    load(nextSeq());
    setTimeout(() => saidLine.current?.focus());
  };
  const onSort = (e: SortChangedEvent<Run>) => {
    if (e.source !== "uiColumnSorted") return;
    setSaid([]);
    const col = e.columns?.find((c) => c.getSort());
    setSearch({ sort: col ? `${col.getSort() === "desc" ? "-" : ""}${col.getColId()}`  as RunsSort : undefined });
  };
  // each end of the data trail once a shown run has it (api §7)
  const trail: Record<string, boolean> = {
    data_from: !!list?.rows.some((r) => hasTrail(r, "from")),
    results_in: !!list?.rows.some((r) => hasTrail(r, "to")),
  };
  const shown = COLUMNS.filter(
    (c) => isFixed(c.colId) || (columnState.isVisible(c.colId as RunColumn) && !(narrow && c.colId === "started_at") && trail[c.colId ?? ""] !== false),
  )
    .map(
      (c): ColDef<Run> =>
        c.colId && SORTABLE.has(c.colId)
          ? { ...c, sortable: true, unSortIcon: true, comparator: serverOrder, sortingOrder: ["asc", "desc", null], sort: sort === c.colId ? "asc" : sort === `-${c.colId}` ? "desc" : null }
          : c,
    );
  // the Select box, the pin and the actions keep their place; the others are in the order the user
  // dragged them to
  const columns = [
    ...shown.filter((c) => FIXED_START.includes(c.colId ?? "")),
    ...inOrder(shown.filter((c) => !isFixed(c.colId)), order, (c) => c.colId ?? ""),
    ...shown.filter((c) => FIXED_END.includes(c.colId ?? "")),
  ];
  /** A header dropped in a new place: the displayed order is kept, the hidden columns after it. */
  const onColumnMoved = (e: ColumnMovedEvent<Run>) => {
    if (!e.finished || e.source !== "uiColumnMoved") return;
    const ids = e.api.getAllDisplayedColumns().map((c) => c.getColId()).filter((id) => !isFixed(id));
    setOrder([...ids, ...order.filter((id) => !ids.includes(id))]);
  };

  const filtered = filter !== 0 || q !== "" || filterKey !== "{}";
  const nothing = runs?.length === 0;
  const firstUse = nothing && !filtered;
  // only the Scope filter is on, and it finds no single-step run (ui-spec §4.15)
  const noStep = nothing && values.target !== undefined && values.target !== "none" && FILTER_KEYS.every((k) => k === "target" || !values[k]) && filter === 0 && q === "";
  const changeFilters = (change: RunsFilterValues) => {
    setSaid([]);
    setSearch(change);
  };
  const first = (page - 1) * size + 1;
  return (
    <div className="sp-runs sp-runs-list" data-density={density}>
      <PageHead
        section="runs"
        title="Runs"
        phonePrimary="none"
        sub={
          <>
            <LiveStatus />
          </>
        }
        primary={
          <Button component={Link} to="/launch">
            Launch a workflow
          </Button>
        }
      />

      <div ref={saidLine} tabIndex={-1} role="status" className="sp-said">
        {said.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      <div ref={top} className="sp-runs-panel">
        {!firstUse && chosen.length === 0 && (
          <div className="sp-runs-bar" role="group" aria-label="Filter runs">
            <ToolbarSearch
              label="Search a run or a pipeline"
              value={typed}
              onChange={(value) => {
                setSaid([]);
                setTyped(value);
              }}
            />
            {/* One item per state, its count muted; the count is part of the item's name (#161). */}
            <SegmentedControl
              className="sp-seg"
              size="sm"
              aria-label="Show runs"
              value={FILTERS[filter].key}
              onChange={setFilter}
              data={FILTERS.map((f) => ({
                value: f.key,
                label: (
                  <>
                    {/* One name with a separator ("Failed, 5"): spans would join it as "Failed5". */}
                    <span className="sp-segment" aria-hidden="true">
                      {f.label}
                      <span className="sp-seg-count">{shortCount(count(matching, f.states))}</span>
                    </span>
                    <VisuallyHidden>{`${f.label}, ${count(matching, f.states)}`}</VisuallyHidden>
                  </>
                ),
              }))}
            />
            <RunsFilterMenu
              values={values}
              state={states}
              q={q}
              onChange={changeFilters}
              matching={list ? (list.total === 1 ? "1 run matches" : `${list.total} runs match`) : "Counting…"}
              phone={phone}
              opened={filtersShown}
              onOpened={setFiltersShown}
            />
            {!phone && (
              <div className="sp-runs-view">
                <TableDisplayMenu columns={columnState} density={density} defaultDensity={DEFAULT_DENSITY} onDensityChange={changeDensity} />
                <Tooltip label="Copy link to this list" events={{ hover: true, focus: true, touch: true }}>
                  <ActionIcon variant="default" size="lg" aria-label="Copy link to this list" onClick={copyLink}>
                    <Icon name="link" />
                  </ActionIcon>
                </Tooltip>
              </div>
            )}
          </div>
        )}
        {/* the selection's bar takes the toolbar's place, so that no row moves */}
        {chosen.length > 0 && (
          <div className="sp-runs-bar sp-runs-picked" role="group" aria-label="Selected runs">
            <strong>{chosen.length} selected</strong>
            <Button variant="subtle" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
            <DeleteRuns runs={chosen} why={why} onDeleted={deleted} />
          </div>
        )}
        <FilterChips values={values} onChange={changeFilters} />
        {error && <ErrorPanel onRetry={() => load()}>The runs could not be read: {error}</ErrorPanel>}
        {runs === null && !error && <SkeletonRows rows={5} label="Loading the runs…" />}
        {firstUse && <NoRuns />}
        {noStep && (
          <div className="sp-runs-empty">
            <p className="sp-runs-empty-title">No run targets one step</p>
            <p>Runs of one Nextflow module or one Snakemake rule appear here.</p>
            <div className="sp-actions">
              <Button variant="default" onClick={() => setSearch({ target: undefined })}>
                Any scope
              </Button>
              {server?.features?.single_target && (
                <Button component={Link} to="/launch">
                  Launch one step
                </Button>
              )}
            </div>
          </div>
        )}
        {nothing && !firstUse && !noStep && (
          <div className="sp-runs-empty">
            <p className="sp-runs-empty-title">No run matches these filters.</p>
            <Button variant="default" onClick={clearFilters}>
              Clear the filters
            </Button>
          </div>
        )}
          <Rows.Provider value={rows}>
            <div className="sp-runs-rows" data-stale={!!error || undefined}>
              {!!runs?.length && phone && (
                <ul className="sp-run-cards" aria-label="Runs">
                  {runs.map((run) => (
                    <RunCard key={run.id} run={run} select={<SelectBox run={run} />} pin={<PinButton run={run} />} />
                  ))}
                </ul>
              )}
              {/* AG Grid is its own chunk, loaded with the desktop list; the phone keeps its cards (ui-spec §4.13) */}
              {!!runs?.length && !phone && (
                <LazyGrid<Run>
                  loadingLine="Loading the runs…"
                  label="Runs"
                  className="sp-grid-runs"
                  rowData={runs}
                  columnDefs={columns}
                  rowHeight={density === "compact" ? ROW_HEIGHT_COMPACT : ROW_HEIGHT}
                  headerHeight={40}
                  suppressMovableColumns={false}
                  onColumnMoved={onColumnMoved}
                  defaultColDef={{ sortable: false, suppressHeaderMenuButton: true }}
                  getRowId={({ data }) => data.id}
                  domLayout="autoHeight"
                  onCellKeyDown={onCellKey}
                  onSortChanged={onSort}
                  onRowDataUpdated={onRowData}
                />
              )}
            </div>
          </Rows.Provider>
        {!!runs?.length && (
          <div className="sp-runs-foot">
            <p className="sp-foot-line">
              {list!.total > runs.length ? `${first}–${first + runs.length - 1} of ${plural(list!.total, "run", "runs")}` : plural(runs.length, "run", "runs")} ·{" "}
              {runs.some((r) => r.pinned) && "pinned first, then "}
              {(sort && SORTS[sort]) ?? "newest first"}
            </p>
            {list!.total > PAGE_SIZES[0] && (
              <div className="sp-runs-pager">
                <label className="sp-runs-size">
                  Runs per page
                  <NativeSelect size="xs" value={String(size)} onChange={(e) => changeSize(Number(e.currentTarget.value))} data={PAGE_SIZES.map(String)} />
                </label>
                {pages > 1 && (
                  <Pagination
                    component="nav"
                    aria-label="Pages of runs"
                    size={phone ? "lg" : "sm"}
                    siblings={phone ? 0 : 1}
                    value={page}
                    total={pages}
                    onChange={goTo}
                    getItemProps={(n) => ({ "aria-label": `Page ${n}` })}
                    getControlProps={(control) => ({ "aria-label": control === "next" ? "Next page" : "Previous page" })}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {phone && (
        <Drawer opened={filtersShown} onClose={() => setFiltersShown(false)} position="bottom" title="Filters" returnFocus closeButtonProps={{ "aria-label": "Close the filters" }} classNames={{ content: "sp-bottom-sheet sp-runs-sheet", title: "sp-sheet-title" }}>
          <RunsFilterFields values={values} state={states} q={q} onChange={changeFilters} />
          <NativeSelect
            label="Sort"
            value={sort ?? ""}
            onChange={(e) => setSearch({ sort: (e.currentTarget.value || undefined) as RunsSort | undefined })}
            data={[{ value: "", label: "Newest first" }, ...Object.entries(SORTS).map(([value, label]) => ({ value, label: label[0].toUpperCase() + label.slice(1) }))]}
          />
          <div className="sp-dialog-foot">
            <Button variant="default" onClick={clearFilters}>
              Clear
            </Button>
            <Button variant="filled" onClick={() => setFiltersShown(false)}>{list ? `Show ${plural(list.total, "run", "runs")}` : "Show the runs"}</Button>
          </div>
        </Drawer>
      )}
      {cancelling && <CancelDialog run={cancelling} server={server} opened={asking} onClose={() => setAsking(false)} onConfirm={confirmCancel} />}
      {deleting && (
        <DeleteRuns
          key={deleting.id}
          runs={[deleting]}
          why={null}
          opened={removing}
          onClose={() => {
            setRemoving(false);
            setTimeout(() => opener.current?.isConnected && opener.current.focus());
          }}
          onDeleted={deleted}
        />
      )}
    </div>
  );
}
