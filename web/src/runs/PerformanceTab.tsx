import { Button } from "@mantine/core";
import { useEffect, useId, useRef, useState } from "react";
import { type PerfMetric, type PerfProcess, type PerfTask, type RunDetail, type RunPerformance, getPerformance } from "../api";
import { Icon, type IconName } from "../icons";
import { useFrames } from "../live";
import { usePhone } from "../shell/layout";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard } from "../shell/ui";
import { PerformanceChart, StatsTable } from "./PerformanceChart";
import {
  METRIC_CHUNKS,
  METRIC_WORDS,
  OF_REQUEST,
  PERF_TABS,
  type PerfTab,
  SUB_CHOICES,
  type Scale,
  TAB_METRICS,
  formatMetric,
  hasMetric,
  mergeStats,
  sourceSummary,
  sourceWords,
  toCsv,
} from "./performance";
import { bytes } from "./resources";
import { NameTip, ProcessName } from "./RunState";
import { PillTabs } from "./RunVisuals";
import { formatDuration, isTerminal, lastSegment, plural, words } from "./stateWord";
import "./performance.css";

// The Performance tab of a run (ui-spec §4.12; board Proposal-Performance-A, inbox #194): one
// control bar, the waste lines, the distribution per process or rule with Chart | Table, then the
// table. The values are `GET /runs/{id}/performance`'s (api §5.5).

type Words = ReturnType<typeof words>;
type Attempts = "last" | "all";

/** A live run is read again at most this often (ui-spec §4.12). */
export const PERF_READ_MS = 30_000;
const WASTE_SHOWN = 3;

const TABS: Record<PerfTab, { label: string; icon: IconName }> = {
  cpu: { label: "CPU", icon: "cpu" },
  memory: { label: "Memory", icon: "memory" },
  time: { label: "Time", icon: "clock" },
  wait: { label: "Wait", icon: "history" },
  io: { label: "I/O", icon: "sortBoth" },
};

type Stats = Omit<RunPerformance, "points">;

/** The run's measures: every metric's stats (three reads of four), and apart from them the points
 * of the metric drawn. Read again on `tick` (a live run's frames, Refresh) and when `changed`
 * does (the run ends, sacct answers); what is shown stays until the new answer is there. */
function usePerformance(runId: string, metric: PerfMetric | null, attempts: Attempts, changed: string, tick: number) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [points, setPoints] = useState<{ metric: PerfMetric; answer: NonNullable<RunPerformance["points"]> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pointsError, setPointsError] = useState(false);
  const [readAt, setReadAt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all(METRIC_CHUNKS.map((metrics) => getPerformance(runId, { metrics, points: false, attempts }, controller.signal)))
      .then((answers) => {
        setStats({ ...answers[0], processes: mergeStats(answers.map((a) => a.processes)) });
        setError(null);
        setReadAt(Date.now());
      })
      .catch((e: Error) => controller.signal.aborted || setError(e.message));
    return () => controller.abort();
  }, [runId, attempts, changed, tick]);
  useEffect(() => {
    if (!metric) return;
    const controller = new AbortController();
    getPerformance(runId, { metrics: [metric], points: true, attempts }, controller.signal)
      .then((a) => {
        setPoints(a.points ? { metric, answer: a.points } : null);
        setPointsError(false);
      })
      .catch(() => controller.signal.aborted || setPointsError(true));
    return () => controller.abort();
  }, [runId, metric, attempts, changed, tick]);
  return { stats, points: points?.metric === metric ? points.answer : null, pointsError, error, readAt };
}

function Updated({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="sp-muted">Updated {Math.max(0, Math.round((now - at) / 1000))} s ago</span>;
}

function Radios<K extends string>({ legend, value, options, onChange, disabled, why }: { legend: string; value: K; options: { key: K; label: string; off?: boolean }[]; onChange: (k: K) => void; disabled?: boolean; why?: string }) {
  const name = useId();
  const reason = useId();
  return (
    <fieldset className="sp-perf-radios" disabled={disabled} aria-describedby={why ? reason : undefined}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.key}>
          <input type="radio" name={name} checked={value === o.key} disabled={o.off} onChange={() => onChange(o.key)} />
          {o.label}
        </label>
      ))}
      {why && (
        <span id={reason} className="sp-muted">
          {why}
        </span>
      )}
    </fieldset>
  );
}

