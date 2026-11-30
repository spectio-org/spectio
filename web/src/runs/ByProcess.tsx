import { SegmentedControl } from "@mantine/core";
import { type ReactNode, useId, useState } from "react";
import type { Process, ProcessEfficiency } from "../api";
import { Icon } from "../icons";
import { usePhone } from "../shell/layout";
import { bytes, isLow, isNear, percent } from "./resources";
import { Low, NameTip, NearLimit, ProcessName, Progress, progressText } from "./RunState";
import { Facts } from "./SlurmFacts";
import { lastSegment, plural, type words, formatDuration } from "./stateWord";

// The By process (Snakemake: By rule) view of the Tasks tab (ui-spec §4.4 note 2026-11-07; boards
// LiteRunEfficiency, MLiteRunEfficiency): one row per process or rule from `/processes`
// `efficiency`, over each task's last attempt (schedulers §3.6). Every header sorts with a native
// button; the row's name opens the task list filtered to it. On the phone, one card per process
// with the same facts as label and value rows, and a Sort by select. No plot in 0.0.1. Both open
// in pipeline order, with a Pipeline order / A to Z choice above (ui-spec §4.4 note 2026-11-08).

type Words = ReturnType<typeof words>;
type Key = "pipeline" | "name" | "jobs" | "measured" | "cpu_mean" | "cpu_max" | "mem_mean" | "mem_max" | "cpus" | "mem" | "time" | "varies" | "peak" | "longest";

/** A ratio and its badges: "low" under 25 %, and for memory "near limit" above 90 %. */
function Ratio({ value, memory = false }: { value: number | null; memory?: boolean }) {
  return (
    <>
      {percent(value)}
      <Low on={isLow(value)} />
      <NearLimit on={memory && isNear(value)} />
    </>
  );
}

// The requested values. The API has one `varies` flag for the three, so "vary" is one mark per
// row, never on a value that may not have varied (CR-P3T35-05; per-value flags are FU-P3-55).
const cpus = (e: ProcessEfficiency): string => (e.requested.cpus === null ? "—" : String(e.requested.cpus));
const memory = (e: ProcessEfficiency): string => bytes(e.requested.mem_bytes);
const limit = (e: ProcessEfficiency): string => formatDuration(e.requested.time_limit_s);

const COLUMNS: { key: Key; label: (w: Words) => string; sort: (p: Process) => number | string | null; num?: boolean }[] = [
  { key: "name", label: (w) => w.Group, sort: (p) => lastSegment(p.process) },
  { key: "jobs", label: (w) => w.Units, sort: (p) => p.efficiency?.jobs.done ?? null, num: true },
  { key: "measured", label: () => "Measured", sort: (p) => p.efficiency?.measured ?? null, num: true },
  { key: "cpu_mean", label: () => "CPU eff. mean", sort: (p) => p.efficiency?.cpu_mean ?? null, num: true },
  { key: "cpu_max", label: () => "CPU eff. max", sort: (p) => p.efficiency?.cpu_max ?? null, num: true },
  { key: "mem_mean", label: () => "Mem eff. mean", sort: (p) => p.efficiency?.mem_mean ?? null, num: true },
  { key: "mem_max", label: () => "Mem eff. max", sort: (p) => p.efficiency?.mem_max ?? null, num: true },
  { key: "cpus", label: () => "CPUs asked", sort: (p) => p.efficiency?.requested.cpus ?? null, num: true },
  { key: "mem", label: () => "Memory asked", sort: (p) => p.efficiency?.requested.mem_bytes ?? null, num: true },
  { key: "time", label: () => "Time limit", sort: (p) => p.efficiency?.requested.time_limit_s ?? null, num: true },
  { key: "varies", label: () => "Requests", sort: (p) => (p.efficiency ? Number(p.efficiency.requested.varies) : null) },
  { key: "peak", label: () => "Peak memory", sort: (p) => p.efficiency?.used.peak_rss_bytes_max ?? null, num: true },
  { key: "longest", label: () => "Longest", sort: (p) => p.efficiency?.used.elapsed_s_max ?? null, num: true },
];

type Density = "compact" | "comfortable";
const DENSITY_KEY = "spectio.runs.processDensity";
/** The remembered display mode; localStorage can throw (private window, blocked data). */
function readDensity(): Density {
  try {
    return window.localStorage.getItem(DENSITY_KEY) === "comfortable" ? "comfortable" : "compact";
  } catch {
    return "compact";
  }
}
function saveDensity(d: Density) {
  try {
    window.localStorage.setItem(DENSITY_KEY, d);
  } catch {
    /* not remembered */
  }
}

/** A column with nothing in it: every row's value is 0, false or unknown. The jobs column counts
 * the jobs of the run, so it is empty only when no process has one. */
function isZeroColumn(c: (typeof COLUMNS)[number], processes: Process[]): boolean {
  if (c.key === "name") return false;
  return processes.every((p) => {
    const v = c.key === "jobs" ? (p.efficiency?.jobs.total ?? null) : c.sort(p);
    return v === null || v === 0;
  });
}

