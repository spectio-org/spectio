import type { CheckResult, GateCheck } from "../api";
import { num, threshold } from "./gateWords";

const BINS = 12;

export interface Bin {
  from: number;
  to: number;
  pass: number;
  fail: number;
}

/** The values in at most 12 equal bins, each split into what passed and what did not. */
export function binsOf(values: { value: number; ok: boolean }[]): Bin[] {
  if (values.length === 0) return [];
  const low = Math.min(...values.map((v) => v.value));
  const high = Math.max(...values.map((v) => v.value));
  const n = low === high ? 1 : BINS;
  const step = (high - low) / n || 1;
  const bins = Array.from({ length: n }, (_, i) => ({ from: low + i * step, to: low + (i + 1) * step, pass: 0, fail: 0 }));
  for (const v of values) bins[Math.min(n - 1, Math.floor((v.value - low) / step))][v.ok ? "pass" : "fail"] += 1;
  return bins;
}

/** Where a threshold falls on the drawn range, in percent; null when it is outside. */
function at(limit: number | null, bins: Bin[]): number | null {
  if (limit === null || bins.length < 2) return null;
  const low = bins[0].from;
  const high = bins[bins.length - 1].to;
  return limit < low || limit > high ? null : ((limit - low) / (high - low)) * 100;
}

/** One check's values as bars, with its thresholds drawn and written on the chart (never a tooltip). */
export function Distribution({ check, results }: { check: GateCheck; results: CheckResult[] }) {
  const values = results.flatMap((r) => (r.value === null ? [] : [{ value: r.value, ok: r.verdict === "pass" }]));
  const bins = binsOf(values);
  if (bins.length === 0) return <p className="sp-muted">{check.message ?? "This check has no value to draw."}</p>;
  const top = Math.max(...bins.map((b) => b.pass + b.fail));
  const failing = values.filter((v) => !v.ok).length;
  const lines = [
    { word: "min", limit: check.min, x: at(check.min, bins) },
    { word: "max", limit: check.max, x: at(check.max, bins) },
  ].filter((l) => l.x !== null);
  return (
    <figure className="sp-rv-dist">
      <div
        className="sp-rv-plot"
        role="img"
        aria-label={`${check.id}: ${values.length} values from ${num(bins[0].from)} to ${num(bins[bins.length - 1].to)}, ${failing} outside ${threshold(check)}`}
      >
        {bins.map((b) => (
          <span key={b.from} className="sp-rv-col">
            {b.fail > 0 && <span data-status="fail" style={{ height: `${(b.fail / top) * 100}%` }} />}
            {b.pass > 0 && <span data-status="pass" style={{ height: `${(b.pass / top) * 100}%` }} />}
          </span>
        ))}
        {lines.map((l) => (
          <span key={l.word} className="sp-rv-limit" data-end={(l.x ?? 0) > 70 || undefined} style={{ left: `${l.x}%` }}>
            <span>{`${l.word} ${num(l.limit)} · declared`}</span>
          </span>
        ))}
      </div>
      <figcaption className="sp-rv-axis">
        <span>{num(bins[0].from)}</span>
        <span>{`${values.length} ${values.length === 1 ? "item" : "items"}, ${failing} outside ${threshold(check)}`}</span>
        <span>{num(bins[bins.length - 1].to)}</span>
      </figcaption>
    </figure>
  );
}
