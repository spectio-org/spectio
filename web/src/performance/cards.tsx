// The cards of the Performance page (ui-spec §4.12; board Proposal-Performance-A): the
// distribution per process over runs, the trend over time, the efficiency per partition and the
// jobs. Each chart has its Table view; a value nobody measured reads so, never 0.
import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useId, useState } from "react";
import type { PerfAttempt, PerfGroup, PerfMetric, PerfProcess, PerfRunTask, PerfSummary } from "../api";
import { Icon } from "../icons";
import { Disclosure } from "../runs/Disclosure";
import { METRIC_WORDS, axisOf, SOURCE_WORDS, cell, formatMetric, sourceSummary, sourceWords } from "../runs/performance";
import { PerformanceChart, StatsTable } from "../runs/PerformanceChart";
import { Facts, download } from "../runs/PerformanceControls";
import { bytes } from "../runs/resources";
import { ProcessName } from "../runs/RunState";
import { PillTabs } from "../runs/RunVisuals";
import { formatDuration, lastSegment, plural, words } from "../runs/stateWord";
import { SectionCard } from "../shell/ui";
import type { AttemptSort } from "./across";

/** The page says "jobs" for both engines (ui-spec §4.12). */
export const PAGE_WORDS = { ...words(null), unit: "job", units: "jobs", Unit: "Job", Units: "Jobs", group: "process or rule", groups: "processes or rules", Group: "Process or rule", Groups: "Processes or rules" } as unknown as ReturnType<typeof words>;

export const count = (n: number) => n.toLocaleString("en-GB");
const BOXES = 30;
const TOP = 20;
const LINES = 8;

export type View = "chart" | "table";

/** A card with its Chart | Table pair. */
function ChartCard({ id, title, description, view, onView, chart, table }: { id: string; title: string; description: string; view: View; onView: (v: View) => void; chart: ReactNode; table: ReactNode }) {
  return (
    <SectionCard
      title={title}
      icon="chart"
      section="performance"
      description={description}
      collapsible
      actions={
        <PillTabs
          id={id}
          label={`${title}: view`}
          value={view}
          onChange={onView}
          tabs={[
            { key: "chart", label: "Chart", icon: "chart" },
            { key: "table", label: "Table", icon: "table" },
          ]}
        />
      }
    >
      <div role="tabpanel" id={`${id}-panel-chart`} aria-labelledby={`${id}-chart`} hidden={view !== "chart"}>
        {view === "chart" && chart}
      </div>
      <div role="tabpanel" id={`${id}-panel-table`} aria-labelledby={`${id}-table`} hidden={view !== "table"}>
        {view === "table" && table}
      </div>
    </SectionCard>
  );
}

const Truncated = ({ summary }: { summary: PerfSummary }) => (summary.truncated ? <p className="sp-note">Showing the {summary.groups.length} largest groups.</p> : null);

/** One job of a run, opened in that run's job list. */
function JobLink({ task, label, name }: { task: PerfRunTask; label?: string; name: string }) {
  return (
    <Link to="/runs/$id" params={{ id: task.run_id }} search={{ tab: "tasks", t: task.task_id } as never} className="sp-text-link sp-mono" aria-label={name}>
      {label ?? task.tag ?? task.task_id.slice(-6)}
    </Link>
  );
}

const NONE = { cpus: null, mem_bytes: null, time_limit_s: null, varies: false };

/** A summary's groups by process as the chart and its table read them. */
function asProcess(g: PerfGroup, i: number): PerfProcess {
  return {
    process_or_rule: g.key.process_or_rule ?? "not recorded",
    stage_id: null,
    pipeline_order: g.pipeline_order ?? i,
    n: g.n,
    measured: g.n,
    jobs: { done: g.n, total: g.n },
    sources: g.sources,
    requested: NONE,
    stats: g.stats,
    waste: [],
  };
}

