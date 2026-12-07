import { type ReactNode, useEffect, useId, useState } from "react";
import { type Process, type Task, listTasks } from "../api";
import { Icon } from "../icons";
import { usePhone } from "../shell/layout";
import { bytes, isLow } from "./resources";
import { type ProcessSpreads, RangeBar, type Spread, StateBar, type Tone, aggregateSpreads, processSegments, processSpreads, toneOf } from "./ResourceBars";
import { NameTip, ProcessName } from "./RunState";
import { lastSegment, plural, type words, formatDuration } from "./stateWord";

// The By process (Snakemake: By rule) view of the Tasks tab (ui-spec §4.4 note 2026-11-07), drawn
// (Thomas, 2026-12-07; board Proposal-Run-I): one row per process or rule, its tasks by state as a
// bar (done, retried, cached, running, queued, failed), then the spread of its tasks' duration,
// peak memory and CPU used as ranges (lowest, median, highest) against its limit, with the values
// in words under each. Every header sorts with a native button; the row's name opens the task list
// filtered to it. Pipeline order by default, with an A to Z choice (ui-spec §4.4 note 2026-11-08).
// On the phone, one card per process with the same pieces, and a Sort by select.

type Words = ReturnType<typeof words>;
type Key = "pipeline" | "name" | "jobs" | "longest" | "peak" | "cpu";

/** The tasks read for the spreads: pages of 200, at most this many pages. */
const SPREAD_PAGES = 5;
const PAGE = 200;

/** Every task of the run, up to SPREAD_PAGES pages, read once the view opens and again when the run
 * ends; `partial` when there were more. */
function useRunTasks(runId: string, ended: boolean): { tasks: Task[] | null; partial: boolean } {
  const [read, setRead] = useState<{ tasks: Task[] | null; partial: boolean }>({ tasks: null, partial: false });
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const tasks: Task[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < SPREAD_PAGES; page++) {
        const got = await listTasks(runId, { limit: PAGE, cursor }, controller.signal);
        tasks.push(...(got.items ?? []));
        cursor = got.next ?? null;
        if (!cursor) break;
      }
      if (!controller.signal.aborted) setRead({ tasks, partial: cursor !== null });
    })().catch(() => controller.signal.aborted || setRead({ tasks: [], partial: true }));
    return () => controller.abort();
  }, [runId, ended]);
  return read;
}

function groupBy(tasks: Task[]): Map<string, Task[]> {
  const out = new Map<string, Task[]>();
  for (const t of tasks) out.set(t.process, [...(out.get(t.process) ?? []), t]);
  return out;
}

/** A process's spreads: from its tasks when they were read, else the API's aggregate. */
function spreadsOf(p: Process, byProcess: Map<string, Task[]> | null): ProcessSpreads {
  const mine = byProcess?.get(p.process);
  if (mine?.length) {
    const s = processSpreads(mine);
    if (s.duration || s.memory || s.cpu) return s;
  }
  return aggregateSpreads(p);
}

/** The requests in one line: "6 CPUs · 36.0 GB · 4 h", "vary" once when the tasks asked for
 * different values (one flag for the three, CR-P3T35-05). */
function askedLine(p: Process): string | null {
  const r = p.efficiency?.requested;
  if (!r) return null;
  const parts = [r.cpus === null ? null : plural(r.cpus, "CPU", "CPUs"), r.mem_bytes === null ? null : bytes(r.mem_bytes), r.time_limit_s === null ? null : formatDuration(r.time_limit_s)].filter(Boolean);
  if (!parts.length) return null;
  return `${parts.join(" · ")}${r.varies ? " · vary" : ""}`;
}

const SEGMENT_WORDS: Record<string, string> = { succeeded: "done", retried: "retried", cached: "cached", running: "running", queued: "queued", failed: "failed" };

/** The process's tasks by state: the bar, then the count and word of each state it has. */
function Tasks({ p, w }: { p: Process; w: Words }) {
  const segments = processSegments(p);
  const shown = segments.filter((s) => s.n > 0);
  const done = (segments.find((s) => s.key === "succeeded")?.n ?? 0) + (segments.find((s) => s.key === "retried")?.n ?? 0);
  return (
    <span className="sp-bp-cell">
      <StateBar counts={p.counts} segments={segments} />
      <span className="sp-bp-words" data-start="">
        {shown.length === 0 ? (
          <span>No {w.unit} yet</span>
        ) : (
          shown.map((s) => (
            <span key={s.key}>
              <b>{s.key === "succeeded" ? done : s.n}</b> {SEGMENT_WORDS[s.key]}
            </span>
          ))
        )}
      </span>
    </span>
  );
}

/** One range and its words: "lowest – median – highest" (the median bold) and "of <limit>"; one
 * value when the three are equal; "mean · max" from the aggregate; "—" when nothing was recorded. */
