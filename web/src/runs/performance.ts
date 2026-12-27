// What the Performance tab of a run computes from `GET /runs/{id}/performance` (ui-spec §4.12,
// api §5.5): which metric a tab, its sub-choice and Used | % of request stand for, its words and
// axis, and the CSV of the table. A missing value is "—", never 0.
import { PERF_METRICS, type PerfMetric, type PerfProcess, type PerfSource, type PerfStats } from "../api";
import { bytes, percent } from "./resources";
import { formatDuration } from "./stateWord";

export const PERF_TABS = ["cpu", "memory", "time", "wait", "io"] as const;
export type PerfTab = (typeof PERF_TABS)[number];
export type Scale = "used" | "request";

/** The metrics of each tab: its sub-choices' "used" values, then the "% of request" one. */
export const TAB_METRICS: Record<PerfTab, PerfMetric[]> = {
  cpu: ["cpu_percent", "cpu_eff"],
  memory: ["peak_rss_bytes", "peak_vmem_bytes", "mem_eff"],
  time: ["realtime_s", "time_eff"],
  wait: ["wait_s"],
  io: ["rchar_bytes", "wchar_bytes"],
};

export const SUB_CHOICES: Partial<Record<PerfTab, { legend: string; options: { metric: PerfMetric; label: string }[] }>> = {
  memory: {
    legend: "Memory",
    options: [
      { metric: "peak_rss_bytes", label: "Resident" },
      { metric: "peak_vmem_bytes", label: "Virtual" },
    ],
  },
  io: {
    legend: "I/O",
    options: [
      { metric: "rchar_bytes", label: "Read" },
      { metric: "wchar_bytes", label: "Written" },
    ],
  },
};

/** The metric a tab, its sub-choice and Used | % of request stand for. */
export function chosenMetric(tab: PerfTab, sub: PerfMetric | undefined, scale: Scale, has: (metric: PerfMetric) => boolean = () => true) {
  const options = SUB_CHOICES[tab]?.options;
  const used: PerfMetric = options
    ? (options.find((o) => o.metric === sub && has(o.metric)) ?? options.find((o) => has(o.metric)) ?? options[0]).metric
    : TAB_METRICS[tab][0];
  const ofRequest = OF_REQUEST[used];
  const percentOff = !ofRequest || !has(ofRequest);
  const metric: PerfMetric = scale === "request" && !percentOff ? ofRequest! : used;
  return { used, metric, percentOff };
}

/** The "% of request" metric of a "used" one; none for wait, I/O and virtual memory. */
export const OF_REQUEST: Partial<Record<PerfMetric, PerfMetric>> = { cpu_percent: "cpu_eff", peak_rss_bytes: "mem_eff", realtime_s: "time_eff" };

export const METRIC_WORDS: Record<PerfMetric, string> = {
  cpu_percent: "CPU used, % of one CPU",
  cpu_eff: "CPU efficiency",
  peak_rss_bytes: "Peak memory",
  peak_vmem_bytes: "Peak virtual memory",
  mem_eff: "Memory efficiency",
  realtime_s: "Run time",
  time_eff: "Time efficiency",
  wait_s: "Wait",
  rchar_bytes: "Read",
  wchar_bytes: "Written",
  read_bytes: "Read from disk",
  write_bytes: "Written to disk",
};

const RATIOS = new Set<PerfMetric>(["cpu_eff", "mem_eff", "time_eff"]);
const BYTES = new Set<PerfMetric>(["peak_rss_bytes", "peak_vmem_bytes", "rchar_bytes", "wchar_bytes", "read_bytes", "write_bytes"]);
const SECONDS = new Set<PerfMetric>(["realtime_s", "wait_s"]);

export function formatMetric(metric: PerfMetric, value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (RATIOS.has(metric)) return percent(value);
  if (BYTES.has(metric)) return bytes(Math.round(value));
  if (SECONDS.has(metric)) return formatDuration(value);
  return `${Math.round(value)} %`;
}

/** What the jobs of a process asked, in the metric's own unit; null where it has none. */
export function requestOf(metric: PerfMetric, requested: PerfProcess["requested"]): number | null {
  if (RATIOS.has(metric)) return 1;
  if (metric === "cpu_percent") return requested.cpus === null ? null : requested.cpus * 100;
  if (metric === "peak_rss_bytes") return requested.mem_bytes;
  if (metric === "realtime_s") return requested.time_limit_s;
  return null;
}

