// The Graph tab's layout (ui-spec §4.14, board Proposal-Graph-A, option A): stages, then one
// stage's steps. Pure and deterministic: the same document gives the same map. No React here.
import { collapsedSubworkflow } from "./model";
import type { GraphDocument, GraphNode } from "./types";

export type Link = [string, string];

export interface Group {
  id: string;
  /** Written for people; `full` is everything the document calls it. */
  name: string;
  full: string;
  steps: string[];
}

export interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** "from <stage>" or "to <stage>", in a stage's map. */
export interface Pill extends Box {
  dir: "from" | "to";
  group: string;
}

export interface Path {
  a: string;
  b: string;
  /** The stepped line, its arrow head, and (a loop between stages) the head at its start. */
  d: string;
  tip: string;
  tail: string;
  points: [number, number][];
}

export interface Layout {
  boxes: Box[];
  paths: Path[];
  width: number;
  height: number;
}

/** More top groups than this: a numbered grid without links, never a tiny map. */
export const MAX_LINKED_GROUPS = 10;
/** Up to this many steps there is no overview. */
export const SMALL = 12;
/** A stage without links and more steps than this folds its subworkflows. */
export const FOLD_OVER = 24;
export const OTHER = "other";

const key = (a: string, b: string) => `${a}\u0000${b}`;

// ---- groups ----------------------------------------------------------------------------------

