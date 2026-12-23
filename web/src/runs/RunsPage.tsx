import { Button, SegmentedControl, Tooltip, VisuallyHidden } from "@mantine/core";
import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { useMediaQuery } from "@mantine/hooks";
import type { CellKeyDownEvent, ColDef, ColumnMovedEvent, FullWidthCellKeyDownEvent, IFloatingFilterParams, SortChangedEvent } from "ag-grid-community";
import { type ReactNode, createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useRef, useState } from "react";
import { type Page, type Run, type RunsSort, type ServerVersion, type Summary, listRuns, setPinned } from "../api";
import { type IconName, Icon } from "../icons";
import { LiveStatus, nextSeq, useFrames } from "../live";
import { sharedSummary } from "../shared";
import { useServer } from "../server";
import { Scope, ScopeText, TargetTail, targetText } from "./target";
import { usePhone } from "../shell/layout";
import { Ago } from "../shell/Ago";
import { PageHead } from "../shell/PageHead";
import { Toolbar, ToolbarSearch } from "../shell/Toolbar";
import "../shell/table/table.css";
import "./runs-table.css";
import { ColumnFilterField, type FilterKind, type FilterOption, FilterToggle, matchesFilter } from "../shell/table/ColumnFilters";
import { TableDisplayMenu, type TableDensity } from "../shell/table/TableDisplayMenu";
import { type ColumnDef as PickerColumn, useTableColumns } from "../shell/table/useTableColumns";
import { TrailCell, hasTrail } from "./DataTrail";
import { DeleteRuns } from "./DeleteRuns";
import { LazyGrid } from "./LazyGrid";
import { inOrder, useColumnOrder } from "./useColumnOrder";
import { Bar, Pipeline, Progress, RunLink, StateWord, runName, stateContext, tasksText } from "./RunState";
import { ACTIVE, duration, isTerminal, plural, runWord, shortId, tone, words } from "./stateWord";

/** A run's start as ui-spec §12.8 dates it ("2 h ago", then "2026-10-28 07:01"). */
const Started = ({ run }: { run: Run }) => <Ago iso={run.started_at ?? run.created_at} />;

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
const Rows = createContext<{ selected: Set<string>; toggle: (ids: string[], on: boolean) => void; pin: (run: Run) => void; ids: string[] }>({
  selected: new Set(),
  toggle: () => {},
  pin: () => {},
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
      <Icon name="pin" />
    </button>
  );
}

/** Where heads run, by the server's executor: tmux sessions on the login node, or processes on
 * this host with the local executor (P1 Task 9; tmux comes with Task 10). */
export const headsWhere = (server: ServerVersion) =>
  server.executor === "local" ? `heads run as processes on ${server.node}` : `heads in tmux sessions on ${server.node}`;

/** "known so far" while a Nextflow run runs: its total grows as processes start (UX-PAR-17). */
const knownSoFar = (run: Run) =>
  run.workflow.engine === "nextflow" && !isTerminal(run.state) && !!run.summary.tasks.total;

/** The progress cell: the same slim bar at the cell's left edge on every row, centred in it, then
 * "24 / 32 jobs" in one format (the list holds both engines, so the unit is inline); a muted dash
 * and an empty bar when no task is known. Under the count, only when there is something to say,
 * the failed count and, for Nextflow, "known so far". */
