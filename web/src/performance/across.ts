// The Performance page's state and reads (ui-spec §4.12, api §5.5): every filter and control is in
// the URL, and the across-runs routes are asked one after another, as the server takes one query
// per user at a time.
import { useEffect, useRef, useState } from "react";
import { ApiError, PERF_METRICS, type PerfMetric } from "../api";
import { PERF_TABS, type PerfTab } from "../runs/performance";

export const RANGES = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 } as const;
export type Range = keyof typeof RANGES;
export const RANGE_WORDS: Record<Range, string> = { "24h": "24 h", "7d": "7 days", "30d": "30 days", "90d": "90 days" };
export const MAX_DAYS = 366;
/** The most processes a filter takes (api §5.5). */
export const MAX_PICKED = 20;
export const ATTEMPT_SORTS = ["-ended_at", "cpu_eff", "mem_eff", "-peak_rss_bytes", "-realtime_s", "-wait_s"] as const;
export type AttemptSort = (typeof ATTEMPT_SORTS)[number];
type View = "table";

export interface PerfSearch {
  range?: Range;
  since?: string;
  until?: string;
  pipeline?: string;
  pipeline_version?: string;
  process?: string[];
  partition?: string[];
  environment?: string[];
  engine?: "nextflow" | "snakemake";
  state?: "failed" | "all";
  run_state?: string;
  attempts?: "all";
  metric?: PerfTab;
  sub?: PerfMetric;
  scale?: "request";
  view?: View;
  trend?: View;
  eff?: View;
  sort?: AttemptSort;
}

const text = (v: unknown) => ((typeof v === "string" && v !== "") || typeof v === "number" ? String(v).slice(0, 256) : undefined);
const list = (v: unknown) => {
  const found = [v].flat().flatMap((x) => text(x) ?? []);
  return found.length ? found.slice(0, MAX_PICKED) : undefined;
};
const among = <T extends string>(v: unknown, values: readonly T[]) => values.find((x) => x === v);
const instant = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : undefined);

/** What the URL says, without what the routes would refuse. */
export function performanceSearch(search: Record<string, unknown>): PerfSearch {
  const since = instant(search.since);
  const until = instant(search.until);
  const found: PerfSearch = {
    // dates win over a preset: the server takes one or the other
    range: since && until ? undefined : among(search.range, ["24h", "7d", "90d"] as const),
    since: since && until ? since : undefined,
    until: since && until ? until : undefined,
    pipeline: text(search.pipeline),
    pipeline_version: text(search.pipeline_version),
    process: list(search.process),
    partition: list(search.partition),
    environment: list(search.environment),
    engine: among(search.engine, ["nextflow", "snakemake"] as const),
    state: among(search.state, ["failed", "all"] as const),
    run_state: text(search.run_state),
    attempts: among(search.attempts, ["all"] as const),
    metric: among(search.metric, PERF_TABS),
    sub: among(search.sub, PERF_METRICS),
    scale: among(search.scale, ["request"] as const),
    view: among(search.view, ["table"] as const),
    trend: among(search.trend, ["table"] as const),
    eff: among(search.eff, ["table"] as const),
    sort: among(search.sort, ATTEMPT_SORTS.slice(1)),
  };
  return Object.fromEntries(Object.entries(found).filter(([, v]) => v !== undefined));
}

export const FILTER_KEYS = ["pipeline", "pipeline_version", "process", "partition", "environment", "engine", "state", "run_state"] as const;

/** The filters set, the date range among them: what Reset undoes. */
export const filterCount = (s: PerfSearch): number => FILTER_KEYS.filter((k) => s[k] !== undefined).length + (s.range || s.since ? 1 : 0);

/** The query parameters every route takes. No `user`: the server's default is the caller. */
export function filterParams(s: PerfSearch): Record<string, string | string[] | undefined> {
  return {
    ...(s.since ? { since: s.since, until: s.until } : { range: s.range ?? "30d" }),
    ...Object.fromEntries(FILTER_KEYS.map((k) => [k, s[k]])),
    attempts: s.attempts,
  };
}

/** The window asked, for the words on screen. */
export function windowOf(s: PerfSearch, now = Date.now()): { since: Date; until: Date } {
  if (s.since && s.until) return { since: new Date(s.since), until: new Date(s.until) };
  return { since: new Date(now - RANGES[s.range ?? "30d"] * 86_400_000), until: new Date(now) };
}

/** The trend's period: hours up to 48 h (the route's limit), weeks above 60 days, else days. */
export function periodOf(s: PerfSearch): "hour" | "day" | "week" {
  const { since, until } = windowOf(s, 0);
  const days = (until.getTime() - since.getTime()) / 86_400_000;
  return days <= 2 ? "hour" : days > 60 ? "week" : "day";
}

export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

// ---- one query at a time -------------------------------------------------------------------------

/** How many times a 429 is waited out before the card offers Retry. */
export const BUSY_RETRIES = 3;
class Stale extends Error {}
let tail: Promise<unknown> = Promise.resolve();

/** `read` once every query asked before it has answered. A query no longer wanted when its turn
 * comes is not sent; one already sent is waited for, since the server is still at work on it. */
export function queued<T>(read: () => Promise<T>, stale: () => boolean, busy: (seconds: number) => void = () => {}): Promise<T> {
  const next = tail.then(async () => {
    for (let tries = 0; ; tries++) {
      if (stale()) throw new Stale();
      try {
        return await read();
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 429) || tries >= BUSY_RETRIES || stale()) throw e;
        const seconds = e.retryAfter ?? 5;
        busy(seconds);
        await new Promise((done) => setTimeout(done, seconds * 1000));
      }
    }
  });
  tail = next.catch(() => {});
  return next;
}

export interface Read<T> {
  /** The answer for `key`; never that of another filter. */
  data?: T;
  /** The last answer of any key, for what may lag behind (the filter lists, a count). */
  last?: T;
  error?: ApiError | Error;
  /** Waiting to ask again, seconds. */
  busy: number | null;
  retry: () => void;
}

/** One queued read, asked again when `key` changes; nothing is polled. */
export function useQueued<T>(key: string, read: () => Promise<T>): Read<T> {
  const [tick, setTick] = useState(0);
  const [state, setState] = useState<{ key: string; data?: T; error?: Error }>();
  const [busy, setBusy] = useState<number | null>(null);
  const last = useRef<T>(undefined);
  useEffect(() => {
    let stale = false;
    setBusy(null);
    queued(read, () => stale, (s) => stale || setBusy(s)).then(
      (data) => {
        if (stale) return;
        last.current = data;
        setBusy(null);
        setState({ key, data });
      },
      (error: Error) => {
        if (stale) return;
        setBusy(null);
        setState({ key, error });
      },
    );
    return () => void (stale = true);
  }, [key, tick]);
  const current = state?.key === key ? state : undefined;
  return {
    data: current?.data,
    last: last.current,
    error: current?.error,
    busy,
    retry: () => {
      setState(undefined);
      setTick((t) => t + 1);
    },
  };
}
