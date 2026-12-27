import type { Task } from "../api";
import { Icon, type IconName } from "../icons";
import { bytes, usedOf } from "./resources";
import { formatDuration } from "./stateWord";

// Resources drawn, not listed (Thomas, 2026-12-07; board Proposal-Run-I): a task's memory, CPU and
// duration as three thin bars against what it asked. The colour says "low" (under 25 %), "near" the limit (above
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
