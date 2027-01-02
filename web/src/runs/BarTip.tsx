import { Tooltip } from "@mantine/core";
import type { ReactElement } from "react";
import type { Counts } from "../api";
import { LEGEND } from "./RunVisuals";
import { sum, total } from "./stateWord";

// The detail of a bar (Thomas, 2027-01-02): what each colour stands for, its count and its share.
// The same numbers stay readable without a pointer: the legend or the counts beside the bar.

export interface Tally {
  key: string;
  word: string;
  n: number;
}

/** A bar's lines: the states that have something, in the bar's order; `of` adds the rest of a known
 * total that no task stands for yet. */
export function tallies(counts: Counts, of = 0): Tally[] {
  const shown = LEGEND.map((l) => ({ key: l.key, word: l.word, n: sum(counts, ...l.states) })).filter((l) => l.n > 0);
  const rest = of - total(counts);
  return rest > 0 ? [...shown, { key: "rest", word: "to come", n: rest }] : shown;
}

/** The tooltip of a bar: a title, then one line per state. Opens on hover, on focus inside it and
 * on a tap. `children` is the element it opens on. */
export function BarTip({ title, lines, note, children }: { title: string; lines: Tally[]; note?: string; children: ReactElement }) {
  const all = lines.reduce((n, l) => n + l.n, 0);
  return (
    <Tooltip
      events={{ hover: true, focus: true, touch: true }}
      label={
        <span className="sp-bartip">
          <strong>{title}</strong>
          {lines.map((l) => (
            <span key={l.key} className="sp-bartip-line">
              <i data-seg={l.key} aria-hidden="true" />
              <b>{l.n.toLocaleString("en-US")}</b> <span>{l.word}</span> <span className="sp-bartip-share">{share(l.n, all)}</span>
            </span>
          ))}
          {note && <span className="sp-bartip-note">{note}</span>}
        </span>
      }
    >
      {children}
    </Tooltip>
  );
}

/** "12 %", and "< 1 %" for what would round to nothing. */
function share(n: number, all: number): string {
  const p = (100 * n) / all;
  return p > 0 && p < 1 ? "< 1 %" : `${Math.round(p)} %`;
}
