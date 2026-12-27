// The demo's `GET /performance:summary`, `/performance/attempts` and `/performance/facets` (api
// §5.5), shaped as the routes answer them: the demo runs' ended jobs, repeated over the past weeks
// so that a trend has something to show.
import type { PerfAttempt, PerfFacets, PerfGroup, PerfMetric, PerfSummary } from "../api";
import { PERF_METRICS } from "../api";
import { type DemoJob, demoPerformance } from "./performance";

export interface DemoHistory {
  runId: string;
  runName: string;
  pipeline: string;
  version: string;
  engine: "nextflow" | "snakemake";
  environment: string;
  jobs: DemoJob[];
}

const DAY = 86_400_000;
const PARTITIONS = ["batch", "highmem", "gpu"];

/** One row per job and repeat: repeat `k` of a run ended `4k` days ago, a little larger or smaller. */
function rows(histories: DemoHistory[], now: number): PerfAttempt[] {
  return histories.flatMap((h, i) => {
    const all = demoPerformance(h.runId, h.jobs, new URLSearchParams({ metrics: PERF_METRICS.join(",") }));
    const requested = new Map(all.processes.map((p) => [p.process_or_rule, p.requested]));
    return Array.from({ length: 12 }, (_, k) =>
      (all.points?.items ?? []).map((p, j): PerfAttempt => {
        const asked = requested.get(p.process_or_rule)!;
        const factor = 1 + ((k * 7) % 5) / 20;
        const values = Object.fromEntries(PERF_METRICS.map((m) => [m, p[m] === null || p[m] === undefined ? null : m === "wait_s" || m === "cpu_eff" || m === "cpu_percent" ? p[m] : p[m]! * factor])) as Record<PerfMetric, number | null>;
        return {
          attempt_id: `att_${i}_${k}_${j}`,
          run_id: h.runId,
          run_name: h.runName,
          task_id: p.task_id,
          attempt: 1,
          tag: p.tag,
          process_or_rule: p.process_or_rule,
          pipeline: h.pipeline,
          pipeline_version: h.version,
          environment: h.environment,
          state: "succeeded",
          ended_at: new Date(now - k * 4 * DAY - (i * 3 + 1) * 3_600_000 - j * 1000).toISOString(),
          partition: p.source ? PARTITIONS[j % PARTITIONS.length] : null,
          source: p.source,
          cpus: asked.cpus,
          mem_bytes: asked.mem_bytes,
          time_limit_s: asked.time_limit_s,
          ...values,
        };
      }),
    ).flat();
  });
}

const FILTERS = ["pipeline", "pipeline_version", "process", "partition", "environment", "engine"] as const;
type Filter = (typeof FILTERS)[number];

function kept(histories: DemoHistory[], query: URLSearchParams, without?: Filter): PerfAttempt[] {
  const now = Date.now();
  const since = query.get("since") ? Date.parse(query.get("since")!) : now - ({ "24h": 1, "7d": 7, "30d": 30, "90d": 90 }[query.get("range") ?? "30d"] ?? 30) * DAY;
  const until = query.get("until") ? Date.parse(query.get("until")!) : now;
  const engines = new Map(histories.map((h) => [h.runId, h.engine]));
  const of = (a: PerfAttempt, f: Filter) => (f === "process" ? a.process_or_rule : f === "engine" ? engines.get(a.run_id)! : a[f]);
  return rows(histories, now).filter((a) => {
    const at = Date.parse(a.ended_at!);
    // the demo has succeeded jobs of succeeded runs only
    if (at < since || at >= until || query.get("state") === "failed") return false;
    if (query.get("run_state") && query.get("run_state") !== "succeeded") return false;
    return FILTERS.every((f) => f === without || !query.has(f) || query.getAll(f).includes(of(a, f) ?? ""));
  });
}

function quantile(v: number[], q: number) {
  const at = q * (v.length - 1);
  const low = Math.floor(at);
  return v[low] + (v[Math.min(low + 1, v.length - 1)] - v[low]) * (at - low);
}

function periodStart(ended: string, period: string): string {
  const d = new Date(ended);
  if (period === "hour") d.setMinutes(0, 0, 0);
  else d.setHours(0, 0, 0, 0);
  if (period === "week") d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.toISOString();
}

