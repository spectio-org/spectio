import { ActionIcon, Button, Drawer, NativeSelect, SegmentedControl, Tooltip, VisuallyHidden } from "@mantine/core";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { useMediaQuery } from "@mantine/hooks";
import type { CellKeyDownEvent, ColDef, ColumnMovedEvent, FullWidthCellKeyDownEvent, IFloatingFilterParams, SortChangedEvent } from "ag-grid-community";
import { type ReactNode, createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from "react";
import { type Page, type Run, type RunsSort, type Summary, cancelRun, listRuns, setPinned } from "../api";
import { type IconName, Icon } from "../icons";
import { LiveStatus, nextSeq, useFrames } from "../live";
import { sharedSummary } from "../shared";
import { useServer } from "../server";
import { TargetTail, targetText } from "./target";
import { usePhone } from "../shell/layout";
import { Ago } from "../shell/Ago";
import { PageHead } from "../shell/PageHead";
import { Toolbar, ToolbarSearch } from "../shell/Toolbar";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { IconChip, RowActions, Tag, type TagTone } from "../shell/ui";
import { PipelineMark } from "../shell/EngineMark";
import "../shell/table/table.css";
import "./runs-table.css";
import { ColumnFilterField, type FilterKind, type FilterOption, FilterToggle, matchesFilter } from "../shell/table/ColumnFilters";
import { TableDisplayMenu, type TableDensity } from "../shell/table/TableDisplayMenu";
import { type ColumnDef as PickerColumn, useTableColumns } from "../shell/table/useTableColumns";
import { TrailCell, hasTrail } from "./DataTrail";
import { DeleteRuns } from "./DeleteRuns";
import { LazyGrid } from "./LazyGrid";
import { inOrder, useColumnOrder } from "./useColumnOrder";
import { RunLink, TONE_ICONS, failureText, progressText, runName, stateContext, tasksText } from "./RunState";
import { type Tone, ACTIVE, classWord, duration, isTerminal, plural, runWord, shortId, tone, words } from "./stateWord";
import { CancelDialog } from "./RunDetailPage";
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

/** The Scope filter (ui-spec §4.15): every run, the runs that target one module or rule, or the
 * whole-pipeline runs; `key` is the `?target=` of the URL and of `GET /runs` (api §5.10). The first
 * item has no key ("Any scope"), so its control value is "all". */
const TARGETS: { key?: "any" | "none"; label: string; icon: IconName }[] = [
  { label: "Any scope", icon: "list" },
  { key: "none", label: "Pipelines", icon: "pipeline" },
  { key: "any", label: "Single steps", icon: "step" },
];

type RunsSearch = { state?: string; q?: string; sort?: RunsSort; target?: "any" | "none" };

/** The `/runs` search params: a known filter key, or none, the name filter and the sort when set,
 * and the target filter when not all runs. */
export function runsSearch(search: Record<string, unknown>): RunsSearch {
  const { state, q, sort, target } = search;
  return {
    ...(typeof state === "string" && FILTERS.some((f) => f.key === state && f.key !== "all") ? { state } : {}),
    ...(typeof q === "string" && q !== "" ? { q } : {}),
    ...(typeof sort === "string" && Object.hasOwn(SORTS, sort) ? { sort: sort as RunsSort } : {}),
    ...(target === "any" || target === "none" ? { target } : {}),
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

/** The bar in the run's state colour; a failed run's finished part is grey and its failed part
 * red. Decoration: the text beside it says the values. */
function TaskBar({ run }: { run: Run }) {
  const { done, total, failed, lower_bound: lower } = run.summary.tasks;
  const share = (n: number) => `${total ? Math.round((n / total) * 100) : 0}%`;
  return (
    <span className="sp-bar" data-full={total > 0 && done === total && !lower} data-lower={lower || undefined} aria-hidden="true">
      <span style={{ width: share(done) }} />
      {failed > 0 && <span className="sp-bar-failed" style={{ width: share(failed) }} />}
    </span>
  );
}

/** "24 / 32 jobs" (the list holds both engines, so the unit is inline; "—" with no total), then
 * the failed count in red and, while a Nextflow run runs, "known so far"; under them the bar. */
function TasksCell({ run }: { run: Run }) {
  const t = run.summary.tasks;
  return (
    <span className="sp-prog-cell" data-empty={!t.total || undefined} data-tone={tone(run.state)}>
      <span className="sp-prog-text">
        <span className="sp-done" data-empty={!t.total || undefined}>
          <b>{progressText(t.done, t.total, t.lower_bound)}</b>
          {t.total ? ` ${words(run.workflow.engine).units}` : ""}
        </span>
        {t.failed > 0 && <span className="sp-bad-inline">{t.failed} failed</span>}
        {knownSoFar(run) && <span className="sp-prog-note">known so far</span>}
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
  if (run.state === "succeeded") return "completed";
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
          {version}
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

/** The Pipeline cell: the pipeline on one line, the module or rule and a changed checksum as Tags
 * under it. `whatRan` is its tooltip (#353). */
const WorkflowCell = ({ run }: { run: Run }) => (
  <CellTip label={whatRan(run)} className="sp-what-ran">
    <PipelineLine run={run} />
    {run.target && (
      <span className="sp-what-ran-tail">
        <TargetTail target={run.target} compact />
      </span>
    )}
  </CellTip>
);

const StateCell = ({ run }: { run: Run }) => {
  const line = stateLine(run, false);
  return (
    <span className="sp-two">
      <span>
        <StateTag run={run} />
      </span>
      {line && (
        <CellTip label={line} className={run.state === "failed" ? "sp-one sp-state-line sp-bad-inline" : "sp-one sp-state-line"}>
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

/** How long ago a run started, in the buckets the Started filter offers. */
const STARTED_BUCKETS: FilterOption[] = [
  { value: "hour", label: "Last hour" },
  { value: "day", label: "Last 24 hours" },
  { value: "week", label: "Last 7 days" },
  { value: "older", label: "Older" },
];
const startedBucket = (run: Run, now = Date.now()): string => {
  const age = now - Date.parse(run.started_at ?? run.created_at);
  return age <= 3600_000 ? "hour" : age <= 24 * 3600_000 ? "day" : age <= 7 * 24 * 3600_000 ? "week" : "older";
};

/** The columns that filter (the opt-in of AdminTable's column filters): a choice for state
 * and start, a search for the pipeline. The filters read the rows the page holds, not the server. */
const FILTERS_BY_COLUMN: Record<string, { kind: FilterKind; label: string; value: (run: Run) => string; options?: (runs: Run[]) => FilterOption[] }> = {
  state: {
    kind: "select",
    label: "State",
    value: (run) => run.state,
    options: (runs) => [...new Set(runs.map((r) => r.state))].sort().map((value) => ({ value, label: runWord(value as Run["state"]) })),
  },
  workflow: { kind: "text", label: "Pipeline", value: whatRan },
  started_at: { kind: "select", label: "Started", value: (run) => startedBucket(run), options: () => STARTED_BUCKETS },
};

/** The page's column filters, read by the grid's floating filters. */
const ColumnFilters = createContext<{ values: Record<string, string>; set: (colId: string, value: string) => void; runs: Run[] }>({ values: {}, set: () => {}, runs: [] });

/** One column's filter in the grid's filter row: AdminTable's field, kept in the page's state. */
const RunFilter = forwardRef(function RunFilter({ column }: IFloatingFilterParams, ref) {
  const { values, set, runs } = useContext(ColumnFilters);
  // the grid filters nothing: the page does, so the grid has no model to hand the field
  useImperativeHandle(ref, () => ({ onParentModelChanged: () => {} }));
  const colId = column.getColId();
  const spec = FILTERS_BY_COLUMN[colId];
  if (!spec) return null;
  return <ColumnFilterField column={spec.label} kind={spec.kind} value={values[colId] ?? ""} onChange={(value) => set(colId, value)} options={spec.options?.(runs)} />;
});

/** The 0.0.1 columns (ui-spec §4.3) after the select box. Run, State, Started and Duration sort
 * on the server (`colId` is the `sort=` key): the grid keeps the API's order (`comparator` 0) and
 * filters nothing on its own. The state rail is the row's left edge, in its tone. */
const keep = () => 0;
/** A narrow column of one control: the pin, a row action. */
const ONE_CONTROL = { flex: 0, width: 40, minWidth: 40, suppressMovable: true, cellClass: "sp-tight-cell", headerClass: "sp-tight-cell sp-head-sr" };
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
    minWidth: 192,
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
    headerName: "State",
    colId: "state",
    flex: 0,
    width: 126,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <StateCell run={run} />,
  },
  {
    headerName: "Pipeline",
    colId: "workflow",
    flex: 3,
    minWidth: 228,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <WorkflowCell run={run} />,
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
    headerName: "Progress",
    colId: "progress",
    flex: 0,
    width: 116,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <TasksCell run={run} />,
  },
  { headerName: "Where", colId: "where", flex: 0, width: 122, cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <Where run={run} /> },
  // Duration reads left, as board Proposal-Runs-A draws it
  { headerName: "Started", colId: "started_at", flex: 0, width: 92, cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <span style={{ whiteSpace: "nowrap" }}><Started run={run} dateOnly /></span> },
  {
    headerName: "Duration",
    colId: "duration",
    flex: 0,
    width: 96,
    valueGetter: ({ data: run }) => (run ? duration(run.started_at, run.ended_at) : ""),
  },
  { ...ONE_CONTROL, width: 44, minWidth: 44, colId: "act_main", headerName: "Open or copy", lockPosition: "right", cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <RunAction run={run} slot="main" /> },
  { ...ONE_CONTROL, width: 44, minWidth: 44, colId: "act_end", headerName: "Cancel or delete", lockPosition: "right", cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <RunAction run={run} slot="end" /> },
];
/** The columns that are always there and keep their place, at the start and at the end. */
const FIXED_START = ["select", "pin"];
const FIXED_END = ["act_main", "act_end"];
const isFixed = (id = "") => FIXED_START.includes(id) || FIXED_END.includes(id);

/** One height for every row of the list (#353), the worst cell's: the Pipeline cell of a run with
 * a target, two lines of 24 px Tags with the xs spacing (4 px) between. The cell adds its padding,
 * 2 x 4 px, and AG Grid's 3 px of borders: 63. RunsPage.test.tsx holds this sum to the CSS. */
export const ROW_HEIGHT = 63;
/** The compact density's row height: each cell on one line (runs-table.css). */
export const ROW_HEIGHT_COMPACT = 40;
/** The column filters' row, under the header (a field of the xs size and its padding). */
const FILTER_ROW_HEIGHT = 48;

/** The columns the picker lists, in their default order; the Run column cannot be hidden. The choice
 * is remembered in this browser, as the other tables' are (useTableColumns). */
type RunColumn = "name" | "state" | "workflow" | "data_from" | "results_in" | "progress" | "where" | "started_at" | "duration";
const PICKER: PickerColumn<RunColumn>[] = [
  { key: "name", label: "Run", alwaysVisible: true },
  { key: "state", label: "State" },
  { key: "workflow", label: "Pipeline" },
  { key: "data_from", label: "Data from" },
  { key: "results_in", label: "Results in" },
  { key: "progress", label: "Progress" },
  { key: "where", label: "Where" },
  { key: "started_at", label: "Started" },
  { key: "duration", label: "Duration" },
];
const COLUMNS_KEY = "spectio.runs.columns.v1";
/** Each browser keeps the columns it shows, so a column added later would stay hidden: it is
 * offered once, then it is the reader's choice. */
const ADDED: [string, RunColumn[]][] = [
  ["spectio.runs.columns.trail.v1", ["data_from", "results_in"]],
  ["spectio.runs.columns.where.v1", ["where"]],
];
function offerAdded() {
  try {
    for (const [flag, added] of ADDED) {
      if (window.localStorage.getItem(flag)) continue;
      window.localStorage.setItem(flag, "1");
      const kept: unknown = JSON.parse(window.localStorage.getItem(COLUMNS_KEY) ?? "null");
      if (Array.isArray(kept)) window.localStorage.setItem(COLUMNS_KEY, JSON.stringify([...new Set([...kept, ...added])]));
    }
  } catch {
    // storage blocked or unreadable: the default columns, which have them
  }
}
const ORDER_KEY = "spectio.runs.columnOrder.v1";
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

const PAGE = 50;

type List = { rows: Run[]; next: string | null };

// The list's order (sort=-created_at): newest first, then by ID.
const older = (a: Run, b: Run) => a.created_at < b.created_at || (a.created_at === b.created_at && a.id < b.id);

/** A refresh on a stream frame: the fresh first page, then the rows "Load more" added past it
 * and their cursor. Newest first, those are the rows older than its last row. Under another sort a
 * row can move (an unpin, a run that ends), so every shown row the fresh page lacks is kept, in
 * its old place: Load more replaces it if its next page brings it again (CR-P3FU115B-02). */
function refresh(shown: List | null, page: Page<Run>, newest: boolean): List {
  const fresh = page.items ?? [];
  const last = fresh[fresh.length - 1];
  const ids = new Set(fresh.map((r) => r.id));
  const tail = shown && last && page.next ? shown.rows.filter((r) => !ids.has(r.id) && (!newest || older(r, last))) : [];
  return tail.length ? { rows: [...fresh, ...tail], next: shown!.next } : { rows: fresh, next: page.next ?? null };
}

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

/** The runs list (ui-spec §4.3, 0.0.1 columns): state and name filters, Load more, refreshed
 * from the stream. */
export function RunsPage() {
  const search = useSearch({ from: "/runs" });
  const navigate = useNavigate({ from: "/runs" });
  const filter = Math.max(0, FILTERS.findIndex((f) => f.key === search.state));
  const q = search.q ?? "";
  const sort = search.sort;
  const target = search.target;
  // Each change keeps the other param: the name filter lands 250 ms after typing, a click may come between.
  const setSearch = (change: RunsSearch) =>
    navigate({ search: (prev) => runsSearch({ ...prev, ...change }), replace: true });
  const setFilter = (key: string) => {
    setSaid([]);
    setSearch({ state: FILTERS.find((f) => f.key === key)?.states ? key : undefined });
  };
  const server = useServer();
  const phone = usePhone();
  // UX-G3a-05: Started drops below 1100 px. Below the columns' minimum widths (#353) the grid scrolls sideways.
  const narrow = useMediaQuery("(max-width: 1099.98px)") ?? false;
  useState(offerAdded); // before the saved columns are read
  const columnState = useTableColumns<RunColumn>(COLUMNS_KEY, PICKER);
  const [order, setOrder] = useColumnOrder(ORDER_KEY);
  const [density, setDensity] = useState<TableDensity>(() => {
    try {
      return window.localStorage.getItem(DENSITY_KEY) === "compact" ? "compact" : DEFAULT_DENSITY;
    } catch {
      return DEFAULT_DENSITY;
    }
  });
  const changeDensity = (next: TableDensity) => {
    setDensity(next);
    try {
      window.localStorage.setItem(DENSITY_KEY, next);
    } catch {
      // storage blocked: the density lasts for this page only
    }
  };
  const [typed, setTyped] = useState(q);
  // The q this page last wrote: a q from elsewhere (a link that drops it) re-seeds the box, while
  // the page's own write never trims what the user is still typing (CR-P3PARA-09).
  const written = useRef(q);
  const [list, setList] = useState<List | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const states = FILTERS[filter].states?.join(",");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // the column filters (AdminTable's funnel and filter row): a value per column, applied to the rows held
  const [filtersShown, setFiltersShown] = useState(false);
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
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
  useEffect(() => setSelected(new Set()), [states, q]);
  // the chosen item stays in view where the control scrolls sideways (the phone, ui-spec §12.6)
  useEffect(() => {
    document.querySelector(".sp-runs .sp-seg input:checked")?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [filter, target]);

  useEffect(() => {
    document.title = "Runs · Spectio";
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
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
    (merge = false, since = 0) => {
      const { signal } = query.current;
      const mine = ++loads.current;
      const stale = () => signal.aborted || mine !== loads.current;
      Promise.all([listRuns({ state: states, q, sort, target, limit: PAGE }, signal), sharedSummary(since)])
        .then(([page, sum]) => {
          if (stale()) return;
          setList((shown) => (merge ? refresh(shown, page, !sort) : { rows: page.items ?? [], next: page.next ?? null }));
          setSummary(sum);
          setError(null);
        })
        .catch((e: Error) => stale() || setError(e.message));
    },
    [states, q, sort, target],
  );
  useEffect(() => {
    const controller = new AbortController();
    query.current = controller;
    load();
    return () => controller.abort();
  }, [load]);
  useFrames((frame) => load(true, frame));

  const held = list?.rows ?? null;
  // only a visible column's filter applies, as in AdminTable
  const filterable = Object.keys(FILTERS_BY_COLUMN).filter((id) => columnState.isVisible(id as RunColumn) && !(narrow && id === "started_at"));
  const activeFilters = filterable.filter((id) => (columnFilters[id] ?? "") !== "");
  const runs = held && activeFilters.length ? held.filter((r) => activeFilters.every((id) => matchesFilter(FILTERS_BY_COLUMN[id].kind, FILTERS_BY_COLUMN[id].value(r), columnFilters[id]))) : held;
  const next = list?.next ?? null;
  const more = () => {
    const { signal } = query.current;
    listRuns({ state: states, q, sort, target, limit: PAGE, cursor: next }, signal)
      .then((page) => {
        if (signal.aborted) return;
        const items = page.items ?? [];
        const ids = new Set(items.map((r) => r.id));
        setList((shown) => ({ rows: [...(shown?.rows ?? []).filter((r) => !ids.has(r.id)), ...items], next: page.next ?? null }));
      })
      .catch((e: Error) => signal.aborted || setError(e.message));
  };

  const chosen = (runs ?? []).filter((r) => selected.has(r.id)); // a filtered-out row is not acted on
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
          load(true, nextSeq());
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
        load(true, nextSeq());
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
    setColumnFilters({});
    setSearch({ state: undefined, q: "", target: undefined });
  };
  const deleted = (lines: string[], ids: string[]) => {
    // a refresh keeps the rows Load more added that the first page lacks, as a deleted run is
    const gone = new Set(ids);
    setList((l) => l && { ...l, rows: l.rows.filter((r) => !gone.has(r.id)) });
    setSelected(new Set());
    setSaid(lines);
    load(true, nextSeq());
    setTimeout(() => saidLine.current?.focus());
  };
  const onSort = (e: SortChangedEvent<Run>) => {
    if (e.source !== "uiColumnSorted") return;
    setSaid([]);
    const col = e.columns?.find((c) => c.getSort());
    setSearch({ sort: col ? `${col.getSort() === "desc" ? "-" : ""}${col.getColId()}`  as RunsSort : undefined });
  };
  // The Scope buttons once single targets can exist here: the flag, or a run that has one
  // (a terminal run is captured whatever the flag says; api §5.10).
  const scoped = !!server?.features?.single_target || target !== undefined || !!list?.rows.some((r) => r.target);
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
          ? { ...c, sortable: true, unSortIcon: true, comparator: keep, sortingOrder: ["asc", "desc", null], sort: sort === c.colId ? "asc" : sort === `-${c.colId}` ? "desc" : null }
          : c,
    )
    // the filter row is the grid's floating filters, drawn by RunFilter; the grid itself filters nothing
    .map((c): ColDef<Run> => (c.colId && c.colId in FILTERS_BY_COLUMN ? { ...c, filter: true, floatingFilter: filtersShown, floatingFilterComponent: RunFilter, suppressFloatingFilterButton: true, suppressHeaderFilterButton: true } : c));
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

  const total = count(summary, null);
  const filtered = filter !== 0 || q !== "" || target !== undefined;
  // "of N" only while the filter's total is known from the summary (ui-spec §4.11), which counts
  // by state, not by target.
  const shownTotal = q === "" && !target && summary ? count(summary, FILTERS[filter].states) : null;
  const columnFiltered = activeFilters.length > 0;
  const nothing = runs?.length === 0;
  const firstUse = nothing && !filtered && !columnFiltered;
  // only the Scope filter is on, and it finds no single-step run (ui-spec §4.15)
  const noStep = nothing && target === "any" && filter === 0 && q === "" && !columnFiltered;
  const scopeControl = scoped && (
    <SegmentedControl
      className="sp-seg sp-scope-seg"
      size="sm"
      aria-label="Scope"
      value={target ?? "all"}
      onChange={(value) => setSearch({ target: value === "all" ? undefined : (value as "any" | "none") })}
      data={TARGETS.map((t) => ({
        value: t.key ?? "all",
        label: (
          <span className="sp-segment">
            <Icon name={t.icon} />
            {t.label}
          </span>
        ),
      }))}
    />
  );
  return (
    <div className="sp-runs sp-runs-list" data-density={density}>
      <PageHead
        section="runs"
        title="Runs"
        phonePrimary="none"
        sub={
          <>
            <span>
              {total} {total === 1 ? "run" : "runs"}
            </span>
            <span>{count(summary, ACTIVE)} active</span>
            <LiveStatus />
          </>
        }
        primary={
          <Button component={Link} to="/launch">
            Launch a workflow
          </Button>
        }
      />

      <Toolbar
        label="Filter runs"
        search={
          <ToolbarSearch
            label="Filter by run name"
            value={typed}
            onChange={(value) => {
              setSaid([]);
              setTyped(value);
            }}
          />
        }
        actions={
          <div className="sp-tray">
            <FilterToggle
              label="Filters"
              shown={filtersShown}
              active={columnFiltered || target !== undefined}
              onToggle={() => setFiltersShown((v) => !v)}
            />
            {!phone && (
              <ActionIcon variant="default" size="lg" aria-label="Copy link to this list" onClick={copyLink}>
                <Icon name="link" />
              </ActionIcon>
            )}
          </div>
        }
      />

      <div ref={saidLine} tabIndex={-1} role="status" className="sp-said">
        {said.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>

      <div className="sp-runs-panel">
        {!firstUse && (
          <div className="sp-runs-ptop">
            {/* One item per filter, its icon and its count muted (#161, inbox Thomas); the count is
                part of the item's name. */}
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
                      <Icon name={f.icon} />
                      {f.label}
                      <span className="sp-seg-count">{shortCount(count(summary, f.states))}</span>
                    </span>
                    <VisuallyHidden>{`${f.label}, ${count(summary, f.states)}`}</VisuallyHidden>
                  </>
                ),
              }))}
            />
            {!phone && <TableDisplayMenu columns={columnState} density={density} defaultDensity={DEFAULT_DENSITY} onDensityChange={changeDensity} />}
            {!phone && (filtersShown || target !== undefined) && scopeControl}
          </div>
        )}
        {error && <ErrorPanel onRetry={() => load()}>The runs could not be read: {error}</ErrorPanel>}
        {chosen.length > 0 && (
          <div className="sp-bulk" role="group" aria-label="Selected runs">
            <strong>{chosen.length} selected</strong>
            <DeleteRuns runs={chosen} why={why} onDeleted={deleted} />
            <Button variant="subtle" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
          </div>
        )}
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
        <ColumnFilters.Provider value={{ values: columnFilters, set: (colId, value) => setColumnFilters((was) => ({ ...was, [colId]: value })), runs: held ?? [] }}>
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
              {!!held?.length && !phone && (
                <LazyGrid<Run>
                  loadingLine="Loading the runs…"
                  label="Runs"
                  className="sp-grid-runs"
                  rowData={runs ?? []}
                  columnDefs={columns}
                  rowHeight={density === "compact" ? ROW_HEIGHT_COMPACT : ROW_HEIGHT}
                  headerHeight={40}
                  floatingFiltersHeight={FILTER_ROW_HEIGHT}
                  suppressMovableColumns={false}
                  onColumnMoved={onColumnMoved}
                  defaultColDef={{ sortable: false, suppressHeaderMenuButton: true }}
                  getRowId={({ data }) => data.id}
                  getRowStyle={({ data }) => (data ? { "--tone": `var(--sp-state-${tone(data.state)})` } : undefined)}
                  domLayout="autoHeight"
                  onCellKeyDown={onCellKey}
                  onSortChanged={onSort}
                  onRowDataUpdated={onRowData}
                />
              )}
            </div>
          </Rows.Provider>
        </ColumnFilters.Provider>
        {!!held?.length && (
          <div className="sp-runs-foot">
            <p className="sp-foot-line">
              {columnFiltered
                ? `${runs?.length ?? 0} of ${held.length} loaded runs match the column filters`
                : shownTotal !== null
                  ? `${held.length} of ${shownTotal} runs`
                  : `${held.length} ${held.length === 1 ? "run" : "runs"}`}{" "}
              · {held.some((r) => r.pinned) && "pinned first, then "}
              {(sort && SORTS[sort]) ?? "newest first"}
            </p>
            {next && (
              <Button variant="default" onClick={more}>
                Load more
              </Button>
            )}
          </div>
        )}
      </div>

      {phone && (
        <Drawer opened={filtersShown} onClose={() => setFiltersShown(false)} position="bottom" title="Filters" returnFocus closeButtonProps={{ "aria-label": "Close the filters" }} classNames={{ content: "sp-bottom-sheet sp-runs-sheet", title: "sp-sheet-title" }}>
          {scopeControl}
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
            <Button variant="filled" onClick={() => setFiltersShown(false)}>{shownTotal === null ? "Show the runs" : `Show ${shownTotal} ${shownTotal === 1 ? "run" : "runs"}`}</Button>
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