/** A name as people write it: SAMTOOLS_STATS is "Samtools stats". */
export function humanName(name: string): string {
  const last = name.split(":").at(-1)!;
  // a short word in capitals (QC, SV) stays as it is
  if (!/_/.test(last) && !/^[A-Z][A-Z0-9]{3,}$/.test(last)) return last;
  const words = last.replace(/_+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A stage's name for its box: "A + B + C" too long to read is "A + 2 more". */
export function groupTitle(name: string): string {
  const parts = name.split(/\s\+\s|,\s+/).map(humanName);
  const all = parts.join(", ");
  return parts.length > 1 && all.length > 44 ? `${parts[0]} + ${parts.length - 1} more` : all;
}

/** A long step name loses its middle, never its end. */
export function cutName(name: string, width: number): string {
  const upper = name === name.toUpperCase();
  const max = Math.max(10, Math.floor((width - 44) / (upper ? 8.4 : 7)));
  if (name.length <= max) return name;
  const last = name.split("_").at(-1)!;
  const tail = last.length >= 4 && last.length <= max / 2 ? last : name.slice(-Math.floor(max / 2));
  return `${name.slice(0, Math.max(1, max - 1 - tail.length))}…${tail}`;
}

/** The run's stages when it has some, else its top subworkflows (a wrapper holding everything is
 * skipped for its children), else none. Steps outside every group go to "Other steps". */
export function topGroups(doc: GraphDocument): Group[] {
  const names = new Map(doc.groups.map((g) => [g.id, g.name]));
  const rank = new Map(doc.groups.map((g, i) => [g.id, i]));
  const by = (of: (n: GraphNode) => string | null): Group[] => {
    const found = new Map<string, string[]>();
    for (const n of doc.nodes) {
      const id = of(n) ?? OTHER;
      found.set(id, [...(found.get(id) ?? []), n.id]);
    }
    const at = (id: string) => (id === OTHER ? Infinity : rank.get(id) ?? doc.groups.length);
    return [...found]
      .sort(([a], [b]) => at(a) - at(b))
      .map(([id, steps]) => {
        const full = id === OTHER ? "Other steps" : names.get(id) ?? id.replace(/^(stage|sub|file):/, "");
        return { id, full, name: id === OTHER ? full : groupTitle(full), steps };
      });
  };
  const staged = by((n) => (n.stage_id ? `stage:${n.stage_id}` : null));
  if (staged.filter((g) => g.id !== OTHER).length > 1) return staged;
  const outer = collapsedSubworkflow(doc);
  const subs = by((n) => outer.get(n.id) ?? null);
  if (subs.some((g) => g.id !== OTHER) && subs.length > 1) return subs;
  return staged.some((g) => g.id !== OTHER) ? staged : [];
}

// ---- links -----------------------------------------------------------------------------------

/** Sets aside the links that close a loop (depth first, in the order given). */
export function acyclic(ids: string[], edges: Link[]): { edges: Link[]; back: Link[] } {
  const out = new Map<string, number[]>();
  edges.forEach(([a], i) => out.set(a, [...(out.get(a) ?? []), i]));
  const seen = new Map<string, 1 | 2>();
  const back = new Set<number>();
  const go = (u: string) => {
    seen.set(u, 1);
    for (const i of out.get(u) ?? []) {
      const v = edges[i][1];
      if (seen.get(v) === 1) back.add(i);
      else if (!seen.has(v)) go(v);
    }
    seen.set(u, 2);
  };
  for (const id of ids) if (!seen.has(id)) go(id);
  return { edges: edges.filter((_, i) => !back.has(i)), back: edges.filter((_, i) => back.has(i)) };
}

/** Transitive reduction: a link goes when another path already says it. */
export function reduce(edges: Link[]): Link[] {
  const out = new Map<string, string[]>();
  for (const [a, b] of edges) out.set(a, [...(out.get(a) ?? []), b]);
  return edges.filter(([a, b]) => {
    const seen = new Set<string>();
    const stack = out.get(a)!.filter((n) => n !== b);
    while (stack.length) {
      const n = stack.pop()!;
      if (n === b) return false;
      if (seen.has(n)) continue;
      seen.add(n);
      stack.push(...(out.get(n) ?? []));
    }
    return true;
  });
}

/** The document's links between different steps, once each, without loops or implied links. */
export function stepLinks(doc: GraphDocument): Link[] {
  const ids = doc.nodes.map((n) => n.id);
  const known = new Set(ids);
  const seen = new Map<string, Link>();
  for (const e of doc.edges) if (e.source !== e.target && known.has(e.source) && known.has(e.target)) seen.set(key(e.source, e.target), [e.source, e.target]);
  return reduce(acyclic(ids, [...seen.values()]).edges);
}

/** The links between groups: merged, loop-closing ones kept as a second head (`both`). */
export function groupLinks(groups: Group[], links: Link[]): { edges: Link[]; both: Set<string> } {
  const of = new Map(groups.flatMap((g) => g.steps.map((s) => [s, g.id] as const)));
  const seen = new Map<string, Link>();
  for (const [a, b] of links) {
    const x = of.get(a)!;
    const y = of.get(b)!;
    if (x !== y) seen.set(key(x, y), [x, y]);
  }
  const { edges, back } = acyclic(groups.map((g) => g.id), [...seen.values()]);
  return { edges: reduce(edges), both: new Set(back.map(([a, b]) => key(b, a))) };
}

// ---- rows ------------------------------------------------------------------------------------

interface Cell {
  r: number;
  s: number;
}

/** The work one map may spend looking for a better arrangement, counted, not timed. */
const BUDGET = 500_000;

/** Ranks (longest path) cut into rows of at most `slots`; then each step tries the cells between
 * the steps it follows and the steps it feeds, and keeps the one that gives the shortest, least
 * crossed links, until nothing improves. `edges` must have no loop. */
export function grid(ids: string[], edges: Link[], slots: number): { pos: Map<string, Cell>; rows: string[][] } {
  const index = new Map(ids.map((id, i) => [id, i]));
  const E = edges.map(([a, b]) => [index.get(a)!, index.get(b)!] as const);
  const pre: number[][] = ids.map(() => []);
  const suc: number[][] = ids.map(() => []);
  const of: number[][] = ids.map(() => []);
  E.forEach(([a, b], i) => {
    pre[b].push(a);
    suc[a].push(b);
    of[a].push(i);
    of[b].push(i);
  });
  const rank = new Array<number>(ids.length).fill(-1);
  const R = (i: number): number => (rank[i] >= 0 ? rank[i] : (rank[i] = pre[i].length ? 1 + Math.max(...pre[i].map(R)) : 0));
  ids.forEach((_, i) => R(i));

  let spent = 0;
  const arrange = (turn: number) => {
    const pos: Cell[] = ids.map(() => ({ r: 0, s: 0 }));
    let n = 0;
    const top = Math.max(0, ...rank);
    for (let r = 0; r <= top; r++) {
      const all = ids.map((_, i) => i).filter((i) => rank[i] === r);
      if (turn % 2) all.reverse();
      all.unshift(...all.splice(turn >> 1));
      for (let k = 0; k < all.length; k += slots, n++) all.slice(k, k + slots).forEach((i, s) => (pos[i] = { r: n, s }));
    }
    const cell = new Map<number, number>();
    const at = (r: number, s: number) => r * slots + s;
    pos.forEach((p, i) => cell.set(at(p.r, p.s), i));
    const clear = (s: number, p: Cell, q: Cell) => {
      for (let r = p.r + 1; r < q.r; r++) if (cell.has(at(r, s))) return false;
      return true;
    };
    const long = (e: number) => pos[E[e][1]].r - pos[E[e][0]].r > 1;
    const blocked = (e: number) => {
      const p = pos[E[e][0]];
      const q = pos[E[e][1]];
      return q.r - p.r > 1 && !clear(q.s, p, q) && !clear(p.s, p, q) ? 6 : 0;
    };
    const crosses = (i: number, j: number) => {
      const p = pos[E[i][0]];
      const q = pos[E[i][1]];
      const u = pos[E[j][0]];
      const v = pos[E[j][1]];
      return u.r < q.r && p.r < v.r && (p.s - u.s) * (q.s - v.s) < 0 ? 2 : 0;
    };
    const touched = new Uint8Array(E.length);
    /** The part of the cost that moving `moved` can change. */
    const cost = (moved: number[], links: number[], lengths: number[]) => {
      let c = 0;
      for (const e of links) {
        const p = pos[E[e][0]];
        const q = pos[E[e][1]];
        c += Math.abs(p.s - q.s) + (q.r - p.r - 1) * 0.6;
        for (let j = 0; j < E.length; j++) if (!touched[j] || j < e) c += crosses(e, j);
      }
      for (const e of links) c += blocked(e);
      for (const e of lengths) if (!touched[e]) c += blocked(e);
      for (const i of moved) c += pos[i].s * 0.03 + pos[i].r * 0.05;
      spent += links.length * E.length + lengths.length;
      return c;
    };
    const put = (i: number, r: number, s: number) => {
      const was = pos[i];
      const k = at(r, s);
      const o = cell.get(k);
      cell.delete(at(was.r, was.s));
      if (o !== undefined) {
        pos[o] = { r: was.r, s: was.s };
        cell.set(at(was.r, was.s), o);
      }
      pos[i] = { r, s };
      cell.set(k, i);
    };
    const fits = (i: number) => pre[i].every((p) => pos[p].r < pos[i].r) && suc[i].every((p) => pos[p].r > pos[i].r);
    const limit = spent + BUDGET / 2;
    for (let sweep = 0, moved = true; moved && sweep < 12 && spent < limit; sweep++) {
      moved = false;
      for (let i = 0; i < ids.length && spent < limit; i++) {
        let to: Cell | null = null;
        let gain = 1e-6;
        const { r: r0, s: s0 } = pos[i];
        const lo = Math.max(-1, ...pre[i].map((p) => pos[p].r)) + 1;
        const hi = Math.min(n, ...suc[i].map((p) => pos[p].r)) - 1;
        for (let r = lo; r <= hi && spent < limit; r++)
          for (let s = 0; s < slots; s++) {
            if (r === r0 && s === s0) continue;
            const o = cell.get(at(r, s));
            const both = o === undefined ? [i] : [i, o];
            const links = [...new Set(both.flatMap((x) => of[x]))];
            for (const e of links) touched[e] = 1;
            // a swap fills the same cells: only a move to a free one changes what is blocked
            const lengths: number[] = [];
            if (o === undefined) for (let e = 0; e < E.length; e++) if (long(e)) lengths.push(e);
            const before = cost(both, links, lengths);
            put(i, r, s);
            if (o === undefined || fits(o)) {
              const better = before - cost(both, links, lengths);
              if (better > gain) {
                gain = better;
                to = { r, s };
              }
            }
            put(i, r0, s0);
            for (const e of links) touched[e] = 0;
          }
        if (to) {
          put(i, to.r, to.s);
          moved = true;
        }
      }
    }
    // the whole cost, to compare the starting points
    let total = 0;
    for (let e = 0; e < E.length; e++) {
      const p = pos[E[e][0]];
      const q = pos[E[e][1]];
      total += Math.abs(p.s - q.s) + (q.r - p.r - 1) * 0.6 + blocked(e);
      for (let j = 0; j < e; j++) total += crosses(e, j);
    }
    for (const p of pos) total += p.s * 0.03 + p.r * 0.05;
    return { pos, total };
  };

  let best = arrange(0);
  for (let turn = 1; turn < 8 && spent < BUDGET; turn++) {
    const next = arrange(turn);
    if (next.total < best.total) best = next;
  }
  const full = [...new Set(best.pos.map((p) => p.r))].sort((a, b) => a - b);
  const rows: string[][] = full.map(() => []);
  const pos = new Map<string, Cell>();
  ids.forEach((id, i) => {
    const p = { r: full.indexOf(best.pos[i].r), s: best.pos[i].s };
    pos.set(id, p);
    rows[p.r].push(id);
  });
  return { pos, rows };
}

// ---- routes ----------------------------------------------------------------------------------

interface Geometry {
  /** A box across the rows, and the gap between two. */
  cell: number;
  gapC: number;
  /** A box along the rows, and the gap between two rows. */
  size: number;
  gapM: number;
  slots: number;
  /** Rows run left to right. */
  lr: boolean;
}

interface Hop {
  gap: number;
  from: number;
  to: number;
  key: string;
  at: number;
}

/** Stepped links in the gaps between rows: one track per source, and a free column or a gutter
 * when a link passes other rows. `inset`: how far a box stops short of its cell. */
export function route(edges: Link[], pos: Map<string, Cell>, rows: string[][], g: Geometry, inset: Map<string, number> = new Map(), both: Set<string> = new Set()): Path[] {
  const C = (s: number) => s * (g.cell + g.gapC) + g.cell / 2;
  const top = (r: number) => r * (g.size + g.gapM);
  const hops: Hop[] = [];
  const used: { c: number; a: string; b: string; r1: number; r2: number }[] = [];
  const list = edges.map(([a, b]) => {
    const p = pos.get(a)!;
    const q = pos.get(b)!;
    const twice = both.has(key(a, b));
    const c1 = C(p.s) + (twice ? 17 : 0);
    const c2 = C(q.s);
    const mine: Hop[] = [];
    const ka = `${twice ? "two" : "a"}${a}`;
    const hop = (gap: number, from: number, to: number, k: string) => {
      if (from === to) return;
      const h = { gap, from, to, key: k, at: 0 };
      hops.push(h);
      mine.push(h);
    };
    const e = { a, b, p, q, c1, c2, mine, twice };
    if (q.r === p.r + 1) {
      hop(p.r, c1, c2, ka);
      return e;
    }
    const free = (s: number) => {
      for (let r = p.r + 1; r < q.r; r++) if (rows[r].some((i) => pos.get(i)!.s === s)) return false;
      return true;
    };
    const candidates: [number, number][] = [];
    if (free(q.s)) candidates.push([c2, 0]);
    if (free(p.s)) candidates.push([c1, 0.5]);
    for (let s = 0; s <= g.slots; s++) for (const o of [-4, 4]) candidates.push([C(s) - (g.cell + g.gapC) / 2 + o, 60]);
    const score = ([c, w]: [number, number]) => w + Math.abs(c - c1) + Math.abs(c - c2) + used.filter((u) => Math.abs(u.c - c) < 3 && u.a !== a && u.b !== b && u.r1 < q.r && p.r < u.r2).length * 300;
    let c = candidates[0][0];
    let low = Infinity;
    for (const candidate of candidates) {
      const v = score(candidate);
      if (v < low) {
        low = v;
        c = candidate[0];
      }
    }
    used.push({ c, a, b, r1: p.r, r2: q.r });
    hop(p.r, c1, c, ka);
    hop(q.r - 1, c, c2, c === c1 ? ka : `b${b}`);
    return e;
  });
  // the tracks of each gap, ordered so they cross as little as possible
  for (let r = 0; r < rows.length; r++) {
    const here = hops.filter((h) => h.gap === r);
    if (!here.length) continue;
    const tracks = [...new Set(here.map((h) => h.key))].map((k) => {
      const x = here.filter((h) => h.key === k);
      const ends = x.flatMap((h) => [h.from, h.to]);
      return { x, lo: Math.min(...ends), hi: Math.max(...ends), i: x.map((h) => h.from), o: x.map((h) => h.to) };
    });
    type Track = (typeof tracks)[number];
    const inside = (v: number, t: Track) => v > t.lo && v < t.hi;
    const bad = (order: Track[]) => {
      let c = 0;
      order.forEach((A, i) =>
        order.forEach((B, j) => {
          if (i <= j) return; // A lies below B
          for (const v of A.i) c += B.o.includes(v) ? 5 : inside(v, B) ? 1 : 0;
          for (const v of B.o) if (inside(v, A)) c += 1;
        }),
      );
      return c;
    };
    let best = tracks;
    let low = bad(tracks);
    const permute = (rest: Track[], got: Track[]) => {
      if (low === 0) return;
      if (!rest.length) {
        const c = bad(got);
        if (c < low) {
          low = c;
          best = got;
        }
        return;
      }
      rest.forEach((x, i) => permute(rest.filter((_, k) => k !== i), [...got, x]));
    };
    if (tracks.length < 7) permute(tracks, []);
    const step = Math.min(8, (g.gapM - 16) / Math.max(1, tracks.length - 1));
    best.forEach((t, i) => t.x.forEach((h) => (h.at = top(r) + g.size + g.gapM / 2 - 2 + (i - (tracks.length - 1) / 2) * step)));
  }
  const xy = ([c, m]: [number, number]): [number, number] => (g.lr ? [m, c] : [c, m]);
  return list.map((e) => {
    const raw: [number, number][] = [[e.c1, top(e.p.r) + g.size - (inset.get(e.a) ?? 0)]];
    for (const h of e.mine) raw.push([h.from, h.at], [h.to, h.at]);
    raw.push([e.c2, top(e.q.r) + (inset.get(e.b) ?? 0) - 2]);
    const points = raw.map(xy).filter((p, i, all) => i === 0 || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
    let d = `M${points[0]}`;
    for (let i = 1; i < points.length - 1; i++) {
      const [x0, y0] = points[i - 1];
      const [x, y] = points[i];
      const [x1, y1] = points[i + 1];
      const l0 = Math.hypot(x - x0, y - y0);
      const l1 = Math.hypot(x1 - x, y1 - y);
      const k = Math.min(6, l0 / 2, l1 / 2);
      d += `L${x - ((x - x0) / l0) * k} ${y - ((y - y0) / l0) * k}Q${x} ${y} ${x + ((x1 - x) / l1) * k} ${y + ((y1 - y) / l1) * k}`;
    }
    const [x, y] = points[points.length - 1];
    const [fx, fy] = points[0];
    d += `L${x} ${y}`;
    const tip = g.lr ? `M${x + 1} ${y}l-7 -4v8z` : `M${x} ${y + 1}l-4 -7h8z`;
    return { a: e.a, b: e.b, d, tip, tail: e.twice ? `M${fx - 1} ${fy}l7 -4v8z` : "", points };
  });
}

// ---- a stage's steps -------------------------------------------------------------------------

export const STEP_H = 46;
export const PILL_H = 28;
const STEP_MAX = 192;
const STEP_GAP = 16;
const ROW_GAP = 34;
/** Room for the gutters a long link runs in, left and right of the columns. */
export const GUTTER = 14;

/** Rows of at most 4, 3 or 2 boxes, and the boxes' width, for a map `width` wide. */
export function columns(width: number): { slots: number; cell: number; gap: number } {
  const room = width - 2 * GUTTER;
  const slots = room >= 4 * 164 + 3 * STEP_GAP ? 4 : room >= 3 * 164 + 2 * STEP_GAP ? 3 : 2;
  const gap = room < 360 ? 10 : STEP_GAP;
  return { slots, gap, cell: Math.min(STEP_MAX, Math.floor((room - (slots - 1) * gap) / slots)) };
}

export interface StageMap extends Layout {
  pills: Pill[];
  /** Steps with no known link, drawn apart. */
  lone: string[];
  /** The lines' ends: a step's id, or a pill's. */
}

/** The map of the steps `mine` (a group's): links to other groups end on a pill with its name. */
export function stageMap(mine: string[], groupOf: Map<string, string>, links: Link[], width: number): StageMap {
  const own = new Set(mine);
  const seen = new Map<string, Link>();
  const pills = new Map<string, { dir: "from" | "to"; group: string }>();
  const pill = (dir: "from" | "to", step: string) => {
    const group = groupOf.get(step)!;
    const id = `\u0001${dir}\u0000${group}`;
    pills.set(id, { dir, group });
    return id;
  };
  for (const [a, b] of links) {
    if (!own.has(a) && !own.has(b)) continue;
    const from = own.has(a) ? a : pill("from", a);
    const to = own.has(b) ? b : pill("to", b);
    seen.set(key(from, to), [from, to]);
  }
  const edges = [...seen.values()];
  const linked = new Set(edges.flat());
  const ids = [...[...pills.keys()].filter((i) => pills.get(i)!.dir === "from"), ...mine.filter((i) => linked.has(i)), ...[...pills.keys()].filter((i) => pills.get(i)!.dir === "to")];
  const { slots, cell, gap } = columns(width);
  const G = grid(ids, edges, slots);
  const inset = new Map([...pills.keys()].map((i) => [i, (STEP_H - PILL_H) / 2]));
  const paths = route(edges, G.pos, G.rows, { cell, gapC: gap, size: STEP_H, gapM: ROW_GAP, slots, lr: false }, inset);
  const boxes: Box[] = [];
  const out: Pill[] = [];
  for (const id of ids) {
    const p = G.pos.get(id)!;
    const x = p.s * (cell + gap);
    const y = p.r * (STEP_H + ROW_GAP);
    const port = pills.get(id);
    if (port) out.push({ id, x, y: y + inset.get(id)!, w: cell, h: PILL_H, ...port });
    else boxes.push({ id, x, y, w: cell, h: STEP_H });
  }
  return {
    boxes,
    pills: out,
    paths,
    lone: mine.filter((i) => !linked.has(i)),
    width: slots * (cell + gap) - gap,
    height: G.rows.length ? G.rows.length * (STEP_H + ROW_GAP) - ROW_GAP : 0,
  };
}

// ---- the overview ----------------------------------------------------------------------------

export const STAGE_H = 70;

/** The stages and their merged links: left to right when that fits in `width`, else top down in
 * a few rows; null when neither does (the caller draws a numbered grid). */
export function overview(groups: Group[], links: Link[], width: number): Layout | null {
  if (groups.length < 2 || groups.length > MAX_LINKED_GROUPS) return null;
  const { edges, both } = groupLinks(groups, links);
  if (!edges.length) return null;
  const ids = groups.map((g) => g.id);
  const room = width - 2 * GUTTER;
  const across = grid(ids, edges, 3);
  const R = across.rows.length;
  const gapM = R > 4 || room < 780 ? 28 : 44;
  const w = Math.min(240, Math.floor((room - (R - 1) * gapM) / R));
  if (w >= 128) {
    const paths = route(edges, across.pos, across.rows, { cell: STAGE_H, gapC: 14, size: w, gapM, slots: 3, lr: true }, new Map(), both);
    const boxes = ids.map((id) => {
      const p = across.pos.get(id)!;
      return { id, x: p.r * (w + gapM), y: p.s * (STAGE_H + 14), w, h: STAGE_H };
    });
    return { boxes, paths, width: R * (w + gapM) - gapM, height: Math.max(...boxes.map((b) => b.y + b.h)) };
  }
  const { slots, cell, gap } = columns(width);
  const down = grid(ids, edges, slots);
  if (down.rows.length > 4) return null;
  const paths = route(edges, down.pos, down.rows, { cell, gapC: gap, size: STAGE_H, gapM: ROW_GAP, slots, lr: false }, new Map(), both);
  const boxes = ids.map((id) => {
    const p = down.pos.get(id)!;
    return { id, x: p.s * (cell + gap), y: p.r * (STAGE_H + ROW_GAP), w: cell, h: STAGE_H };
  });
  return { boxes, paths, width: slots * (cell + gap) - gap, height: down.rows.length * (STAGE_H + ROW_GAP) - ROW_GAP };
}