function TasksCell({ run }: { run: Run }) {
  const t = run.summary.tasks;
  const failed = t.failed;
  const note = knownSoFar(run) ? "known so far" : null;
  return (
    <span className="sp-prog-cell" data-empty={!t.total || undefined}>
      <Bar done={t.done} all={t.total} lower={t.lower_bound} />
      <span className="sp-prog-text">
        <Progress done={t.done} total={t.total} lower={t.lower_bound} unit={words(run.workflow.engine).units} />
        {(failed > 0 || note) && (
          <span className="sp-prog-note">
            {failed > 0 && <span className="sp-bad-inline">{failed} failed</span>}
            {failed > 0 && note && " · "}
            {note && <span>{note}</span>}
          </span>
        )}
      </span>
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

/** The run's link, clamped to two lines (runs.css), its full name in a tooltip on hover, on the
 * link's focus and on its grid cell's focus (ui-spec §12.8). */
function RunName({ run }: { run: Run }) {
  const [ref, cellFocused] = useCellFocus();
  return (
    <Tooltip label={runName(run)} opened={cellFocused || undefined} events={{ hover: true, focus: true, touch: false }} multiline maw={360}>
      <span ref={ref} className="sp-run-name">
        <RunLink run={run} />
      </span>
    </Tooltip>
  );
}

/** What a Workflow cell says, whole: the pipeline and its version, the target, and the changed
 * checksum, which the cell shows in full and the tooltip repeats (#353). */
function whatRan(run: Run): string {
  const w = run.workflow;
  const t = run.target;
  return [[w.name ?? w.location, w.version].filter(Boolean).join(" "), t && `→ ${targetText(t)}`, t?.checksum_changed && "checksum changed"]
    .filter(Boolean)
    .join(" · ");
}

/** The Workflow cell: the pipeline's name clamped to two lines and the target to one (runs.css),
 * the changed-checksum chip never clamped. `whatRan` is its tooltip, on hover and on the cell's
 * focus; the clamp is CSS only, so the cell's accessible name already holds all of it (#353,
 * ui-spec §12.8). */
function WorkflowCell({ run }: { run: Run }) {
  const [ref, cellFocused] = useCellFocus();
  return (
    <Tooltip label={whatRan(run)} opened={cellFocused || undefined} events={{ hover: true, focus: true, touch: false }} multiline maw={360}>
      <span ref={ref} className="sp-what-ran">
        <Pipeline run={run} />
        {run.target && (
          <span className="sp-what-ran-tail">
            <TargetTail target={run.target} />
          </span>
        )}
      </span>
    </Tooltip>
  );
}

/** A run as a card, for the phone (MLiteRuns, MLiteHome; UX-PAR-10): the state and duration,
 * the name, the pipeline with its mark and the tasks, then the context. The runs list gives
 * its box and its pin (UX-P3FU115B-06); Home gives neither. */
export function RunCard({ run, select, pin }: { run: Run; select?: ReactNode; pin?: ReactNode }) {
  const { units } = words(run.workflow.engine);
  return (
    <li className="sp-run-card" data-rail="" data-tone={tone(run.state)}>
      <span className="sp-run-card-top">
        {select}
        <StateWord state={run.state} />
        {run.target && <Scope target={run.target} />}
        <span>{duration(run.started_at, run.ended_at)}</span>
      </span>
      {pin ? (
        <span className="sp-run-cell">
          <RunName run={run} />
          {pin}
        </span>
      ) : (
        <RunLink run={run} />
      )}
      <span className="sp-run-card-line">
        <Pipeline run={run} size={16} />
        <TargetTail target={run.target} />
        <span>
          {" · "}
          {tasksText(run)} {units}
          {knownSoFar(run) && " known so far"}
        </span>
      </span>
      {(hasTrail(run, "from") || hasTrail(run, "to")) && (
        <span className="sp-run-card-trail">
          {hasTrail(run, "from") && <TrailCell run={run} end="from" />}
          {hasTrail(run, "to") && <TrailCell run={run} end="to" />}
        </span>
      )}
      {(run.origin === "cli-observed" || !!stateContext(run)) && (
        <span className="sp-run-card-line">
          {run.origin === "cli-observed" && (
            <span className="sp-chip">
              <Icon name="terminal" /> From a terminal
            </span>
          )}
          {stateContext(run) && <span>{stateContext(run)}</span>}
        </span>
      )}
    </li>
  );
}

/** Where a run came from, in an icon and a word: a person in the UI, a terminal (observed or
 * adopted), the API, or a WES client. A run with no origin shows a muted dash. */
const ORIGINS: Record<string, { icon: IconName; word: string }> = {
  ui: { icon: "person", word: "UI" },
  "cli-observed": { icon: "terminal", word: "Terminal" },
  "cli-adopted": { icon: "terminal", word: "Terminal" },
  api: { icon: "server", word: "API" },
  wes: { icon: "server", word: "WES" },
};
function Origin({ run }: { run: Run }) {
  const o = run.origin ? ORIGINS[run.origin] : undefined;
  if (!o) return <span className="sp-muted">—</span>;
  return (
    <span className="sp-origin">
      <Icon name={o.icon} />
      {o.word}
    </span>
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

/** The columns that filter (the opt-in of AdminTable's column filters): a choice for state, origin
 * and start, a search for the workflow. The filters read the rows the page holds, not the server. */
const FILTERS_BY_COLUMN: Record<string, { kind: FilterKind; label: string; value: (run: Run) => string; options?: (runs: Run[]) => FilterOption[] }> = {
  state: {
    kind: "select",
    label: "State",
    value: (run) => run.state,
    options: (runs) => [...new Set(runs.map((r) => r.state))].sort().map((value) => ({ value, label: runWord(value as Run["state"]) })),
  },
  workflow: { kind: "text", label: "Workflow", value: whatRan },
  origin: {
    kind: "select",
    label: "Origin",
    value: (run) => (run.origin ? (ORIGINS[run.origin]?.word ?? "") : ""),
    options: (runs) => [...new Set(runs.map((r) => (r.origin ? ORIGINS[r.origin]?.word : undefined)).filter((w): w is string => !!w))].sort().map((value) => ({ value, label: value })),
  },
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
/** The Run and Workflow columns' minimum width (#353): the widest chip they hold, "checksum
 * changed" (12 px semibold, 122.2 px measured; "From a terminal" with its icon is 119.4), and the
 * cell's side padding, 2 x 12 px: 146.2, so 150. Below the width where every column fits, the grid
 * scrolls sideways and nothing is cut. */
const MIN_CHIP_COLUMN = 150;
/** The Run column's minimum: the name keeps a few characters beside the short ID (56 px), the pin
 * (25 px), the gaps and the cell's padding. */
const MIN_RUN_COLUMN = 190;
const COLUMNS: ColDef<Run>[] = [
  {
    colId: "select",
    headerName: "",
    suppressMovable: true,
    lockPosition: "left",
    flex: 0,
    width: 48,
    minWidth: 48,
    headerComponent: SelectAll,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <SelectBox run={run} />,
  },
  {
    headerName: "Run",
    colId: "name",
    flex: 2,
    minWidth: MIN_RUN_COLUMN,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && (
      <span className="sp-run-cell">
        {/* the short id under the name, so the name keeps the column's width */}
        <span className="sp-run-cell-main">
          <RunName run={run} />
          <span className="sp-id">{shortId(run.id)}</span>
        </span>
        <PinButton run={run} />
      </span>
    ),
  },
  // One line: the state's icon and word only — why it failed is the run's page (#161, inbox Thomas).
  {
    headerName: "State",
    colId: "state",
    flex: 0,
    width: 124,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <StateWord state={run.state} />,
  },
  // Plain muted text, the size of the other cells — the badge stays on the phone's card (#161).
  { headerName: "Scope", colId: "scope", flex: 0.6, minWidth: 100, cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <ScopeText target={run.target} /> },
  {
    headerName: "Workflow",
    colId: "workflow",
    flex: 2,
    minWidth: MIN_CHIP_COLUMN,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <WorkflowCell run={run} />,
  },
  // numbers and durations right-aligned, in tabular figures; words and dates left (ui-spec §12.8)
  {
    headerName: "Origin",
    colId: "origin",
    flex: 0,
    width: 96,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <Origin run={run} />,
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
    width: 230,
    cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <TasksCell run={run} />,
  },
  { headerName: "Started", colId: "started_at", flex: 0, width: 150, cellClass: "sp-nowrap-cell", cellRenderer: ({ data: run }: { data: Run | undefined }) => run && <Started run={run} /> },
  {
    headerName: "Duration",
    colId: "duration",
    flex: 0,
    width: 104,
    cellClass: "sp-num",
    headerClass: "ag-right-aligned-header",
    valueGetter: ({ data: run }) => (run ? duration(run.started_at, run.ended_at) : ""),
  },
];

/** One height for every row of the list (#353), the worst cell's: the Workflow cell of a run with
 * a target, the pipeline's name on one clamped line (14 px x 1.45 = 20.3) and under it the target
 * line, whose chip is the tallest thing on it (12 px x 1.45 + 2 px of padding = 19.4), with no gap
 * between. The cell adds its padding, 2 x 4 px (the xs spacing), and AG Grid's 3 px of borders:
 * 50.7, so 51. Every other row is one line, centred in it. RunsPage.test.tsx holds this sum to the
 * CSS (the clamps, the line height). */
export const ROW_HEIGHT = 51;
/** The compact density's row height: the Workflow cell's target goes beside the pipeline (runs-table.css). */
export const ROW_HEIGHT_COMPACT = 40;
/** The column filters' row, under the header (a field of the xs size and its padding). */
const FILTER_ROW_HEIGHT = 48;

/** The columns the picker lists, in their default order; the Run column cannot be hidden. The choice
 * is remembered in this browser, as the other tables' are (useTableColumns). */
type RunColumn = "name" | "state" | "scope" | "workflow" | "origin" | "data_from" | "results_in" | "progress" | "started_at" | "duration";
const PICKER: PickerColumn<RunColumn>[] = [
  { key: "name", label: "Run", alwaysVisible: true },
  { key: "state", label: "State" },
  { key: "scope", label: "Scope" },
  { key: "workflow", label: "Workflow" },
  { key: "origin", label: "Origin" },
  { key: "data_from", label: "Data from" },
  { key: "results_in", label: "Results in" },
  { key: "progress", label: "Progress" },
  { key: "started_at", label: "Started" },
  { key: "duration", label: "Duration" },
];
const COLUMNS_KEY = "spectio.runs.columns.v1";
/** Each browser keeps the columns it shows, so a column added later would stay hidden: Data
 * from and Results in are offered once, then they are the reader's choice. */
const TRAIL_KEY = "spectio.runs.columns.trail.v1";
function offerTrail() {
  try {
    if (window.localStorage.getItem(TRAIL_KEY)) return;
    window.localStorage.setItem(TRAIL_KEY, "1");
    const kept: unknown = JSON.parse(window.localStorage.getItem(COLUMNS_KEY) ?? "null");
    if (Array.isArray(kept)) window.localStorage.setItem(COLUMNS_KEY, JSON.stringify([...new Set([...kept, "data_from", "results_in"])]));
  } catch {
    // storage blocked or unreadable: the default columns, which have them
  }
}
const ORDER_KEY = "spectio.runs.columnOrder.v1";
const DENSITY_KEY = "spectio.runs.tableDensity.v1";
const DEFAULT_DENSITY: TableDensity = "cozy";

const SORTABLE = new Set(["name", "state", "started_at", "duration"]);

/** AG Grid keeps Tab and Enter for its cells, so a cell's controls are not tab stops: Enter on the
 * Run cell follows its link, Space on it presses its pin, Space on a Select cell ticks its box
 * (ui-spec §4.13). A key on the control itself is the control's own. */
const onCellKey = (e: CellKeyDownEvent<Run> | FullWidthCellKeyDownEvent<Run>) => {
  const key = e.event as KeyboardEvent | null | undefined;
  const cell = key?.target as HTMLElement | undefined;
  if (!key || !cell || cell.getAttribute("role") !== "gridcell" || !("colDef" in e)) return;
  const keys: Record<string, Record<string, string>> = {
    name: { Enter: "a.sp-run-link", " ": "button.sp-pin" },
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

const count = (summary: Summary | null, states: string[] | null) =>
  (summary?.groups ?? [])
    .filter((g) => states === null || states.includes(g.key))
    .reduce((sum, g) => sum + g.count, 0);

/** The "Launch a workflow" empty state (ui-spec §11): says why, and the next step. */
export function NoRuns() {
  return (
    <div className="sp-empty">
      <p>No runs yet.</p>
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
  useState(offerTrail); // before the saved columns are read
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
  // The Scope column and buttons once single targets can exist here: the flag, or a run that has one
  // (a terminal run is captured whatever the flag says; api §5.10).
  const scoped = !!server?.features?.single_target || target !== undefined || !!list?.rows.some((r) => r.target);
  // each end of the data trail once a shown run has it (api §7)
  const trail: Record<string, boolean> = {
    data_from: !!list?.rows.some((r) => hasTrail(r, "from")),
    results_in: !!list?.rows.some((r) => hasTrail(r, "to")),
  };
  const shown = COLUMNS.filter(
    (c) => c.colId === "select" || (columnState.isVisible(c.colId as RunColumn) && !(narrow && c.colId === "started_at") && (scoped || c.colId !== "scope") && trail[c.colId ?? ""] !== false),
  )
    .map(
      (c): ColDef<Run> =>
        c.colId && SORTABLE.has(c.colId)
          ? { ...c, sortable: true, unSortIcon: true, comparator: keep, sortingOrder: ["asc", "desc", null], sort: sort === c.colId ? "asc" : sort === `-${c.colId}` ? "desc" : null }
          : c,
    )
    // the filter row is the grid's floating filters, drawn by RunFilter; the grid itself filters nothing
    .map((c): ColDef<Run> => (c.colId && c.colId in FILTERS_BY_COLUMN ? { ...c, filter: true, floatingFilter: filtersShown, floatingFilterComponent: RunFilter, suppressFloatingFilterButton: true, suppressHeaderFilterButton: true } : c));
  // the Select box stays first; the others in the order the user dragged them to
  const columns = [shown[0], ...inOrder(shown.slice(1), order, (c) => c.colId ?? "")];
  /** A header dropped in a new place: the displayed order is kept, the hidden columns after it. */
  const onColumnMoved = (e: ColumnMovedEvent<Run>) => {
    if (!e.finished || e.source !== "uiColumnMoved") return;
    const ids = e.api.getAllDisplayedColumns().map((c) => c.getColId()).filter((id) => id !== "select");
    setOrder([...ids, ...order.filter((id) => !ids.includes(id))]);
  };

  const total = count(summary, null);
  const filtered = filter !== 0 || q !== "" || target !== undefined;
  // "of N" only while the filter's total is known from the summary (ui-spec §4.11), which counts
  // by state, not by target.
  const shownTotal = q === "" && !target && summary ? count(summary, FILTERS[filter].states) : null;
  return (
    <div className="sp-runs sp-atable-panel" data-density={density}>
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
            {server && !phone && <span>{headsWhere(server)}</span>}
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
          !phone && (
            <>
              <FilterToggle shown={filtersShown} active={activeFilters.length > 0} onToggle={() => setFiltersShown((v) => !v)} />
              <TableDisplayMenu columns={columnState} density={density} defaultDensity={DEFAULT_DENSITY} onDensityChange={changeDensity} />
            </>
          )
        }
        filters={
          <>
            {/* One item per filter, its icon and its count muted (#161, inbox Thomas); the count is
                part of the item's name, as the pill's was. */}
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
                      <span className="sp-seg-count">{count(summary, f.states)}</span>
                    </span>
                    <VisuallyHidden>{`${f.label}, ${count(summary, f.states)}`}</VisuallyHidden>
                  </>
                ),
              }))}
            />
            {scoped && (
              <SegmentedControl
                className="sp-seg"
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
            )}
          </>
        }
      />

      {error && (
        <div role="alert" className="sp-empty">
          <p>The runs could not be read: {error}</p>
          <Button variant="default" onClick={() => load()}>
            Retry
          </Button>
        </div>
      )}
      <div ref={saidLine} tabIndex={-1} role="status" className="sp-said">
        {said.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      {chosen.length > 0 && (
        <div className="sp-bulk" role="group" aria-label="Selected runs">
          <strong>{chosen.length} selected</strong>
          <DeleteRuns runs={chosen} why={why} onDeleted={deleted} />
          <Button variant="subtle" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      )}
      {runs === null && !error && <p className="sp-muted">Loading the runs…</p>}
      {runs?.length === 0 && (filtered || activeFilters.length ? <p className="sp-empty">No run matches these filters.</p> : <NoRuns />)}
      <ColumnFilters.Provider value={{ values: columnFilters, set: (colId, value) => setColumnFilters((was) => ({ ...was, [colId]: value })), runs: held ?? [] }}>
      <Rows.Provider value={rows}>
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
      </Rows.Provider>
      </ColumnFilters.Provider>
      {!!held?.length && (
        <p className="sp-foot-line">
          {activeFilters.length > 0
            ? `${runs?.length ?? 0} of ${held.length} loaded runs match the column filters`
            : shownTotal !== null
              ? `${held.length} of ${shownTotal} runs`
              : `${held.length} ${held.length === 1 ? "run" : "runs"}`}{" "}
          · {held.some((r) => r.pinned) && "pinned first, then "}
          {(sort && SORTS[sort]) ?? "newest first"}
        </p>
      )}
      {next && (
        <div>
          <Button variant="default" onClick={more}>
            Load more
          </Button>
        </div>
      )}
    </div>
  );
}
