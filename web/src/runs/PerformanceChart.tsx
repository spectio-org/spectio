import type { ReactNode } from "react";
import type { PerfMetric, PerfProcess, RunPerformance } from "../api";
import { METRIC_WORDS, axisOf, formatMetric, requestOf } from "./performance";
import { ProcessName } from "./RunState";
import { lastSegment, plural, type words } from "./stateWord";

// The distribution of one metric per process or rule (ui-spec §4.12; board Proposal-Performance-A),
// drawn in HTML: the whiskers from min to max, the box from Q1 to Q3 with the median line, the mean
// as a diamond, the request dashed, and each job as a dot. The drawing is hidden from a screen
// reader: the caption says what it shows and the Table view carries the numbers. On the phone, one
// block per process with a range bar and its values in words.

type Words = ReturnType<typeof words>;
type Points = NonNullable<RunPerformance["points"]>;

/** Above this many jobs a process shows its box only. */
export const POINTS_SHOWN = 200;

export function PerformanceChart({
  processes,
  metric,
  points,
  w,
  phone,
  onPick,
  across,
}: {
  processes: PerfProcess[];
  metric: PerfMetric;
  points: Points | null;
  w: Words;
  phone: boolean;
  /** A box pressed (pointer only on the drawing; the Table carries the keyboard's button). */
  onPick?: (process: string) => void;
  /** Over runs: no request line, and the job count beside the median in place of the mean. */
  across?: boolean;
}) {
  const requestFor = (p: PerfProcess) => (across ? null : requestOf(metric, p.requested));
  const highest = Math.max(0, ...processes.flatMap((p) => [p.stats[metric]?.max ?? 0, p.stats[metric] ? (requestOf(metric, p.requested) ?? 0) : 0]));
  const axis = axisOf(metric, highest);
  const at = (v: number) => `${Math.min(100, Math.max(0, (v / axis.max) * 100))}%`;
  const width = (from: number, to: number) => `${Math.max(0, ((to - from) / axis.max) * 100)}%`;
  const f = (v: number) => formatMetric(metric, v);
  const top = processes.reduce<PerfProcess | null>((best, p) => ((p.stats[metric]?.median ?? -1) > (best?.stats[metric]?.median ?? -1) ? p : best), null);
  const hasRequest = processes.some((p) => p.stats[metric] && requestFor(p) !== null);
  const dots = new Map<string, number[]>();
  for (const item of points?.items ?? []) {
    const v = item[metric];
    if (v === null || v === undefined) continue;
    const list = dots.get(item.process_or_rule);
    if (list) list.push(v);
    else dots.set(item.process_or_rule, [v]);
  }
  const bar = (p: PerfProcess) => {
    const s = p.stats[metric]!;
    const request = requestFor(p);
    return (
      <span className="sp-perf-plot" aria-hidden="true">
        <span className="sp-perf-whisker" style={{ left: at(s.min), width: width(s.min, s.max) }} />
        <span className="sp-perf-box" style={{ left: at(s.q1), width: width(s.q1, s.q3) }} />
        {!phone && p.n <= POINTS_SHOWN && dots.get(p.process_or_rule)?.map((v, i) => <span key={i} className="sp-perf-dot" data-row={i % 3} style={{ left: at(v) }} />)}
        <span className="sp-perf-med" style={{ left: at(s.median) }} />
        {!phone && <span className="sp-perf-mean" style={{ left: at(s.mean) }} />}
        {request !== null && <span className="sp-perf-request" style={{ left: at(request) }} />}
      </span>
    );
  };
  const drawn = !phone && processes.some((p) => p.n <= POINTS_SHOWN && dots.has(p.process_or_rule));
  return (
    <figure className="sp-perf-chart">
      {phone ? (
        <>
          <p className="sp-perf-scale">
            <span>{f(0)}</span>
            <span>{f(axis.max)}</span>
          </p>
          <ul className="sp-perf-cards" aria-label={`${METRIC_WORDS[metric]} per ${w.group}`}>
            {processes.map((p) => {
              const s = p.stats[metric];
              const request = requestFor(p);
              return (
                <li key={p.process_or_rule}>
                  <span className="sp-perf-card-head">
                    <span>
                      {onPick ? (
                        <button type="button" className="sp-link-button" aria-label={`Filter on ${p.process_or_rule}`} onClick={() => onPick(p.process_or_rule)}>
                          <ProcessName name={p.process_or_rule} />
                        </button>
                      ) : (
                        <ProcessName name={p.process_or_rule} />
                      )}{" "}
                      <span className="sp-perf-count">{plural(p.n, w.unit, w.units)}</span>
                    </span>
                    <b>{s ? f(s.median) : "not measured"}</b>
                  </span>
                  {s && bar(p)}
                  {s && (
                    <span className="sp-perf-count">
                      median {f(s.median)} · Q1–Q3 {f(s.q1)}–{f(s.q3)} · min–max {f(s.min)}–{f(s.max)}
                      {request !== null && ` · request ${f(request)}`}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <div className="sp-perf-rows" aria-hidden="true">
          {processes.map((p) => {
            const s = p.stats[metric];
            return (
              <div key={p.process_or_rule} className="sp-perf-row" data-pick={onPick ? "" : undefined} onClick={onPick && (() => onPick(p.process_or_rule))}>
                <span className="sp-perf-name" title={p.process_or_rule}>
                  <span className="sp-mono">{lastSegment(p.process_or_rule)}</span>
                </span>
                {s ? bar(p) : <span className="sp-perf-plot" />}
                <span className="sp-perf-value">
                  {s ? (
                    <>
                      <b>{f(s.median)}</b> · {across ? plural(s.n, w.unit, w.units) : `mean ${f(s.mean)}`}
                    </>
                  ) : (
                    "not measured"
                  )}
                </span>
              </div>
            );
          })}
          <div className="sp-perf-row sp-perf-axis">
            <span />
            <span className="sp-perf-ticks">
              {axis.ticks.map((t) => (
                <span key={t} style={{ left: at(t) }}>
                  {f(t)}
                </span>
              ))}
            </span>
            <span>median · {across ? w.units : "mean"}</span>
          </div>
        </div>
      )}
      <figcaption>
        <span>
          {METRIC_WORDS[metric]} per {w.group}, {plural(processes.length, w.group, w.groups)}
          {top?.stats[metric] && (
            <>
              ; highest median:{" "}
              <b>
                {lastSegment(top.process_or_rule)}, {f(top.stats[metric].median)}
              </b>
            </>
          )}
          .
        </span>
        {drawn && (
          <span className="sp-muted">
            {points?.truncated ? `Points sampled: every ${points.stride}th ${w.unit}.` : `${w.Unit} points shown (at most ${POINTS_SHOWN} per ${w.group}).`}
          </span>
        )}
        {!phone && (
          <span className="sp-perf-legend">
            <span>
              <i className="sp-perf-key-box" aria-hidden="true" />
              Q1 to Q3, median line
            </span>
            <span>
              <i className="sp-perf-key-mean" aria-hidden="true" />
              mean
            </span>
            {hasRequest && (
              <span>
                <i className="sp-perf-key-request" aria-hidden="true" />
                request{processes.some((p) => p.requested.varies) ? " (the most common where they vary)" : ""}
              </span>
            )}
          </span>
        )}
      </figcaption>
    </figure>
  );
}

/** The chart's numbers: one row per process or rule. */
export function StatsTable({
  processes,
  metric,
  w,
  name = (p) => <ProcessName name={p.process_or_rule} />,
  extra = [],
}: {
  processes: PerfProcess[];
  metric: PerfMetric;
  w: Words;
  name?: (p: PerfProcess) => ReactNode;
  extra?: { head: string; cell: (p: PerfProcess) => ReactNode }[];
}) {
  return (
    <div className="sp-table-wrap">
      <table className="sp-table" data-density="compact" aria-label={`${METRIC_WORDS[metric]} per ${w.group}`}>
        <thead>
          <tr>
            {[w.Group, "n", "Min", "Q1", "Median", "Q3", "Max", "Mean", ...extra.map((e) => e.head)].map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {processes.map((p) => {
            const s = p.stats[metric];
            return (
              <tr key={p.process_or_rule}>
                <td>{name(p)}</td>
                <td>{s ? s.n : 0}</td>
                {(["min", "q1", "median", "q3", "max", "mean"] as const).map((k) => (
                  <td key={k}>{formatMetric(metric, s?.[k])}</td>
                ))}
                {extra.map((e) => (
                  <td key={e.head}>{e.cell(p)}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