const TIME_STEPS = [1, 5, 10, 30, 60, 300, 600, 900, 1800, 3600, 7200, 14400, 21600, 43200, 86400];

/** Five ticks from 0 to a round value at or above `highest`, in the unit the metric is read in. */
export function axisOf(metric: PerfMetric, highest: number): { max: number; ticks: number[] } {
  let max: number;
  if (SECONDS.has(metric)) {
    const step = TIME_STEPS.find((s) => s * 4 >= highest) ?? Math.ceil(highest / 4 / 86400) * 86400;
    max = step * 4;
  } else {
    let unit = RATIOS.has(metric) ? 0.01 : 1;
    if (BYTES.has(metric)) while (highest / unit >= 1024) unit *= 1024;
    const v = Math.max(highest / unit, 1);
    const ten = 10 ** Math.floor(Math.log10(v));
    max = [1, 2, 4, 6, 8, 10].map((m) => m * ten).find((m) => m >= v - 1e-9)! * unit;
  }
  return { max, ticks: [0, 1, 2, 3, 4].map((i) => (max * i) / 4) };
}

export const SOURCE_WORDS: Record<PerfSource, string> = { trace: "Nextflow trace", benchmark: "Snakemake benchmark", sacct: "SLURM accounting" };

/** "Nextflow trace", or "mixed sources" with more than one; "—" with none. */
export function sourceWords(sources: PerfProcess["sources"]): string {
  const found = (Object.keys(sources) as PerfSource[]).filter((s) => sources[s]);
  if (found.length === 0) return "—";
  return found.length === 1 ? SOURCE_WORDS[found[0]] : "mixed sources";
}

/** The sources of the whole answer: one name, or each with its count. */
export function sourceSummary(processes: PerfProcess[]): string {
  const counts = new Map<PerfSource, number>();
  for (const p of processes) for (const [s, n] of Object.entries(p.sources)) counts.set(s as PerfSource, (counts.get(s as PerfSource) ?? 0) + (n ?? 0));
  if (counts.size === 0) return "";
  if (counts.size === 1) return SOURCE_WORDS[[...counts.keys()][0]];
  return `mixed sources: ${[...counts].map(([s, n]) => `${SOURCE_WORDS[s]} ${n}`).join(", ")}`;
}

/** The answers of the three table reads as one: the same processes, every metric's stats. */
export function mergeStats(answers: PerfProcess[][]): PerfProcess[] {
  const [first = [], ...rest] = answers;
  const others = rest.map((list) => new Map(list.map((p) => [p.process_or_rule, p.stats])));
  return first.map((p) => ({ ...p, stats: Object.assign({}, p.stats, ...others.map((m) => m.get(p.process_or_rule))) }));
}

export const hasMetric = (processes: PerfProcess[], metric: PerfMetric): boolean => processes.some((p) => !!p.stats[metric]);

/** The metrics of one read, at most four each (the route's cap). */
export const METRIC_CHUNKS: PerfMetric[][] = [PERF_METRICS.slice(0, 4), PERF_METRICS.slice(4, 8), PERF_METRICS.slice(8, 12)];

/** A CSV cell: a text that a spreadsheet would read as a formula gets a leading quote (ui-spec §4.12). */
export function cell(value: string | number | null): string {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const STATS: (keyof PerfStats & ("median" | "max"))[] = ["median", "max"];

/** The table as CSV, every metric's median and max in its raw unit (bytes, seconds, ratios). */
export function toCsv(group: string, processes: PerfProcess[]): string {
  const head = [
    group,
    "measured",
    "jobs",
    "source",
    "requested_cpus",
    "requested_mem_bytes",
    "requested_time_s",
    ...PERF_METRICS.flatMap((m) => STATS.map((s) => `${m}_${s}`)),
  ];
  const rows = processes.map((p) => [
    p.process_or_rule,
    p.measured,
    p.jobs.total,
    sourceWords(p.sources),
    p.requested.cpus,
    p.requested.mem_bytes,
    p.requested.time_limit_s,
    ...PERF_METRICS.flatMap((m) => STATS.map((s) => p.stats[m]?.[s] ?? null)),
  ]);
  // "—" for no source would read as text: leave the cell empty
  return [head, ...rows].map((r) => r.map((v) => cell(v === "—" ? null : v)).join(",")).join("\n") + "\n";
}