export function Distribution({ summary, metric, byPipeline, phone, view, onView, onPick }: { summary: PerfSummary; metric: PerfMetric; byPipeline: boolean; phone: boolean; view: View; onView: (v: View) => void; onPick: (process: string) => void }) {
  const [all, setAll] = useState(false);
  // largest first as answered; one pipeline reads in its own order
  let processes = summary.groups.map(asProcess);
  if (byPipeline) processes = [...processes].sort((a, b) => a.pipeline_order - b.pipeline_order);
  const most = phone ? 8 : byPipeline ? BOXES : TOP;
  const shown = all ? processes : processes.slice(0, most);
  const sources = sourceSummary(processes);
  const measured = shown.some((p) => p.stats[metric]);
  const task = (p: PerfProcess, end: "Lowest" | "Highest") => {
    const s = summary.groups.find((g) => (g.key.process_or_rule ?? "not recorded") === p.process_or_rule)?.stats[metric];
    const found = s && (end === "Lowest" ? s.min_task : s.max_task);
    return found ? <JobLink task={found} name={`${end} of ${p.process_or_rule}: ${found.tag ?? found.task_id.slice(-6)}`} /> : "—";
  };
  return (
    <ChartCard
      id="perf-dist"
      title={`${METRIC_WORDS[metric]} per process, over runs`}
      description={`${plural(processes.length, PAGE_WORDS.group, PAGE_WORDS.groups)} · ${count(summary.totals.jobs)} jobs`}
      view={view}
      onView={onView}
      chart={
        <>
          {measured ? <PerformanceChart processes={shown} metric={metric} points={null} w={PAGE_WORDS} phone={phone} onPick={onPick} across /> : <p className="sp-empty">No job here has a measure of {METRIC_WORDS[metric].toLowerCase()}.</p>}
          {sources && <p className="sp-muted">Sources: {sources.replace("mixed sources: ", "")}</p>}
          {processes.length > most && (
            <button type="button" className="sp-link-button" aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? "Show fewer" : `Show all ${processes.length}`}
            </button>
          )}
        </>
      }
      table={
        <StatsTable
          processes={shown}
          metric={metric}
          w={PAGE_WORDS}
          name={(p) => (
            <button type="button" className="sp-link-button" aria-label={`Filter on ${p.process_or_rule}`} onClick={() => onPick(p.process_or_rule)}>
              <ProcessName name={p.process_or_rule} />
            </button>
          )}
          extra={[
            { head: "Source", cell: (p) => sourceWords(p.sources) },
            { head: "Lowest", cell: (p) => task(p, "Lowest") },
            { head: "Highest", cell: (p) => task(p, "Highest") },
          ]}
        />
      }
    />
  );
}

export function DistributionNotes({ summary, byPipeline }: { summary: PerfSummary; byPipeline: boolean }) {
  return (
    <>
      <Truncated summary={summary} />
      {!byPipeline && summary.groups.length > TOP && <p className="sp-note">Showing the {TOP} processes or rules with the most jobs. Pick a pipeline to see all of its own.</p>}
    </>
  );
}

const periodWords = (start: string, period: "hour" | "day" | "week") =>
  new Date(start).toLocaleString("en-GB", period === "hour" ? { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });

interface Line {
  name: string;
  n: number;
  points: { start: string; n: number; value: number }[];
}

/** The groups by process and period as one line per process, most jobs first. */
function linesOf(summary: PerfSummary, metric: PerfMetric): Line[] {
  const found = new Map<string, Line>();
  for (const g of summary.groups) {
    const name = g.key.process_or_rule ?? "not recorded";
    const line = found.get(name) ?? { name, n: 0, points: [] };
    found.set(name, line);
    line.n += g.n;
    const value = g.stats[metric]?.median;
    if (value !== undefined && g.key.period_start) line.points.push({ start: g.key.period_start, n: g.stats[metric]!.n, value });
  }
  for (const line of found.values()) line.points.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  return [...found.values()].filter((l) => l.points.length).sort((a, b) => b.n - a.n);
}

/** Where each end label sits, in percent from the top: at its line's end, pushed apart. */
function labelTops(ends: number[], gap: number): number[] {
  const order = ends.map((y, i) => [y, i]).sort((a, b) => a[0] - b[0]);
  const out: number[] = [];
  let floor = 0;
  for (const [y, i] of order) {
    out[i] = Math.max(y, floor);
    floor = out[i] + gap;
  }
  const over = Math.max(0, floor - gap - 100);
  return out.map((y) => y - over);
}

