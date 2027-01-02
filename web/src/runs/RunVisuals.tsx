import type { CSSProperties, ReactNode } from "react";
import type { Counts } from "../api";
import { Icon, type IconName } from "../icons";
import { sum, total, tone } from "./stateWord";

// The small graphical pieces of the run page (Run C): the segmented progress bar, the state node,
// the resource meter and the icon pill tabs. Local to runs/; the text beside each piece says the
// value, so the drawing itself is decoration (aria-hidden).

/** The task states as bar segments, in the order they are drawn. */
const SEGMENTS = [
  { key: "succeeded", states: ["succeeded"] },
  { key: "cached", states: ["cached", "stored"] },
  { key: "running", states: ["running"] },
  { key: "queued", states: ["submitted"] },
  { key: "failed", states: ["failed"] },
] as const;

/** One bar of a process, stage or run: done, cached, running (striped), queued and failed side by
 * side over the total; `lower` hatches the rest, as a checkpoint may add more (ui-spec §5.2). */
export function SegBar({ counts, lower = false, size = "md", of = 0 }: { counts: Counts; lower?: boolean; size?: "sm" | "md" | "lg"; /** The expected total, when tasks are still to be created. */ of?: number }) {
  const all = Math.max(of, total(counts));
  return (
    <span className="sp-segbar" data-size={size} data-lower={lower || undefined} aria-hidden="true">
      {all > 0 &&
        SEGMENTS.map(({ key, states }) => {
          const n = sum(counts, ...states);
          return n > 0 ? <i key={key} data-seg={key} style={{ width: `${(n / all) * 100}%` }} /> : null;
        })}
    </span>
  );
}

/** The words of the bar's segments, and of the rest (pending), in the legend. */
export const LEGEND = [...SEGMENTS.map((s) => ({ ...s, word: s.key as string })), { key: "pending", states: ["pending"], word: "pending" }];

/** The bar's legend: a swatch, the count and the word of each state that has tasks, in the bar's
 * order, then the rest (pending). The list is the text; the swatches are decoration. */
export function SegLegend({ counts, label }: { counts: Counts; label: string }) {
  const shown = LEGEND.map((l) => ({ ...l, n: sum(counts, ...l.states) })).filter((l) => l.n > 0);
  if (!shown.length) return null;
  return (
    <ul className="sp-seglegend" aria-label={label}>
      {shown.map((l) => (
        <li key={l.key}>
          <i data-seg={l.key} aria-hidden="true" />
          <b>{l.n}</b> {l.word}
        </li>
      ))}
    </ul>
  );
}

/** Task durations as one small mark: a line from the shortest to the longest, a tick at the median,
 * on a scale from zero to `scale` (the time limit, else the longest). The values are in the text
 * beside it. */
export function RangeMark({ min, median, max, scale }: { min: number; median: number; max: number; scale: number }) {
  const at = (v: number) => (scale > 0 ? Math.min(100, (v / scale) * 100) : 0);
  return (
    <span className="sp-range" aria-hidden="true">
      <i className="sp-range-span" style={{ left: `${at(min)}%`, width: `${Math.max(0, at(max) - at(min))}%` }} />
      <i className="sp-range-median" style={{ left: `${at(median)}%` }} />
    </span>
  );
}

/** The state of a process row as a small dot, in the state's tone: filled with a tiny check or cross
 * once it is done or failed, a ring that fills with its progress while it runs, a hollow ring while it
 * waits. The state's word is the title and the row's description; the dot is decoration. */
export function StateDot({ state, title, progress = 0 }: { state: string; title?: string; progress?: number }) {
  const t = tone(state);
  const done = t === "succeeded" || t === "cached";
  return (
    <span className="sp-pdot" data-tone={t} title={title} style={t === "running" ? ({ "--p": `${Math.round(progress * 100)}%` } as CSSProperties) : undefined} aria-hidden="true">
      {done && <Icon name="check" size="mark" />}
      {t === "failed" && <Icon name="cross" size="mark" />}
    </span>
  );
}

/** Used over asked as a bar: violet below 90 %, review above (near the limit). The values are in
 * the text beside it. */
export function Meter({ used, asked }: { used: number | null; asked: number | null }) {
  const ratio = used !== null && asked !== null && asked > 0 ? Math.min(1, used / asked) : null;
  return (
    <span className="sp-meter" data-near={(ratio !== null && ratio > 0.9) || undefined} data-empty={ratio === null || undefined} aria-hidden="true">
      {ratio !== null && <i style={{ width: `${ratio * 100}%` }} />}
    </span>
  );
}

export interface PillTab<K extends string> {
  key: K;
  label: string;
  icon: IconName;
}

/** An icon pill tab bar (a well with a raised pill for the open tab, as depictio Projects'
 * toggles): `<button role="tab">`, roving tabindex, arrows, Home and End. Each tab is
 * `${id}-${key}` and controls `${id}-panel-${key}`. */
export function PillTabs<K extends string>({
  tabs,
  value,
  onChange,
  label,
  id,
  trailing,
}: {
  tabs: PillTab<K>[];
  value: K;
  onChange: (key: K) => void;
  label: string;
  id: string;
  trailing?: ReactNode;
}) {
  const move = (to: number, list: HTMLElement) => {
    const next = tabs[(to + tabs.length) % tabs.length].key;
    onChange(next);
    list.querySelector<HTMLButtonElement>(`[data-view="${next}"]`)?.focus();
  };
  return (
    <div
      className="sp-pilltabs"
      role="tablist"
      aria-label={label}
      onKeyDown={(event) => {
        const at = tabs.findIndex((t) => t.key === value);
        const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (to === undefined) return;
        event.preventDefault();
        move(to, event.currentTarget);
      }}
    >
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          data-view={t.key}
          id={`${id}-${t.key}`}
          aria-controls={`${id}-panel-${t.key}`}
          aria-selected={value === t.key}
          tabIndex={value === t.key ? 0 : -1}
          onClick={() => onChange(t.key)}
        >
          <Icon name={t.icon} />
          {t.label}
        </button>
      ))}
      {trailing}
    </div>
  );
}