/** The cells of one process, in the columns' order after the name. */
function cells(e: ProcessEfficiency | undefined): ReactNode[] {
  if (!e) return COLUMNS.slice(1).map(() => "—");
  return [
    <Progress done={e.jobs.done} total={e.jobs.total} />,
    e.measured,
    <Ratio value={e.cpu_mean} />,
    <Ratio value={e.cpu_max} />,
    <Ratio value={e.mem_mean} memory />,
    <Ratio value={e.mem_max} memory />,
    cpus(e),
    memory(e),
    limit(e),
    e.requested.varies ? "vary" : "",
    bytes(e.used.peak_rss_bytes_max),
    formatDuration(e.used.elapsed_s_max),
  ];
}

/** The process sheet and the phone cards: the same facts as label and value rows. */
export function efficiencyFacts(e: ProcessEfficiency | undefined, w: Words): [string, ReactNode][] {
  if (!e) return [];
  return [
    [`${w.Units} · measured`, `${progressText(e.jobs.done, e.jobs.total)} · ${e.measured}`],
    ["CPU eff. mean · max", <><Ratio value={e.cpu_mean} /> · <Ratio value={e.cpu_max} /></>],
    ["Mem eff. mean · max", <><Ratio value={e.mem_mean} memory /> · <Ratio value={e.mem_max} memory /></>],
    ["CPUs · memory · time limit asked", `${cpus(e)} · ${memory(e)} · ${limit(e)}`],
    ...(e.requested.varies ? ([["Requests", "vary"]] as [string, ReactNode][]) : []),
    ["Peak memory · longest", `${bytes(e.used.peak_rss_bytes_max)} · ${formatDuration(e.used.elapsed_s_max)}`],
  ];
}

/** "48 tasks of FASTQC used under 25 % of their memory.": every measured job of a process whose
 * highest memory efficiency is under 25 % (schedulers §3.5). */
export function wasteLines(processes: Process[], w: Words): string[] {
  return processes
    .filter((p) => p.efficiency && p.efficiency.measured > 0 && isLow(p.efficiency.mem_max))
    .map((p) => `${p.efficiency!.measured} ${p.efficiency!.measured === 1 ? w.unit : w.units} of ${lastSegment(p.process)} used under 25 % of their memory.`);
}

/** A rule with no job in this run: no counts and no job in its efficiency (T2, next-wave.md). */
const isUnused = (p: Process): boolean =>
  Object.values(p.counts).every((n) => n === 0) && (p.efficiency?.jobs.total ?? 0) === 0;

function sorted(processes: Process[], key: Key, ascending: boolean): Process[] {
  // the API's pipeline_order; without it, the API's own order (a stable sort of equal keys)
  const by = key === "pipeline" ? (p: Process) => p.pipeline_order ?? null : COLUMNS.find((c) => c.key === key)!.sort;
  return [...processes].sort((a, b) => {
    const x = by(a);
    const y = by(b);
    if (x === y) return 0;
    if (x === null) return 1; // unknown last, whatever the direction
    if (y === null) return -1;
    return (x < y ? -1 : 1) * (ascending ? 1 : -1);
  });
}

function Show({ process, w, onShow }: { process: string; w: Words; onShow: (process: string) => void }) {
  return (
    <NameTip label={process}>
      <button type="button" className="sp-link-button sp-open" aria-label={`Show the ${w.units} of ${w.group} ${process}`} onClick={() => onShow(process)}>
        <ProcessName name={process} />
      </button>
    </NameTip>
  );
}

/** The two whole-list orders, as native radio buttons; neither is checked under a column sort. */
function Order({ sortKey, ascending, onPick }: { sortKey: Key; ascending: boolean; onPick: (k: Key) => void }) {
  const name = useId();
  const options: [Key, string][] = [
    ["pipeline", "Pipeline order"],
    ["name", "A to Z"],
  ];
  return (
    <div role="radiogroup" aria-label="Order" className="sp-order">
      {options.map(([k, label]) => (
        <label key={k}>
          <input type="radio" name={name} checked={sortKey === k && ascending} onChange={() => onPick(k)} /> {label}
        </label>
      ))}
    </div>
  );
}