/** "48 tasks of FASTQC used under 25 % of their memory", once each, above the chart. */
function Waste({ processes, w, attempts, onShow }: { processes: PerfProcess[]; w: Words; attempts: Attempts; onShow: (process: string) => void }) {
  const [all, setAll] = useState(false);
  const list = useId();
  const lines = processes.flatMap((p) => p.waste.map((line) => ({ p, ...line })));
  if (!lines.length) return null;
  const more = lines.length - WASTE_SHOWN;
  return (
    <div className="sp-perf-waste">
      <ul id={list} aria-label="Waste">
        {(all ? lines : lines.slice(0, WASTE_SHOWN)).map(({ p, metric, below, jobs }) => {
          const what = metric === "mem_eff" ? "memory" : "CPUs";
          const peak = p.stats.peak_rss_bytes?.median;
          const eff = p.stats.cpu_eff?.median;
          const median =
            metric === "mem_eff"
              ? peak !== undefined && `median ${bytes(Math.round(peak))}${p.requested.mem_bytes === null ? "" : ` of ${bytes(p.requested.mem_bytes)}`}`
              : eff !== undefined && `median ${formatMetric("cpu_eff", eff)}${p.requested.cpus === null ? "" : ` of ${plural(p.requested.cpus, "CPU", "CPUs")}`}`;
          return (
            <li key={`${p.process_or_rule}:${metric}`}>
              <Icon name="warn" />
              <span>
                <b>
                  {attempts === "all" ? plural(jobs, "attempt", "attempts") : plural(jobs, w.unit, w.units)} of <span className="sp-mono">{lastSegment(p.process_or_rule)}</span>
                </b>{" "}
                used under {Math.round(below * 100)} % of {jobs === 1 ? "its" : "their"} {what}
                {median ? <span className="sp-perf-median"> · {median}</span> : null}
              </span>
              <Button variant="default" size="xs" aria-label={`Show ${w.units} of ${p.process_or_rule}, low ${what} use`} onClick={() => onShow(p.process_or_rule)}>
                Show {w.units}
              </Button>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <button type="button" className="sp-link-button" aria-expanded={all} aria-controls={list} onClick={() => setAll(!all)}>
          {all ? "Show fewer waste lines" : `Show ${more} more waste ${more === 1 ? "line" : "lines"}`}
        </button>
      )}
    </div>
  );
}

/** The lowest and highest job of the metric drawn, each a button that opens it. */
function Extreme({ p, task, end, onJob }: { p: PerfProcess; task: PerfTask; end: "Lowest" | "Highest"; onJob: (process: string, taskId: string) => void }) {
  const tag = task.tag ?? task.task_id.slice(-6);
  return (
    <button type="button" className="sp-link-button sp-mono" aria-label={`${end} of ${p.process_or_rule}: ${tag}`} onClick={() => onJob(p.process_or_rule, task.task_id)}>
      {tag}
    </button>
  );
}

const pair = (p: PerfProcess, metric: PerfMetric) => {
  const s = p.stats[metric];
  return s ? `${formatMetric(metric, s.median)} · ${formatMetric(metric, s.max)}` : "—";
};

const COLUMNS: PerfMetric[] = ["cpu_percent", "cpu_eff", "peak_rss_bytes", "mem_eff", "realtime_s", "time_eff", "wait_s", "read_bytes", "write_bytes"];

function asked(r: PerfProcess["requested"]): string {
  const parts = [r.cpus === null ? null : plural(r.cpus, "CPU", "CPUs"), r.mem_bytes === null ? null : bytes(r.mem_bytes), r.time_limit_s === null ? null : formatDuration(r.time_limit_s)].filter(Boolean);
  return parts.length ? `${parts.join(" · ")}${r.varies ? " · vary" : ""}` : "—";
}

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function ProcessesCard({ runId, processes, metric, w, onShow, onJob }: { runId: string; processes: PerfProcess[]; metric: PerfMetric; w: Words; onShow: (process: string) => void; onJob: (process: string, taskId: string) => void }) {
  const phone = usePhone();
  const [order, setOrder] = useState<"pipeline" | "name">("pipeline");
  const rows = [...processes].sort((a, b) => (order === "name" ? lastSegment(a.process_or_rule).localeCompare(lastSegment(b.process_or_rule)) : a.pipeline_order - b.pipeline_order));
  const name = (p: PerfProcess) => (
    <NameTip label={p.process_or_rule}>
      <button type="button" className="sp-link-button sp-open" aria-label={`${p.process_or_rule}, ${plural(p.jobs.total, w.unit, w.units)}`} onClick={() => onShow(p.process_or_rule)}>
        <ProcessName name={p.process_or_rule} />
      </button>
    </NameTip>
  );
  const extremes = (p: PerfProcess) => {
    const s = p.stats[metric];
    return s ? (
      <span className="sp-perf-extremes">
        <Extreme p={p} task={s.min_task} end="Lowest" onJob={onJob} /> · <Extreme p={p} task={s.max_task} end="Highest" onJob={onJob} />
      </span>
    ) : (
      "—"
    );
  };
  const header = (m: PerfMetric) => `${METRIC_WORDS[m]}, median · max`;
  return (
    <SectionCard
      title={w.Groups}
      icon="table"
      section="runs"
      collapsible
      actions={
        <>
          <Radios
            legend="Order"
            value={order}
            options={[
              { key: "pipeline", label: "Pipeline order" },
              { key: "name", label: "A to Z" },
            ]}
            onChange={setOrder}
          />
          <Button variant="default" leftSection={<Icon name="download" size="button" />} onClick={() => download(`${runId}-performance.csv`, toCsv(w.group, rows))}>
            Download CSV
          </Button>
        </>
      }
    >
      {phone ? (
        <ul className="sp-cards-list" aria-label={w.Groups}>
          {rows.map((p) => (
            <li key={p.process_or_rule} className="sp-row-card">
              {name(p)}
              <dl className="sp-perf-facts">
                {(
                  [
                    [`${w.Units} measured`, `${p.measured} / ${p.jobs.total}`],
                    ["Source", sourceWords(p.sources)],
                    ["Requested", asked(p.requested)],
                    ...COLUMNS.map((m) => [header(m), pair(p, m)]),
                    [`Lowest · highest, ${METRIC_WORDS[metric].toLowerCase()}`, extremes(p)],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k as string}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <div className="sp-table-wrap">
          <table className="sp-table sp-perf-table" data-density="compact" aria-label={`${w.Groups} of the run`}>
            <thead>
              <tr>
                <th scope="col">{w.Group}</th>
                <th scope="col">{w.Units} measured</th>
                <th scope="col">Source</th>
                <th scope="col">Requested</th>
                {COLUMNS.map((m) => (
                  <th key={m} scope="col">
                    {METRIC_WORDS[m]}
                    <span className="sp-muted">median · max</span>
                  </th>
                ))}
                <th scope="col">
                  Lowest · highest<span className="sp-muted">{METRIC_WORDS[metric].toLowerCase()}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.process_or_rule}>
                  <td>{name(p)}</td>
                  <td>
                    {p.measured} / {p.jobs.total}
                  </td>
                  <td>{sourceWords(p.sources)}</td>
                  <td>{asked(p.requested)}</td>
                  {COLUMNS.map((m) => (
                    <td key={m}>{pair(p, m)}</td>
                  ))}
                  <td>{extremes(p)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  );
}

/** Why an ended run has no measure at all. */
function noneReason(run: RunDetail, stats: Stats, w: Words): string {
  if (stats.total === 0) return stats.cached > 0 ? `Its ${w.units} were cached, so none ran here.` : `No ${w.unit} of this run ran to its end.`;
  if (run.workflow.engine !== "snakemake") return "The engine reported no measure for them.";
  return run.environment?.executor === "slurm"
    ? "SLURM accounting has given no measure: add a `benchmark:` to the rule to measure it."
    : "These jobs have no measures: add a `benchmark:` to the rule, or run on SLURM.";
}

export function PerformanceTab({
  run,
  accounting,
  metric: asked_,
  onMetric,
  onShow,
  onJob,
}: {
  run: RunDetail;
  /** The page's count of jobs sacct has not answered: a change reads again (FU-P3-119). */
  accounting: number;
  metric?: PerfTab;
  onMetric: (tab: PerfTab) => void;
  /** The Tasks tab on one process. */
  onShow: (process: string) => void;
  /** One job, opened in the Tasks tab. */
  onJob: (process: string, taskId: string) => void;
}) {
  const w = words(run.workflow.engine);
  const phone = usePhone();
  const active = !isTerminal(run.state);
  const [sub, setSub] = useState<Partial<Record<PerfTab, PerfMetric>>>({});
  const [scale, setScale] = useState<Scale>("used");
  const [attempts, setAttempts] = useState<Attempts>("last");
  const [view, setView] = useState<"chart" | "table">("chart");
  const [tick, setTick] = useState(0);

  // the metric drawn follows from the stats already read: kept in a state the read depends on
  const [drawn, setDrawn] = useState<PerfMetric | null>(null);
  const { stats, points, pointsError, error, readAt } = usePerformance(run.id, drawn, attempts, `${run.state}:${accounting}`, tick);
  const processes = stats?.processes ?? [];
  const shown = PERF_TABS.filter((t) => TAB_METRICS[t].some((m) => hasMetric(processes, m)));
  const tab = [asked_, "memory" as const, shown[0]].find((t) => t && shown.includes(t)) ?? null;
  const choice = tab ? SUB_CHOICES[tab] : undefined;
  const used = tab ? (choice ? (choice.options.find((o) => o.metric === sub[tab] && hasMetric(processes, o.metric)) ?? choice.options.find((o) => hasMetric(processes, o.metric)) ?? choice.options[0]).metric : TAB_METRICS[tab][0]) : null;
  const ofRequest = used ? OF_REQUEST[used] : undefined;
  const percentOff = !ofRequest || !hasMetric(processes, ofRequest);
  const metric = used ? (scale === "request" && !percentOff ? ofRequest! : used) : null;
  useEffect(() => setDrawn(metric), [metric]);

  // a live run: a frame reads again, at most every PERF_READ_MS and only while the page is seen
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef(Date.now());
  if (readAt) last.current = Math.max(last.current, readAt);
  useFrames(
    () => {
      if (timer.current || document.visibilityState === "hidden") return;
      timer.current = setTimeout(
        () => {
          timer.current = null;
          last.current = Date.now();
          setTick((t) => t + 1);
        },
        Math.max(0, PERF_READ_MS - (Date.now() - last.current)),
      );
    },
    run.id,
    active,
  );
  useEffect(() => () => clearTimeout(timer.current ?? undefined), []);

  const refresh = () => setTick((t) => t + 1);
  const unreadable = error && <ErrorPanel onRetry={refresh}>Performance could not be read: {error}</ErrorPanel>;
  if (!stats) {
    return <div className="sp-runs">{unreadable || <SkeletonRows rows={4} label="Loading performance…" />}</div>;
  }
  const refreshRow = (
    <div className="sp-perf-refresh">
      {active && <Updated at={readAt} />}
      <Button variant="default" leftSection={<Icon name="reload" size="button" />} onClick={refresh}>
        Refresh
      </Button>
    </div>
  );
  const notes = (
    <>
      {stats.pending_accounting > 0 && (
        <p className="sp-note">
          {plural(stats.pending_accounting, `${w.unit} is`, `${w.units} are`)} waiting for SLURM accounting{active ? "" : " at the run's end"}; the numbers may change.
        </p>
      )}
      {stats.cached > 0 && (
        <p className="sp-note">
          {plural(stats.cached, `${w.unit} was`, `${w.units} were`)} cached; their measures are not in this run.
          {run.parent_run_id && (
            <>
              {" "}
              <a href={`/runs/${run.parent_run_id}?tab=performance`}>Performance of the run it resumed</a>
            </>
          )}
        </p>
      )}
      {run.origin === "cli-observed" && <p className="sp-note">Started from a terminal: Spectio has only the engine's own measures.</p>}
    </>
  );
  if (!tab || !metric || !used) {
    return (
      <div className="sp-runs">
        {unreadable}
        <EmptyState icon="chart">{active ? `Performance appears once a run has finished ${w.units}.` : `This run has no measured ${w.units}. ${noneReason(run, stats, w)}`}</EmptyState>
        {notes}
        {refreshRow}
      </div>
    );
  }
  const unit = attempts === "all" ? "attempts" : w.units;
  const panel = `perf-metric-panel-${tab}`;
  return (
    <div className="sp-runs sp-perf">
      {unreadable}
      <div className="sp-perf-controls">
        <PillTabs id="perf-metric" label="Metric" value={tab} onChange={onMetric} tabs={shown.map((t) => ({ key: t, ...TABS[t] }))} />
        {choice && (
          <Radios
            legend={choice.legend}
            value={used}
            options={choice.options.map((o) => ({ key: o.metric, label: o.label, off: !hasMetric(processes, o.metric) }))}
            onChange={(m) => setSub({ ...sub, [tab]: m })}
          />
        )}
        <Radios
          legend="Show"
          value={metric === used ? "used" : "request"}
          options={[
            { key: "used", label: "Used" },
            { key: "request", label: "% of request" },
          ]}
          onChange={setScale}
          disabled={percentOff}
          why={percentOff ? "No request for this metric" : undefined}
        />
        <Radios
          legend="Count"
          value={attempts}
          options={[
            { key: "last", label: "Last attempt" },
            { key: "all", label: "Every attempt" },
          ]}
          onChange={setAttempts}
        />
      </div>
      <div className="sp-perf-status">
        <span role="status">
          {stats.measured} of {stats.total} {unit} measured
          {sourceSummary(processes) && ` · ${sourceSummary(processes)}`}
        </span>
        {refreshRow}
      </div>
      {PERF_TABS.filter((t) => t !== tab).map((t) => (
        <div key={t} role="tabpanel" id={`perf-metric-panel-${t}`} aria-labelledby={`perf-metric-${t}`} hidden />
      ))}
      <div role="tabpanel" id={panel} aria-labelledby={`perf-metric-${tab}`} className="sp-runs">
        {notes}
        {stats.processes_truncated && <p className="sp-note">Showing the first {processes.length} {w.groups} in pipeline order.</p>}
        <Waste processes={processes} w={w} attempts={attempts} onShow={onShow} />
        <SectionCard
          title={`${METRIC_WORDS[metric]} per ${w.group}`}
          icon="chart"
          section="runs"
          description={`${plural(processes.length, w.group, w.groups)} · ${stats.total} ${unit} · pipeline order`}
          collapsible
          actions={
            <PillTabs
              id="perf-view"
              label={`${METRIC_WORDS[metric]} per ${w.group}: view`}
              value={view}
              onChange={setView}
              tabs={[
                { key: "chart", label: "Chart", icon: "chart" },
                { key: "table", label: "Table", icon: "table" },
              ]}
            />
          }
        >
          <div role="tabpanel" id="perf-view-panel-chart" aria-labelledby="perf-view-chart" hidden={view !== "chart"}>
            {view === "chart" && <PerformanceChart processes={processes} metric={metric} points={points} w={w} phone={phone} />}
            {pointsError && view === "chart" && <p className="sp-muted">The {w.unit} points could not be read.</p>}
          </div>
          <div role="tabpanel" id="perf-view-panel-table" aria-labelledby="perf-view-table" hidden={view !== "table"}>
            {view === "table" && <StatsTable processes={processes} metric={metric} w={w} />}
          </div>
        </SectionCard>
        <ProcessesCard runId={run.id} processes={processes} metric={metric} w={w} onShow={onShow} onJob={onJob} />
      </div>
    </div>
  );
}