function Range({ s, limit, scale, of = true, format, tone }: { s: Spread | null; limit: number | null; scale?: number | null; of?: boolean; format: (v: number) => string; tone: Tone | null }) {
  if (!s) return <span className="sp-bp-words">—</span>;
  const lead =
    s.mean ? (
      <span>
        mean <b>{format(s.mid)}</b> · max {format(s.max)}
      </span>
    ) : s.min === s.max ? (
      <span>
        <b>{format(s.max)}</b>
      </span>
    ) : (
      <span>
        {format(s.min)} – <b>{format(s.mid)}</b> – <span data-tone={tone ?? undefined}>{format(s.max)}</span>
      </span>
    );
  return (
    <span className="sp-bp-cell">
      <RangeBar s={s} limit={limit} scale={scale} tone={tone} />
      <span className="sp-bp-words">
        {lead}
        {of && limit !== null && <span data-tone={tone === "near" || tone === "over" ? tone : undefined}>of {format(limit)}</span>}
      </span>
    </span>
  );
}

const pct = (r: number) => `${Math.round(r * 100)} %`;

/** The three ranges of a process: duration (of its time limit), peak memory (of the memory asked)
 * and CPU used (of the CPUs asked: low only, near 100 % is well sized). Without a limit, a range's
 * scale is the column's highest (`top`), so the rows compare. */
function ranges(p: Process, s: ProcessSpreads, top: { duration: number | null; memory: number | null }) {
  const r = p.efficiency?.requested;
  const time = r?.time_limit_s ?? null;
  const mem = r?.mem_bytes ?? null;
  const toneTo = (x: Spread | null, limit: number | null) => (x && limit ? toneOf(x.max / limit) : null);
  const cpuTone = s.cpu ? (s.cpu.max < 0.25 ? "low" : "ok") : null;
  return {
    duration: <Range s={s.duration} limit={time} scale={top.duration} format={formatDuration} tone={toneTo(s.duration, time)} />,
    memory: <Range s={s.memory} limit={mem} scale={top.memory} format={(v) => bytes(v)} tone={toneTo(s.memory, mem)} />,
    cpu: <Range s={s.cpu} limit={s.cpu ? 1 : null} of={false} format={pct} tone={cpuTone} />,
  };
}

const COLUMNS: { key: Key; label: (w: Words) => string; sort: (p: Process, s: ProcessSpreads) => number | string | null }[] = [
  { key: "name", label: (w) => w.Group, sort: (p) => lastSegment(p.process) },
  { key: "jobs", label: (w) => w.Units, sort: (p) => p.efficiency?.jobs.done ?? null },
  { key: "longest", label: () => "Duration", sort: (_, s) => s.duration?.max ?? null },
  { key: "peak", label: () => "Peak memory", sort: (_, s) => s.memory?.max ?? null },
  { key: "cpu", label: () => "CPU used", sort: (_, s) => s.cpu?.mid ?? null },
];
const SUB: Partial<Record<Key, string>> = { longest: ", of the time limit", peak: ", of the memory asked", cpu: ", of the CPUs asked" };

/** "48 tasks of FASTQC used under 25 % of their memory.": every measured job of a process whose
 * highest memory efficiency is under 25 % (schedulers §3.5). */
export function wasteLines(processes: Process[], w: Words): string[] {
  return processes
    .filter((p) => p.efficiency && p.efficiency.measured > 0 && isLow(p.efficiency.mem_max))
    .map((p) => `${p.efficiency!.measured} ${p.efficiency!.measured === 1 ? w.unit : w.units} of ${lastSegment(p.process)} used under 25 % of their memory.`);
}

/** A rule with no job in this run: no counts and no job in its efficiency (T2, next-wave.md). */
const isUnused = (p: Process): boolean => Object.values(p.counts).every((n) => n === 0) && (p.efficiency?.jobs.total ?? 0) === 0;

function sorted(rows: { p: Process; s: ProcessSpreads }[], key: Key, ascending: boolean) {
  // the API's pipeline_order; without it, the API's own order (a stable sort of equal keys)
  const by = key === "pipeline" ? ({ p }: { p: Process }) => p.pipeline_order ?? null : ({ p, s }: { p: Process; s: ProcessSpreads }) => COLUMNS.find((c) => c.key === key)!.sort(p, s);
  return [...rows].sort((a, b) => {
    const x = by(a);
    const y = by(b);
    if (x === y) return 0;
    if (x === null) return 1; // unknown last, whatever the direction
    if (y === null) return -1;
    return (x < y ? -1 : 1) * (ascending ? 1 : -1);
  });
}