function TrendChart({ lines, metric, period, phone }: { lines: Line[]; metric: PerfMetric; period: "hour" | "day" | "week"; phone: boolean }) {
  const [picked, setPicked] = useState("");
  const select = useId();
  const all = lines.flatMap((l) => l.points);
  const axis = axisOf(metric, Math.max(...all.map((p) => p.value)));
  const best = all.reduce((a, b) => (b.value > a.value ? b : a));
  const owner = lines.find((l) => l.points.includes(best))!;
  const caption = (
    <figcaption>
      <span>
        Median {METRIC_WORDS[metric].toLowerCase()} per {period}, {plural(lines.length, "process or rule", "processes or rules")}; highest:{" "}
        <b>
          {lastSegment(owner.name)}, {formatMetric(metric, best.value)} on {periodWords(best.start, period)}
        </b>
        .
      </span>
    </figcaption>
  );
  if (phone) {
    const line = lines.find((l) => l.name === picked) ?? lines[0];
    return (
      <figure className="sp-perf-chart">
        <label htmlFor={select}>Process or rule</label>
        <select id={select} className="sp-pf-input" value={line.name} onChange={(e) => setPicked(e.target.value)}>
          {lines.map((l) => (
            <option key={l.name} value={l.name}>
              {lastSegment(l.name)}
            </option>
          ))}
        </select>
        <ul className="sp-pf-bars" aria-label={`Last periods of ${line.name}`}>
          {line.points
            .slice(-7)
            .reverse()
            .map((p) => (
              <li key={p.start}>
                <span>{periodWords(p.start, period)}</span>
                <span className="sp-pf-track" aria-hidden="true">
                  <span style={{ width: `${(p.value / axis.max) * 100}%` }} />
                </span>
                <b>{formatMetric(metric, p.value)}</b>
              </li>
            ))}
        </ul>
        {caption}
      </figure>
    );
  }
  const times = all.map((p) => Date.parse(p.start));
  const from = Math.min(...times);
  const span = Math.max(...times) - from;
  const x = (start: string) => (span ? ((Date.parse(start) - from) / span) * 96 + 2 : 50);
  const y = (value: number) => 100 - (value / axis.max) * 100;
  const tops = labelTops(lines.map((l) => y(l.points[l.points.length - 1].value)), 9);
  const ticks = [...new Set(all.map((p) => p.start))].sort((a, b) => Date.parse(a) - Date.parse(b));
  const every = Math.ceil(ticks.length / 6);
  return (
    <figure className="sp-perf-chart">
      <div className="sp-pf-trend" aria-hidden="true">
        <div className="sp-pf-yaxis">
          {axis.ticks.map((t) => (
            <span key={t} style={{ top: `${y(t)}%` }}>
              {formatMetric(metric, t)}
            </span>
          ))}
        </div>
        <div className="sp-pf-area">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            {axis.ticks.map((t) => (
              <line key={t} className="sp-pf-grid" x1="0" x2="100" y1={y(t)} y2={y(t)} />
            ))}
            {lines.map((l, i) => (
              <polyline key={l.name} data-series={i % LINES} points={l.points.map((p) => `${x(p.start)},${y(p.value)}`).join(" ")} />
            ))}
          </svg>
          {lines.map((l, i) => l.points.map((p) => <span key={`${l.name}:${p.start}`} className="sp-pf-mark" data-series={i % LINES} style={{ left: `${x(p.start)}%`, top: `${y(p.value)}%` }} />))}
        </div>
        <div className="sp-pf-ends">
          {lines.map((l, i) => (
            <span key={l.name} style={{ top: `${tops[i]}%` }}>
              <i className="sp-pf-mark" data-series={i % LINES} />
              <span className="sp-mono">{lastSegment(l.name)}</span>
            </span>
          ))}
        </div>
        <div className="sp-pf-xaxis">
          {ticks
            .filter((_, i) => i % every === 0)
            .map((t) => (
              <span key={t} style={{ left: `${x(t)}%` }}>
                {periodWords(t, period)}
              </span>
            ))}
        </div>
      </div>
      {caption}
    </figure>
  );
}

