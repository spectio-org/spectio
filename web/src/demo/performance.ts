// The demo's `GET /runs/{id}/performance` (api §5.5), shaped as the route answers it, from made-up
// values that are stable for a job's id.
import { PERF_METRICS, type PerfMetric, type PerfProcess, type PerfSource, type PerfStats, type RunPerformance } from "../api";

export interface DemoJob {
  id: string;
  process: string;
  tag: string | null;
  seconds: number;
  /** null: nothing measured this job (a local Snakemake rule with no `benchmark:`). */
  source: PerfSource | null;
  cached?: boolean;
}

const GIB = 2 ** 30;

function hash(text: string): number {
  let h = 0;
  for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** A job's measures: its process sets the level (some use little of what they asked), its id the spread. */
function measures(j: DemoJob, asked: { cpus: number; mem_bytes: number; time_limit_s: number }): Record<PerfMetric, number | null> {
  const level = 0.06 + (hash(j.process) % 70) / 100;
  const own = 0.75 + (hash(j.id) % 50) / 100;
  const cpu = Math.min(1.2, (0.2 + (hash(`${j.process}c`) % 70) / 100) * own);
  const peak = Math.round(asked.mem_bytes * Math.min(0.97, level * own));
  const seconds = Math.round(j.seconds * own);
  const trace = j.source === "trace";
  return {
    cpu_percent: cpu * asked.cpus * 100,
    cpu_eff: cpu,
    peak_rss_bytes: peak,
    peak_vmem_bytes: trace ? Math.round(peak * 1.6) : null,
    mem_eff: peak / asked.mem_bytes,
    realtime_s: seconds,
    time_eff: seconds / asked.time_limit_s,
    wait_s: trace ? 4 + (hash(`${j.id}w`) % 90) : null,
    rchar_bytes: Math.round(peak * 2.4),
    wchar_bytes: Math.round(peak * 0.9),
    read_bytes: Math.round(peak * 1.8),
    write_bytes: Math.round(peak * 0.7),
  };
}

function quantile(v: number[], q: number) {
  const at = q * (v.length - 1);
  const low = Math.floor(at);
  return v[low] + (v[Math.min(low + 1, v.length - 1)] - v[low]) * (at - low);
}

export function demoPerformance(runId: string, jobs: DemoJob[], query: URLSearchParams): RunPerformance {
  const wanted = (query.get("metrics") ?? "cpu_eff,mem_eff").split(",").filter((m): m is PerfMetric => (PERF_METRICS as readonly string[]).includes(m));
  const ran = jobs.filter((j) => !j.cached);
  const names = [...new Set(ran.map((j) => j.process))];
  const points: NonNullable<RunPerformance["points"]>["items"] = [];
  const processes: PerfProcess[] = names.map((name, order) => {
    const mine = ran.filter((j) => j.process === name);
    const asked = { cpus: 2 + (hash(name) % 3) * 5, mem_bytes: (8 + (hash(name) % 4) * 12) * GIB, time_limit_s: 3600 };
    const values = mine.map((j) => ({ j, v: j.source ? measures(j, asked) : null }));
    for (const { j, v } of values)
      points.push({ task_id: j.id, attempt: 1, process_or_rule: name, tag: j.tag, partition: j.source ? "batch" : null, source: j.source, ...Object.fromEntries(wanted.map((m) => [m, v?.[m] ?? null])) });
    const stats = (metric: PerfMetric): PerfStats | null => {
      const found = values.flatMap(({ j, v }) => (v?.[metric] == null ? [] : [{ j, value: v[metric] }])).sort((a, b) => a.value - b.value);
      if (!found.length) return null;
      const all = found.map((f) => f.value);
      const task = (f: (typeof found)[number]) => ({ task_id: f.j.id, tag: f.j.tag });
      return {
        n: all.length,
        min: all[0],
        q1: quantile(all, 0.25),
        median: quantile(all, 0.5),
        q3: quantile(all, 0.75),
        max: all[all.length - 1],
        mean: all.reduce((a, b) => a + b, 0) / all.length,
        min_task: task(found[0]),
        max_task: task(found[found.length - 1]),
      };
    };
    const sources: PerfProcess["sources"] = {};
    for (const j of mine) if (j.source) sources[j.source] = (sources[j.source] ?? 0) + 1;
    const measured = values.filter((x) => x.v).length;
    // as the server: a line from 3 jobs under 25 %
    const low = (metric: "cpu_eff" | "mem_eff") => {
      const jobs = values.filter(({ v }) => (v?.[metric] ?? 1) < 0.25).length;
      return jobs >= 3 ? [{ metric, below: 0.25, jobs }] : [];
    };
    return {
      process_or_rule: name,
      stage_id: null,
      pipeline_order: order,
      n: mine.length,
      measured,
      jobs: { done: mine.length, total: mine.length },
      sources,
      requested: { ...asked, varies: false },
      stats: Object.fromEntries(wanted.map((m) => [m, stats(m)])),
      waste: [...low("mem_eff"), ...low("cpu_eff")],
    };
  });
  return {
    run_id: runId,
    measured: processes.reduce((n, p) => n + p.measured, 0),
    total: ran.length,
    cached: jobs.length - ran.length,
    pending_accounting: 0,
    processes_truncated: false,
    processes,
    ...(query.get("points") === "false" ? {} : { points: { items: points, truncated: false, stride: 1 } }),
  };
}
