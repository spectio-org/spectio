import type { CSSProperties } from "react";
import type { Counts, Process, Task } from "../api";
import { Icon, type IconName } from "../icons";
import { bytes, measuredSeconds, usedOf } from "./resources";
import { formatDuration, sum } from "./stateWord";

// Resources drawn, not listed (Thomas, 2026-12-07; board Proposal-Run-I): a task's memory, CPU and
// duration as three thin bars against what it asked, and a process's tasks as three ranges (lowest,
// median, highest) against its limit. The colour says "low" (under 25 %), "near" the limit (above
// 90 %) and "over" (at or above it); the words of every value are the cell's accessible text, and
// the task's panel (JobPanel) keeps asked and used side by side.

export type Tone = "ok" | "low" | "near" | "over" | "live";

/** The tone of a used-over-asked ratio. */
export function toneOf(ratio: number | null): Tone | null {
  if (ratio === null) return null;
  if (ratio >= 1) return "over";
  if (ratio > 0.9) return "near";
  if (ratio < 0.25) return "low";
  return "ok";
}

const TONE_WORDS: Record<Tone, string> = { ok: "", low: ", low", near: ", near the limit", over: ", at the limit", live: "" };
const pct = (ratio: number) => `${Math.round(ratio * 100)} %`;
const ratioOf = (used: number | null, asked: number | null) => (used !== null && asked !== null && asked > 0 ? used / asked : null);

/** One bar: its fill (0 to 1 of the track), whether the track ends at a limit, the short value
 * beside it and the words for a screen reader. */
export interface Figure {
  fill: number | null;
  limit: boolean;
  tone: Tone | null;
  short: string;
  words: string;
}

/** A task's CPU used over asked: sacct's efficiency once the job has ended, else the engine's CPU %
 * over its CPUs. */
function cpuRatio(t: Task, cpuPercent: number | null): number | null {
  if (t.efficiency?.cpu != null) return t.efficiency.cpu;
  return ratioOf(cpuPercent === null ? null : cpuPercent / 100, t.resources.cpus);
}

/** The three bars of a task. `longest`: the longest duration of the tasks shown, the scale of a
 * duration with no time limit. */
export function taskFigures(t: Task, longest: number | null): { memory: Figure; cpu: Figure; time: Figure; none: boolean } {
  const r = t.resources;
  const used = usedOf(r);
  const running = t.state === "running";
  const later = running ? "measured when it ends" : "not recorded";

  const mem = ratioOf(used.peak, r.memory_bytes);
  const memTone = toneOf(mem);
  const memory: Figure =
    used.peak === null
      ? { fill: null, limit: r.memory_bytes !== null, tone: null, short: "—", words: `Memory: ${later}${r.memory_bytes !== null ? `, ${bytes(r.memory_bytes)} asked` : ""}.` }
      : {
          fill: mem,
          limit: r.memory_bytes !== null,
          tone: memTone,
          short: mem === null ? bytes(used.peak) : pct(mem),
          words: `Memory: peak ${bytes(used.peak)}${r.memory_bytes !== null ? ` of ${bytes(r.memory_bytes)} asked, ${pct(mem!)}${TONE_WORDS[memTone!]}` : ""}.`,
        };

  const c = cpuRatio(t, used.cpuPercent);
  const cpuTone = toneOf(c);
  const cpus = r.cpus === null ? "" : ` of ${r.cpus} ${r.cpus === 1 ? "CPU" : "CPUs"}`;
  const cpu: Figure =
    c === null && used.cpuPercent === null
      ? { fill: null, limit: r.cpus !== null, tone: null, short: "—", words: `CPU: ${later}.` }
      : {
          fill: c,
          limit: r.cpus !== null,
          tone: cpuTone,
          short: c === null ? `${Math.round(used.cpuPercent!)} %` : pct(c),
          words: c === null ? `CPU: ${Math.round(used.cpuPercent!)} %.` : `CPU: ${pct(c)} used${cpus}${TONE_WORDS[cpuTone!]}.`,
        };

  const limit = r.time_s;
  const tr = ratioOf(used.realtime, limit);
  const timeTone = running ? "live" : toneOf(tr);
  const time: Figure =
    used.realtime === null
      ? { fill: null, limit: limit !== null, tone: null, short: "—", words: `Duration: ${running ? "running" : "not recorded"}${limit !== null ? `, ${formatDuration(limit)} limit` : ""}.` }
      : {
          fill: tr ?? ratioOf(used.realtime, longest),
          limit: limit !== null,
          tone: limit === null ? (running ? "live" : "ok") : timeTone,
          short: formatDuration(used.realtime),
          words: `Duration: ${formatDuration(used.realtime)}${running ? " so far" : ""}${limit !== null ? ` of a ${formatDuration(limit)} limit${tr !== null && !running ? TONE_WORDS[toneOf(tr)!] : ""}` : ""}.`,
        };
  return { memory, cpu, time, none: used.peak === null && used.realtime === null && used.cpuPercent === null };
}

/** A problem worth a word beside the state: the memory or the time limit reached. "near" and
 * "low" stay the bar's colour only. */
export function problemOf(t: Task): string | null {
  const r = t.resources;
  const used = usedOf(r);
  if ((ratioOf(used.peak, r.memory_bytes) ?? 0) >= 1) return "memory limit";
  if (t.state !== "running" && (ratioOf(used.realtime, r.time_s) ?? 0) >= 1) return "time limit";
  return null;
}

