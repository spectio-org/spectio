// The control bar of both Performance screens (ui-spec §4.12): metric tabs, the sub-choice,
// Used | % of request and Count, over the metric the two screens' cards draw.
import { type ReactNode, useId } from "react";
import type { PerfMetric } from "../api";
import type { IconName } from "../icons";
import { OF_REQUEST, type PerfTab, SUB_CHOICES, type Scale, type chosenMetric } from "./performance";
import { PillTabs } from "./RunVisuals";

export const TABS: Record<PerfTab, { label: string; icon: IconName }> = {
  cpu: { label: "CPU", icon: "cpu" },
  memory: { label: "Memory", icon: "memory" },
  time: { label: "Time", icon: "clock" },
  wait: { label: "Wait", icon: "history" },
  io: { label: "I/O", icon: "sortBoth" },
};

export type Attempts = "last" | "all";

/** Label and value rows: a card of the phone. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="sp-perf-facts">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Radios<K extends string>({ legend, value, options, onChange, disabled, why }: { legend: string; value: K; options: { key: K; label: string; off?: boolean }[]; onChange: (k: K) => void; disabled?: boolean; why?: string }) {
  const name = useId();
  const reason = useId();
  return (
    <fieldset className="sp-perf-radios" disabled={disabled} aria-describedby={why ? reason : undefined}>
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.key}>
          <input type="radio" name={name} checked={value === o.key} disabled={o.off} onChange={() => onChange(o.key)} />
          {o.label}
        </label>
      ))}
      {why && (
        <span id={reason} className="sp-muted">
          {why}
        </span>
      )}
    </fieldset>
  );
}

export function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function MetricControls({
  tab,
  shown,
  choice,
  has = () => true,
  onTab,
  onSub,
  onScale,
  attempts,
  onAttempts,
}: {
  tab: PerfTab;
  /** The tabs offered. */
  shown: PerfTab[];
  choice: ReturnType<typeof chosenMetric>;
  /** Whether a sub-choice's metric has a value; true where the screen cannot know. */
  has?: (metric: PerfMetric) => boolean;
  onTab: (tab: PerfTab) => void;
  onSub: (metric: PerfMetric) => void;
  onScale: (scale: Scale) => void;
  attempts: Attempts;
  onAttempts: (attempts: Attempts) => void;
}) {
  const { used, metric, percentOff } = choice;
  const sub = SUB_CHOICES[tab];
  return (
    <div className="sp-perf-controls">
      <PillTabs id="perf-metric" label="Metric" value={tab} onChange={onTab} tabs={shown.map((t) => ({ key: t, ...TABS[t] }))} />
      {sub && (
        <Radios legend={sub.legend} value={used} options={sub.options.map((o) => ({ key: o.metric, label: o.label, off: !has(o.metric) }))} onChange={onSub} />
      )}
      <Radios
        legend="Show"
        value={OF_REQUEST[used] === metric ? "request" : "used"}
        options={[
          { key: "used", label: "Used" },
          { key: "request", label: "% of request" },
        ]}
        onChange={onScale}
        disabled={percentOff}
        why={percentOff ? "No request for this metric" : undefined}
      />
      <Radios
        legend="Count"
        value={attempts}
        options={[
          { key: "last", label: "Last attempt" },
          { key: "all", label: "Every attempt" },
        ]}
        onChange={onAttempts}
      />
    </div>
  );
}