export function ByProcess({ processes, w, onShow }: { processes: Process[]; w: Words; onShow: (process: string) => void }) {
  const phone = usePhone();
  // the rules' true order first (Thomas, 2026-11-08); every column still sorts
  const [key, setKey] = useState<Key>("pipeline");
  const [ascending, setAscending] = useState(true);
  const label = `${w.Units} by ${w.group}`;
  const [showUnused, setShowUnused] = useState(false);
  const unusedList = useId();
  const unused = processes.filter(isUnused);
  const rows = sorted(showUnused ? processes : processes.filter((p) => !isUnused(p)), key, ascending);
  const waste = wasteLines(processes, w);
  // one button, after the list: "3 unused rules" shows them in place, aria-expanded says so
  const unusedToggle = unused.length > 0 && (
    <button type="button" className="sp-link-button" aria-expanded={showUnused} aria-controls={unusedList} onClick={() => setShowUnused(!showUnused)}>
      {showUnused ? "Hide " : ""}
      {plural(unused.length, `unused ${w.group}`, `unused ${w.groups}`)}
    </button>
  );
  const [density, setDensity] = useState<Density>(readDensity);
  const [showZero, setShowZero] = useState(false);
  const zeroColumns = COLUMNS.filter((c) => isZeroColumn(c, processes));
  const columns = showZero ? COLUMNS : COLUMNS.filter((c) => !zeroColumns.includes(c));
  const chooseDensity = (d: Density) => {
    setDensity(d);
    saveDensity(d);
  };
  // beside the display mode: the hidden columns, one button that shows them in place and says so
  const tools = (
    <div className="sp-process-tools">
      <SegmentedControl size="sm" aria-label="Display" value={density} onChange={(v) => chooseDensity(v as Density)} data={[{ value: "compact", label: "Compact" }, { value: "comfortable", label: "Comfortable" }]} />
      {zeroColumns.length > 0 && (
        <button type="button" className="sp-chip sp-chip-button" aria-pressed={showZero} aria-controls={unusedList} onClick={() => setShowZero(!showZero)}>
          {showZero ? `Showing ${zeroColumns.length} all-zero ${zeroColumns.length === 1 ? "column" : "columns"} · Hide` : `${zeroColumns.length} all-zero ${zeroColumns.length === 1 ? "column" : "columns"} hidden · Show`}
        </button>
      )}
    </div>
  );
  const sortBy = (k: Key) => {
    setAscending(k === key ? !ascending : true);
    setKey(k);
  };
  const pick = (k: Key) => {
    setKey(k);
    setAscending(true);
  };
  const order = <Order sortKey={key} ascending={ascending} onPick={pick} />;
  const foot = (
    <>
      {waste.map((line) => (
        <p key={line} className="sp-note">
          {line}
        </p>
      ))}
      <p className="sp-muted">
        Over each {w.unit}'s last attempt: from sacct once a {w.unit} has ended, before that from the engine's trace or
        benchmark. Asked: the most common value; Requests "vary" when the {w.units} asked for different CPUs, memory or
        time limits, without saying which.
      </p>
    </>
  );
  if (phone) {
    return (
      <section className="sp-runs" aria-label={label}>
        {order}
        <label className="sp-select">
          Sort by{" "}
          <select
            value={`${key}:${ascending ? "asc" : "desc"}`}
            onChange={(e) => {
              const [k, dir] = e.currentTarget.value.split(":");
              setKey(k as Key);
              setAscending(dir === "asc");
            }}
          >
            <option value="pipeline:asc">Pipeline order</option>
            {COLUMNS.filter((c) => c.num).flatMap((c) => [
              <option key={`${c.key}:asc`} value={`${c.key}:asc`}>
                {c.label(w)}, lowest first
              </option>,
              <option key={`${c.key}:desc`} value={`${c.key}:desc`}>
                {c.label(w)}, highest first
              </option>,
            ])}
            <option value="name:asc">{w.Group} name</option>
          </select>
        </label>
        {foot}
        <ul id={unusedList} className="sp-cards-list" aria-label={label}>
          {rows.map((p) => (
            <li key={p.process} className="sp-row-card">
              <Show process={p.process} w={w} onShow={onShow} />
              {p.efficiency ? (
                <Facts facts={efficiencyFacts(p.efficiency, w)} variant="sp-card-facts" />
              ) : (
                <span className="sp-muted">Not measured yet.</span>
              )}
            </li>
          ))}
        </ul>
        {unusedToggle}
      </section>
    );
  }
  return (
    <section className="sp-runs" aria-label={label}>
      {order}
      {tools}
      <div className="sp-table-wrap">
        <table id={unusedList} className="sp-table" data-density={density} aria-label={label}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={c.num ? "sp-num" : undefined}
                  aria-sort={c.key === key ? (ascending ? "ascending" : "descending") : undefined}
                >
                  <button type="button" className="sp-sort" data-on={c.key === key || undefined} aria-label={`Sort by ${c.label(w)}`} onClick={() => sortBy(c.key)}>
                    {c.label(w)}
                    <Icon name={c.key === key ? (ascending ? "sortUp" : "sortDown") : "sortBoth"} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.process}>
                <td>
                  <Show process={p.process} w={w} onShow={onShow} />
                </td>
                {cells(p.efficiency).map((cell, i) =>
                  columns.includes(COLUMNS[i + 1]) ? (
                    <td key={COLUMNS[i + 1].key} className={COLUMNS[i + 1].num ? "sp-num sp-nowrap-cell" : "sp-nowrap-cell"}>
                      {cell}
                    </td>
                  ) : null,
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unusedToggle}
      {foot}
    </section>
  );
}
