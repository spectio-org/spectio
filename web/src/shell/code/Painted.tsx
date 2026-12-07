import type { ReactNode } from "react";
import type { Span } from "./highlight";
import "./code.css";

/** Search matches on a line: their starts, their length, and which one is current (-1: none). */
export interface Marks {
  hits: number[];
  size: number;
  current: number;
}

/** A line's text as nodes: each highlighted stretch a `<span>` of its token class, each search
 * match a `<mark>` (the current one `data-current`) around the stretches it covers. */
export function painted(text: string, spans: Span[] = [], marks?: Marks): ReactNode[] {
  const hits = marks?.size ? marks.hits : [];
  if (!spans.length && !hits.length) return [text];
  const cuts = new Set([0, text.length]);
  for (const s of spans) cuts.add(s.from).add(s.to);
  for (const h of hits) cuts.add(h).add(Math.min(h + marks!.size, text.length));
  const points = [...cuts].filter((n) => n >= 0 && n <= text.length).sort((a, b) => a - b);

  const out: ReactNode[] = [];
  let open: { hit: number; parts: ReactNode[] } | null = null;
  let s = 0;
  const close = () => {
    if (!open) return;
    out.push(
      <mark key={`m${open.hit}`} data-current={open.hit === marks!.current || undefined}>
        {open.parts}
      </mark>,
    );
    open = null;
  };
  for (let i = 0; i < points.length - 1; i++) {
    const [from, to] = [points[i], points[i + 1]];
    while (s < spans.length && spans[s].to <= from) s++;
    const cls = s < spans.length && spans[s].from <= from ? spans[s].cls : null;
    const piece = text.slice(from, to);
    const node = cls ? (
      <span key={from} className={cls}>
        {piece}
      </span>
    ) : (
      piece
    );
    const hit = hits.findIndex((h) => h <= from && from < h + marks!.size);
    if (hit !== (open as { hit: number } | null)?.hit) close();
    if (hit < 0) out.push(node);
    else {
      open ??= { hit, parts: [] };
      open.parts.push(node);
    }
  }
  close();
  return out;
}