export function demoSummary(histories: DemoHistory[], query: URLSearchParams): PerfSummary {
  const found = kept(histories, query);
  const names = (query.get("group_by") ?? "process").split(",");
  const wanted = (query.get("metrics") ?? "cpu_eff,mem_eff").split(",") as PerfMetric[];
  const groups = new Map<string, { key: PerfGroup["key"]; rows: PerfAttempt[] }>();
  for (const a of found) {
    const key: PerfGroup["key"] = {};
    for (const n of names) {
      if (n === "process") key.process_or_rule = a.process_or_rule;
      else if (n === "partition") key.partition = a.partition;
      else key.period_start = periodStart(a.ended_at!, n);
    }
    const id = JSON.stringify(key);
    const group = groups.get(id) ?? { key, rows: [] };
    groups.set(id, group);
    group.rows.push(a);
  }
  const order = [...new Set(found.map((a) => a.process_or_rule))];
  return {
    totals: { jobs: found.length, runs: new Set(found.map((a) => `${a.run_id}:${a.ended_at!.slice(0, 10)}`)).size },
    groups: [...groups.values()]
      .sort((a, b) => b.rows.length - a.rows.length)
      .slice(0, 500)
      .map((g) => {
        const sources: PerfGroup["sources"] = {};
        for (const a of g.rows) if (a.source) sources[a.source] = (sources[a.source] ?? 0) + 1;
        const stats = Object.fromEntries(
          wanted.map((m) => {
            const values = g.rows.filter((a) => a[m] !== null).sort((a, b) => a[m]! - b[m]!);
            if (!values.length) return [m, null];
            const all = values.map((a) => a[m]!);
            const task = (a: PerfAttempt) => ({ task_id: a.task_id, tag: a.tag, run_id: a.run_id });
            return [m, { n: all.length, min: all[0], q1: quantile(all, 0.25), median: quantile(all, 0.5), q3: quantile(all, 0.75), max: all[all.length - 1], mean: all.reduce((x, y) => x + y, 0) / all.length, min_task: task(values[0]), max_task: task(values[values.length - 1]) }];
          }),
        );
        return { key: g.key, runs: new Set(g.rows.map((a) => a.run_id)).size, n: g.rows.length, pipeline_order: g.key.process_or_rule ? order.indexOf(g.key.process_or_rule) : null, sources, stats };
      }),
    truncated: groups.size > 500,
    scanned: found.length,
  };
}

export function demoAttempts(histories: DemoHistory[], query: URLSearchParams): { items: PerfAttempt[]; next: string | null } {
  const sort = query.get("sort") ?? "-ended_at";
  const key = sort.replace("-", "") as PerfMetric | "ended_at";
  const down = sort.startsWith("-") ? -1 : 1;
  const sorted = kept(histories, query).sort((a, b) => {
    const [x, y] = [a, b].map((r) => (key === "ended_at" ? Date.parse(r.ended_at!) : r[key]));
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return (x - y) * down;
  });
  const from = Number(query.get("cursor") ?? 0);
  const limit = Number(query.get("limit") ?? 50);
  return { items: sorted.slice(from, from + limit), next: from + limit < sorted.length ? String(from + limit) : null };
}

export function demoFacets(histories: DemoHistory[], query: URLSearchParams): PerfFacets {
  const engines = new Map(histories.map((h) => [h.runId, h.engine]));
  const count = (filter: Filter, of: (a: PerfAttempt) => string | null) => {
    const found = new Map<string, number>();
    for (const a of kept(histories, query, filter)) {
      const value = of(a);
      if (value) found.set(value, (found.get(value) ?? 0) + 1);
    }
    return [...found].sort((a, b) => b[1] - a[1]).map(([value, n]) => ({ value, n }));
  };
  return {
    pipeline: count("pipeline", (a) => a.pipeline),
    pipeline_version: count("pipeline_version", (a) => a.pipeline_version),
    process_or_rule: count("process", (a) => a.process_or_rule),
    partition: count("partition", (a) => a.partition),
    environment: count("environment", (a) => a.environment).map(({ value, n }) => ({ name: value, n })),
    engine: count("engine", (a) => engines.get(a.run_id)!),
    truncated: false,
  };
}