function Bar({ icon, f }: { icon: IconName; f: Figure }) {
  return (
    <span className="sp-rbar-item">
      <Icon name={icon} size="mark" />
      <span className="sp-rbar" data-tone={f.tone ?? undefined} data-limit={f.limit || undefined}>
        {f.fill !== null && <i style={{ width: `${Math.min(1, f.fill) * 100}%` }} />}
      </span>
      <span className="sp-rbar-v" data-tone={f.tone ?? undefined}>
        {f.short}
      </span>
    </span>
  );
}

/** The task list's Resources cell: memory, CPU and duration on one line; the words for a screen
 * reader, the drawing hidden from it. */
export function ResourcesCell({ task, longest }: { task: Task; longest: number | null }) {
  const f = taskFigures(task, longest);
  const words = f.none && task.state !== "running" ? "No metric was recorded for this task." : `${f.memory.words} ${f.cpu.words} ${f.time.words}`;
  return (
    <span className="sp-res">
      <span className="sp-sr">{words}</span>
      <span className="sp-res-bars" aria-hidden="true">
        <Bar icon="memory" f={f.memory} />
        <Bar icon="cpu" f={f.cpu} />
        <Bar icon="clock" f={f.time} />
      </span>
    </span>
  );
}

// ---- By process ------------------------------------------------------------------------------

/** The lowest, middle and highest of some values, `mid` the median (or, from the API's aggregate
 * when the tasks were not read, the mean). */
export interface Spread {
  min: number;
  mid: number;
  max: number;
  mean?: boolean;
}

export function spreadOf(values: (number | null)[]): Spread | null {
  const v = values.filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = Math.floor(v.length / 2);
  return { min: v[0], mid: v.length % 2 ? v[at] : (v[at - 1] + v[at]) / 2, max: v[v.length - 1] };
}

/** A process's tasks as three spreads: duration (s), peak memory (bytes) and CPU used of asked. */
export interface ProcessSpreads {
  duration: Spread | null;
  memory: Spread | null;
  cpu: Spread | null;
}

export function processSpreads(tasks: Task[]): ProcessSpreads {
  const used = tasks.map((t) => ({ t, u: usedOf(t.resources) }));
  return {
    duration: spreadOf(used.map(({ u }) => u.realtime)),
    memory: spreadOf(used.map(({ u }) => u.peak)),
    cpu: spreadOf(used.map(({ t, u }) => cpuRatio(t, u.cpuPercent))),
  };
}

/** The spreads from the API's aggregate alone, for a process whose tasks were not read: the
 * highest, and the mean as the middle tick where there is one. A process that recorded nothing
 * (all zero) has none. */
export function aggregateSpreads(p: Process): ProcessSpreads {
  const e = p.efficiency;
  if (!e) return { duration: null, memory: null, cpu: null };
  const one = (max: number | null, mean: number | null): Spread | null => {
    if (!max) return null;
    const mid = Math.min(mean ?? max, max);
    return { min: mid, mid, max, mean: mean !== null };
  };
  const memMean = e.mem_mean !== null && e.requested.mem_bytes ? e.mem_mean * e.requested.mem_bytes : null;
  // with no CPU measured, a duration that rounds to 0 s was not measured either (usedOf)
  const elapsed = e.cpu_max ? e.used.elapsed_s_max : measuredSeconds(e.used.elapsed_s_max);
  return { duration: one(elapsed, null), memory: one(e.used.peak_rss_bytes_max, memMean), cpu: one(e.cpu_max, e.cpu_mean) };
}

/** One range: the line from the lowest to the highest, the tick at the middle, on a scale up to
 * `limit` (marked at the end) or, without one, up to `scale` (the column's highest, so the rows
 * compare) or its own highest. */
export function RangeBar({ s, limit, scale: fallback, tone }: { s: Spread; limit: number | null; scale?: number | null; tone: Tone | null }) {
  const scale = limit ?? fallback ?? s.max;
  const at = (v: number) => (scale > 0 ? Math.min(100, (v / scale) * 100) : 0);
  return (
    <span className="sp-rrange" data-tone={tone ?? undefined} data-limit={limit !== null || undefined} aria-hidden="true">
      <i className="sp-rrange-span" style={{ left: `${at(s.min)}%`, width: `${Math.max(0, at(s.max) - at(s.min))}%` }} />
      <i className="sp-rrange-mid" style={{ left: `${at(s.mid)}%` } as CSSProperties} />
    </span>
  );
}

/** A process's tasks by state, retried carved out of the done ones: done, retried, cached,
 * running, queued, failed. */
export function processSegments(p: Process): { key: string; n: number }[] {
  const succeeded = sum(p.counts, "succeeded");
  const retried = Math.min(p.retries, succeeded);
  return [
    { key: "succeeded", n: succeeded - retried },
    { key: "retried", n: retried },
    { key: "cached", n: sum(p.counts, "cached", "stored") },
    { key: "running", n: sum(p.counts, "running") },
    { key: "queued", n: sum(p.counts, "submitted") },
    { key: "failed", n: sum(p.counts, "failed") },
  ];
}

export function StateBar({ counts, segments }: { counts: Counts; segments: { key: string; n: number }[] }) {
  const all = Object.values(counts).reduce((a, b) => a + b, 0);
  return (
    <span className="sp-segbar" aria-hidden="true">
      {all > 0 && segments.map(({ key, n }) => (n > 0 ? <i key={key} data-seg={key} style={{ width: `${(n / all) * 100}%` }} /> : null))}
    </span>
  );
}
