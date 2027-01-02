// The run's time axis on the stages table: when each step began and ended, as a share of the run.
// A time that is not known is not drawn; nothing is placed by guess.
import type { Process, RunDetail } from "../api";
import { formatDuration, isTerminal, sum } from "./stateWord";

/** Seconds since the epoch. */
export interface Span {
  from: number;
  to: number;
}

export interface Axis extends Span {
  /** Where each labelled tick falls, in percent; `step` is the share between two ticks. */
  ticks: { at: number; label: string }[];
  step: number;
}

const seconds = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() / 1000 : null);

/** From a step's first start to its last end; while the run is live, a step with a task open ends
 * now. Null when either is unknown, or when all it did was reused. */
export function stepSpan(p: Process, run: RunDetail, now: number): Span | null {
  const reused = sum(p.counts, "cached", "stored");
  if (reused > 0 && reused === Object.values(p.counts).reduce((a, b) => a + b, 0)) return null;
  const from = seconds(p.first_start);
  const open = !isTerminal(run.state) && sum(p.counts, "pending", "submitted", "running") > 0;
  const to = open ? now : seconds(p.last_end);
  if (from === null || to === null) return null;
  // record times trail the engine's by a few seconds: no bar passes the run's end
  const end = seconds(run.ended_at);
  const last = end !== null && isTerminal(run.state) ? Math.min(to, end) : to;
  return { from: Math.min(from, last), to: last };
}

/** From the earliest start to the latest end of the spans; null when there is none. */
export function coverSpan(spans: (Span | null)[]): Span | null {
  const known = spans.filter((s): s is Span => s !== null);
  return known.length ? { from: Math.min(...known.map((s) => s.from)), to: Math.max(...known.map((s) => s.to)) } : null;
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 10800, 21600, 43200, 86400];
const MAX_TICKS = 4;
const LAST_LABEL = 0.9; // a tick further right has no room for its label

/** The run from its start (else its first step's) to its end, or now, widened to its steps. */
export function runAxis(run: RunDetail, spans: (Span | null)[], now: number): Axis | null {
  const steps = coverSpan(spans);
  if (!steps) return null;
  const from = Math.min(seconds(run.started_at) ?? steps.from, steps.from);
  const to = Math.max((isTerminal(run.state) ? seconds(run.ended_at) : now) ?? steps.to, steps.to, from + 1);
  const length = to - from;
  const count = (step: number) => Math.floor((length * LAST_LABEL) / step) + 1;
  const step = STEPS.find((s) => count(s) <= MAX_TICKS) ?? Math.ceil(length / 3 / 86400) * 86400;
  const ticks = Array.from({ length: count(step) }, (_, i) => ({ at: ((i * step) / length) * 100, label: i ? formatDuration(i * step) : "0" }));
  return { from, to, ticks, step: (step / length) * 100 };
}

/** A span's place on the axis, in percent. */
export const place = (s: Span, axis: Axis) => {
  const length = axis.to - axis.from;
  return { left: ((s.from - axis.from) / length) * 100, width: ((s.to - s.from) / length) * 100 };
};