function Show({ p, w, onShow }: { p: Process; w: Words; onShow: (process: string) => void }) {
  const asked = askedLine(p);
  return (
    <span className="sp-bp-name">
      <NameTip label={p.process}>
        <button type="button" className="sp-link-button sp-open" aria-label={`Show the ${w.units} of ${w.group} ${p.process}`} onClick={() => onShow(p.process)}>
          <ProcessName name={p.process} />
        </button>
      </NameTip>
      {asked && <span className="sp-bp-asked">{asked}</span>}
    </span>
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

export function ByProcess({ runId, ended, processes, w, onShow }: { runId: string; ended: boolean; processes: Process[]; w: Words; onShow: (process: string) => void }) {
  const phone = usePhone();
  // the rules' true order first (Thomas, 2026-11-08); every column still sorts
  const [key, setKey] = useState<Key>("pipeline");
  const [ascending, setAscending] = useState(true);
  const label = `${w.Units} by ${w.group}`;
  const [showUnused, setShowUnused] = useState(false);
  const unusedList = useId();
  const read = useRunTasks(runId, ended);
  const byProcess = read.tasks && groupBy(read.tasks);
  const unused = processes.filter(isUnused);
  const rows = sorted(
    (showUnused ? processes : processes.filter((p) => !isUnused(p))).map((p) => ({ p, s: spreadsOf(p, byProcess) })),
    key,
    ascending,
  );
  const waste = wasteLines(processes, w);
  const highest = (pick: (s: ProcessSpreads) => Spread | null) => Math.max(0, ...rows.map(({ s }) => pick(s)?.max ?? 0)) || null;
  const top = { duration: highest((s) => s.duration), memory: highest((s) => s.memory) };
  // one button, after the list: "3 unused rules" shows them in place, aria-expanded says so
  const unusedToggle = unused.length > 0 && (
    <button type="button" className="sp-link-button" aria-expanded={showUnused} aria-controls={unusedList} onClick={() => setShowUnused(!showUnused)}>
      {showUnused ? "Hide " : ""}
      {plural(unused.length, `unused ${w.group}`, `unused ${w.groups}`)}
    </button>
  );
  const sortBy = (k: Key) => {
    setAscending(k === key ? !ascending : true);
    setKey(k);
  };
  const pick = (k: Key) => {
    setKey(k);
    setAscending(true);
  };
  const head = (
    <div className="sp-bp-head">
      <Order sortKey={key} ascending={ascending} onPick={pick} />
      <span className="sp-muted">
        Lowest – <b>median</b> – highest over each {w.unit}'s last attempt
        {read.partial && read.tasks?.length ? `, over the first ${read.tasks.length} ${w.units}` : ""}
      </span>
    </div>
  );
  const foot = (
    <>
      {waste.map((line) => (
        <p key={line} className="sp-note">
          {line}
        </p>
      ))}
      <p className="sp-muted">
        Each range runs from the lowest to the highest {w.unit}, the tick at the median, the end line at the limit; amber when the
        highest is above 90 % of it, grey when all are under 25 %. From sacct once a {w.unit} has ended, before that from the engine's
        trace or benchmark. Asked: the most common value; "vary" when the {w.units} asked for different CPUs, memory or time limits.
      </p>
    </>
  );
  if (phone) {
    return (
      <section className="sp-runs" aria-label={label}>
        {head}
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
            {COLUMNS.filter((c) => c.key !== "name").flatMap((c) => [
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
        <ul id={unusedList} className="sp-cards-list" aria-label={label}>
          {rows.map(({ p, s }) => {
            const r = ranges(p, s, top);
            const fact = (k: string, v: ReactNode) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            );
            return (
              <li key={p.process} className="sp-row-card">
                <Show p={p} w={w} onShow={onShow} />
                <dl className="sp-card-facts">
                  {fact(w.Units, <Tasks p={p} w={w} />)}
                  {fact("Duration", r.duration)}
                  {fact("Peak memory", r.memory)}
                  {fact("CPU used", r.cpu)}
                </dl>
              </li>
            );
          })}
        </ul>
        {unusedToggle}
        {foot}
      </section>
    );
  }
  return (
    <section className="sp-runs" aria-label={label}>
      {head}
      <div className="sp-table-wrap">
        <table id={unusedList} className="sp-table" data-density="compact" aria-label={label}>
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" aria-sort={c.key === key ? (ascending ? "ascending" : "descending") : undefined}>
                  <button type="button" className="sp-sort" data-on={c.key === key || undefined} aria-label={`Sort by ${c.label(w)}`} onClick={() => sortBy(c.key)}>
                    <span>
                      {c.label(w)}
                      {SUB[c.key] && <span className="sp-muted">{SUB[c.key]}</span>}
                    </span>
                    <Icon name={c.key === key ? (ascending ? "sortUp" : "sortDown") : "sortBoth"} />
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, s }) => {
              const r = ranges(p, s, top);
              return (
                <tr key={p.process}>
                  <td>
                    <Show p={p} w={w} onShow={onShow} />
                  </td>
                  <td>
                    <Tasks p={p} w={w} />
                  </td>
                  <td>{r.duration}</td>
                  <td>{r.memory}</td>
                  <td>{r.cpu}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {unusedToggle}
      {foot}
    </section>
  );
}