export function Trend({ summary, metric, period, phone, view, onView }: { summary: PerfSummary; metric: PerfMetric; period: "hour" | "day" | "week"; phone: boolean; view: View; onView: (v: View) => void }) {
  const [more, setMore] = useState(false);
  const lines = linesOf(summary, metric);
  // on the phone one process is drawn at a time, so all are offered
  const shown = more || (phone && view === "chart") ? lines : lines.slice(0, LINES);
  const none = <p className="sp-empty">No job here has a measure of {METRIC_WORDS[metric].toLowerCase()}.</p>;
  return (
    <ChartCard
      id="perf-trend"
      title="Trend over time"
      description={`Median per ${period} · ${shown.length} of ${plural(lines.length, "process or rule", "processes or rules")}`}
      view={view}
      onView={onView}
      chart={
        lines.length ? (
          <>
            <TrendChart lines={shown} metric={metric} period={period} phone={phone} />
            {!phone && lines.length > LINES && (
              <button type="button" className="sp-link-button" aria-expanded={more} onClick={() => setMore(!more)}>
                {more ? "Show fewer" : `Show ${lines.length - LINES} more`}
              </button>
            )}
            <Truncated summary={summary} />
          </>
        ) : (
          none
        )
      }
      table={
        lines.length ? (
          <>
            <div className="sp-table-wrap sp-pf-scroll" tabIndex={0} role="region" aria-label="Trend, table">
              <table className="sp-table" data-density="compact" aria-label="Trend over time">
                <thead>
                  <tr>
                    {[period === "hour" ? "Hour" : period === "week" ? "Week of" : "Day", "Process or rule", "n", `Median ${METRIC_WORDS[metric].toLowerCase()}`].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {shown
                    .flatMap((l) => l.points.map((p) => ({ ...p, name: l.name })))
                    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
                    .map((p) => (
                      <tr key={`${p.name}:${p.start}`}>
                        <td>{periodWords(p.start, period)}</td>
                        <td>
                          <ProcessName name={p.name} />
                        </td>
                        <td>{p.n}</td>
                        <td>{formatMetric(metric, p.value)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
            <Truncated summary={summary} />
          </>
        ) : (
          none
        )
      }
    />
  );
}

const EFFICIENCIES = [
  { metric: "cpu_eff", label: "CPU efficiency" },
  { metric: "mem_eff", label: "Memory efficiency" },
] as const;

export function Partitions({ summary, view, onView }: { summary: PerfSummary; view: View; onView: (v: View) => void }) {
  const rows = summary.groups.map((g) => ({ name: g.key.partition ?? "no partition recorded", g }));
  const highest = Math.max(1, ...rows.flatMap((r) => EFFICIENCIES.map((e) => r.g.stats[e.metric]?.median ?? 0)));
  const lowest = rows
    .flatMap((r) => EFFICIENCIES.flatMap((e) => (r.g.stats[e.metric] ? [{ name: r.name, label: e.label, value: r.g.stats[e.metric]!.median }] : [])))
    .sort((a, b) => a.value - b.value)[0];
  return (
    <ChartCard
      id="perf-eff"
      title="Efficiency by partition"
      description="Median CPU and memory efficiency, % of request"
      view={view}
      onView={onView}
      chart={
        <figure className="sp-perf-chart">
          <ul className="sp-pf-parts" aria-label="Efficiency by partition">
            {rows.map(({ name, g }) => (
              <li key={name}>
                <b className="sp-mono">{name}</b>
                <ul>
                  {EFFICIENCIES.map((e) => {
                    const s = g.stats[e.metric];
                    return (
                      <li key={e.metric}>
                        <span>{e.label}</span>
                        <span className="sp-pf-track" aria-hidden="true">
                          {s && <span data-kind={e.metric} style={{ width: `${(s.median / highest) * 100}%` }} />}
                        </span>
                        <span>
                          {s ? (
                            <>
                              <b>{formatMetric(e.metric, s.median)}</b> · {plural(s.n, "job", "jobs")}
                            </>
                          ) : (
                            "not measured"
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ul>
          <figcaption>
            <span>
              Median CPU and memory efficiency per partition, {plural(rows.length, "partition", "partitions")}
              {lowest && (
                <>
                  ; lowest:{" "}
                  <b>
                    {lowest.name}, {lowest.label}: {formatMetric("cpu_eff", lowest.value)}
                  </b>
                </>
              )}
              .
            </span>
          </figcaption>
          <Truncated summary={summary} />
        </figure>
      }
      table={
        <div className="sp-table-wrap">
          <table className="sp-table" data-density="compact" aria-label="Efficiency by partition">
            <thead>
              <tr>
                {["Partition", "Jobs", "CPU efficiency, n", "Median", "Mean", "Memory efficiency, n", "Median", "Mean"].map((h, i) => (
                  <th key={i} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ name, g }) => (
                <tr key={name}>
                  <td className="sp-mono">{name}</td>
                  <td>{count(g.n)}</td>
                  {EFFICIENCIES.flatMap((e) => {
                    const s = g.stats[e.metric];
                    return [<td key={`${e.metric}n`}>{s ? s.n : 0}</td>, <td key={`${e.metric}med`}>{formatMetric(e.metric, s?.median)}</td>, <td key={`${e.metric}mean`}>{formatMetric(e.metric, s?.mean)}</td>];
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      }
    />
  );
}

const ended = (a: PerfAttempt) => (a.ended_at ? new Date(a.ended_at.endsWith("Z") || /[+-]\d\d:\d\d$/.test(a.ended_at) ? a.ended_at : `${a.ended_at}Z`).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—");

function asked(a: PerfAttempt): string {
  const parts = [a.cpus === null ? null : plural(a.cpus, "CPU", "CPUs"), a.mem_bytes === null ? null : bytes(a.mem_bytes), a.time_limit_s === null ? null : formatDuration(a.time_limit_s)].filter(Boolean);
  return parts.join(" · ") || "—";
}

const state = (a: PerfAttempt) => a.state.charAt(0).toUpperCase() + a.state.slice(1);
const runName = (a: PerfAttempt) => a.run_name ?? a.run_id.slice(-6);
const MEASURES: PerfMetric[] = ["cpu_percent", "cpu_eff", "peak_rss_bytes", "mem_eff", "realtime_s", "wait_s"];
const SORTS: Partial<Record<string, { sort: AttemptSort; how: string }>> = {
  ended: { sort: "-ended_at", how: "latest first" },
  cpu_eff: { sort: "cpu_eff", how: "lowest first" },
  mem_eff: { sort: "mem_eff", how: "lowest first" },
  peak_rss_bytes: { sort: "-peak_rss_bytes", how: "highest first" },
  realtime_s: { sort: "-realtime_s", how: "longest first" },
  wait_s: { sort: "-wait_s", how: "longest first" },
};
export const SORT_CHOICES: { value: AttemptSort; label: string }[] = Object.entries(SORTS).map(([k, v]) => ({
  value: v!.sort,
  label: `${k === "ended" ? "Ended at" : METRIC_WORDS[k as PerfMetric]}, ${v!.how}`,
}));

/** The rows shown, every value in its raw unit; a missing one stays empty. */
export function attemptsCsv(rows: PerfAttempt[]): string {
  const keys = ["ended_at", "run_id", "run_name", "process_or_rule", "tag", "attempt", "partition", "environment", "pipeline", "pipeline_version", "state", "source", "cpus", "mem_bytes", "time_limit_s", "cpu_percent", "cpu_eff", "peak_rss_bytes", "peak_vmem_bytes", "mem_eff", "realtime_s", "time_eff", "wait_s", "rchar_bytes", "wchar_bytes", "read_bytes", "write_bytes"] as const;
  return [keys.map(cell), ...rows.map((r) => keys.map((k) => cell(r[k])))].map((r) => r.join(",")).join("\n") + "\n";
}

export function Jobs({ rows, more, loadingMore, moreError, sort, phone, onSort, onMore }: { rows: PerfAttempt[]; more: boolean; loadingMore: boolean; moreError: string | null; sort: AttemptSort; phone: boolean; onSort: (s: AttemptSort) => void; onMore: () => void }) {
  const select = useId();
  const job = (a: PerfAttempt) => (
    <JobLink task={{ run_id: a.run_id, task_id: a.task_id, tag: a.tag }} name={`Open job ${a.process_or_rule} ${a.tag ?? a.task_id.slice(-6)} of ${runName(a)}`} />
  );
  const run = (a: PerfAttempt) => (
    <Link to="/runs/$id" params={{ id: a.run_id }} className="sp-text-link">
      {runName(a)}
    </Link>
  );
  const head = (key: string, label: string) => {
    const s = SORTS[key];
    return (
      <th key={key} scope="col" aria-sort={s && s.sort === sort ? (s.sort.startsWith("-") ? "descending" : "ascending") : undefined}>
        {s ? (
          <button type="button" className="sp-pf-sort" title={`Sort, ${s.how}`} aria-label={`${label}: sort, ${s.how}`} onClick={() => onSort(s.sort)}>
            {label}
            {s.sort === sort && <Icon name="chevronDown" />}
          </button>
        ) : (
          label
        )}
      </th>
    );
  };
  return (
    <SectionCard
      title="Jobs"
      icon="table"
      section="performance"
      description={`${count(rows.length)} shown, ${SORT_CHOICES.find((c) => c.value === sort)!.label.toLowerCase()}`}
      collapsible
      actions={
        <Button variant="default" leftSection={<Icon name="download" size="button" />} onClick={() => download("performance-jobs.csv", attemptsCsv(rows))}>
          Download CSV of {count(rows.length)} rows
        </Button>
      }
    >
      {phone ? (
        <>
          <div className="sp-pf-field">
            <label htmlFor={select}>Sort by</label>
            <select id={select} className="sp-pf-input" value={sort} onChange={(e) => onSort(e.target.value as AttemptSort)}>
              {SORT_CHOICES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <ul className="sp-cards-list" aria-label="Jobs">
            {rows.map((a) => (
              <li key={a.attempt_id} className="sp-row-card">
                <span className="sp-row-card-top">
                  <ProcessName name={a.process_or_rule} />
                  {job(a)}
                </span>
                <Facts
                  rows={[
                    ["Run", run(a)],
                    ["Ended at", ended(a)],
                    [METRIC_WORDS.mem_eff, formatMetric("mem_eff", a.mem_eff)],
                    [METRIC_WORDS.peak_rss_bytes, formatMetric("peak_rss_bytes", a.peak_rss_bytes)],
                  ]}
                />
                <Disclosure label="All measures" name={`All measures of ${a.process_or_rule} ${a.tag ?? ""} of ${runName(a)}`}>
                  <Facts
                    rows={[
                      ["State", state(a)],
                      ["Partition", a.partition ?? "—"],
                      ["Source", a.source ? SOURCE_WORDS[a.source] : "—"],
                      ["Requested", asked(a)],
                      ...MEASURES.filter((m) => m !== "mem_eff" && m !== "peak_rss_bytes").map((m) => [METRIC_WORDS[m], formatMetric(m, a[m])] as const),
                    ]}
                  />
                </Disclosure>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="sp-table-wrap sp-pf-scroll" tabIndex={0} role="region" aria-label="Jobs, table">
          <table className="sp-table sp-perf-table" data-density="compact" aria-label="Jobs">
            <thead>
              <tr>
                {head("ended", "Ended at")}
                {head("run", "Run")}
                {head("process", "Process or rule")}
                {head("tag", "Tag")}
                {head("partition", "Partition")}
                {head("state", "State")}
                {head("source", "Source")}
                {head("requested", "Requested")}
                {MEASURES.map((m) => head(m, METRIC_WORDS[m]))}
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.attempt_id}>
                  <td>{ended(a)}</td>
                  <td>{run(a)}</td>
                  <td>
                    <ProcessName name={a.process_or_rule} />
                  </td>
                  <td>{job(a)}</td>
                  <td>{a.partition ?? "—"}</td>
                  <td>{state(a)}</td>
                  <td>{a.source ? SOURCE_WORDS[a.source] : "—"}</td>
                  <td>{asked(a)}</td>
                  {MEASURES.map((m) => (
                    <td key={m}>{formatMetric(m, a[m])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {moreError && <p role="alert">More jobs could not be read: {moreError}</p>}
      {more && (
        <Button variant="default" loading={loadingMore} onClick={onMore}>
          Load more
        </Button>
      )}
    </SectionCard>
  );
}
