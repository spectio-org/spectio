import type { CatalogItem, Process, Run, RunsDay } from "../api";
import { isoDay } from "../shell/Ago";

// Home's figures, from the runs the page already reads (`GET /runs`): no extra server call.

export const ACTIVITY_DAYS = 14;

/** One day of Activity: its runs by how they stand now, by the day each was created. */
export interface ActivityDay {
  day: string; // YYYY-MM-DD, local time
  succeeded: number;
  failed: number;
  cancelled: number;
  active: number;
}

export interface Activity {
  days: ActivityDay[];
  runs: number;
  /** The tasks (Snakemake jobs) done by the window's runs. */
  tasks: number;
  /** Succeeded of ended, cancelled left out; null while none has ended. */
  successRate: number | null;
}

/** The start of the window, at local midnight. */
export const activityStart = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - (ACTIVITY_DAYS - 1));

/** The last `ACTIVITY_DAYS` local days, today last, from the server's days (those with runs). */
export function activity(found: RunsDay[], now = new Date()): Activity {
  const byDay = new Map(found.map((d) => [d.day, d]));
  const start = activityStart(now);
  const days = Array.from({ length: ACTIVITY_DAYS }, (_, i): ActivityDay => {
    const day = isoDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
    const { succeeded = 0, failed = 0, cancelled = 0, active = 0 } = byDay.get(day) ?? {};
    return { day, succeeded, failed, cancelled, active };
  });
  const succeeded = days.reduce((n, d) => n + d.succeeded, 0);
  const failed = days.reduce((n, d) => n + d.failed, 0);
  return {
    days,
    runs: days.reduce((n, d) => n + dayTotal(d), 0),
    tasks: days.reduce((n, d) => n + (byDay.get(d.day)?.tasks_done ?? 0), 0),
    successRate: succeeded + failed ? Math.round((100 * succeeded) / (succeeded + failed)) : null,
  };
}

/** A day's runs, whatever their state. */
export const dayTotal = (d: ActivityDay) => d.succeeded + d.failed + d.cancelled + d.active;

/** What needs a look: the runs stopped at a gate, then the failed runs of the Activity window,
 * newest first (by when they ended), at most `failedMax` of those. */
export function needsAttention(active: Run[], recent: Run[], now = new Date(), failedMax = 3): Run[] {
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (ACTIVITY_DAYS - 1)).getTime();
  const gates = active.filter((r) => r.state === "awaiting_review");
  const failed = recent
    .filter((r) => r.state === "failed" && new Date(r.ended_at ?? r.created_at).getTime() >= since)
    .sort((a, b) => (b.ended_at ?? b.created_at).localeCompare(a.ended_at ?? a.created_at))
    .slice(0, failedMax);
  return [...gates, ...failed];
}

/** The process a running run is busy with: the one with the most tasks running, else queued in the
 * scheduler; null when none is. Answers from an older server may lack `counts`. */
export function currentProcess(processes: Process[]): { process: string; running: number; queued: number } | null {
  let best: { process: string; running: number; queued: number } | null = null;
  for (const p of processes) {
    const running = p.counts?.running ?? 0;
    const queued = p.counts?.submitted ?? 0;
    if (!running && !queued) continue;
    if (!best || running > best.running || (running === best.running && queued > best.queued)) best = { process: p.process, running, queued };
  }
  return best;
}

/** One pipeline of Quick launch: its Launchpad entry when it has one, else the directory a run used. */
export type QuickPipeline = { key: string; entry: CatalogItem; run?: Run } | { key: string; entry?: undefined; run: Run };

/** The pipelines launched most recently (a run's pipeline, matched to its Launchpad entry by
 * location, or by an nf-core name the entry is written as), then Launchpad entries to make up `max`. */
export function quickLaunch(recent: Run[], catalog: CatalogItem[], max = 5): QuickPipeline[] {
  const out: QuickPipeline[] = [];
  const seen = new Set<string>();
  const entryOf = (run: Run) =>
    catalog.find((e) => e.location === run.workflow.location) ?? catalog.find((e) => !!run.workflow.name && e.location === run.workflow.name);
  const launched = [...recent].filter((r) => r.origin !== "cli-observed").sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const run of launched) {
    if (out.length >= max) break;
    const entry = entryOf(run);
    const key = entry ? `entry:${entry.scope ?? ""}:${entry.name}` : `dir:${run.workflow.location}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(entry ? { key, entry, run } : { key, run });
  }
  for (const entry of catalog) {
    if (out.length >= max) break;
    const key = `entry:${entry.scope ?? ""}:${entry.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, entry });
  }
  return out;
}
