// The Graph tab's default view (ui-spec §4.14, board Proposal-Graph-A, option A): the stages, then
// the open stage's steps, as plain HTML boxes over one SVG of links. No zoom: the page scrolls.
// Every box is a button that says its state; pipeline text is rendered as text only.
import { ActionIcon, Menu, NativeSelect, TextInput } from "@mantine/core";
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { ProcessStatus } from "../../api";
import { Icon } from "../../icons";
import { usePhone } from "../../shell/layout";
import { Toolbar } from "../../shell/Toolbar";
import { FOLD_OVER, GUTTER, type Group, type Layout, OTHER, SMALL, columns, cutName, overview, stageMap, stepLinks, topGroups } from "./flow";
import { type ExportKind, GICONS, OVERLAY_HELP, ariaOf, exportGraph, overlayText, progress, statusTone, statusWord } from "./GraphView";
import { type ViewNode, aggregateStatus, bandOf, collapse, criticalPath, durationOf, heat, overlayValue, search, statusAt } from "./model";
import { type GraphSettings, OVERLAYS } from "./settings";
import type { GraphDocument } from "./types";
import "./flow.css";

interface Props {
  /** The graph without the steps this run did not use. */
  doc: GraphDocument;
  title: string;
  settings: GraphSettings;
  onSettings: (patch: Partial<GraphSettings>) => void;
  replayAt: number | null;
  /** Starts or ends the replay; null when the run has no times to replay. */
  onReplay: (() => void) | null;
  replay: ReactNode;
  /** No room beside the maps: the details are a sheet, and there is no stage card. */
  narrow: boolean;
  /** The open step's or link's details. */
  details: ReactNode;
  onChoose: (id: string | null) => void;
  notes?: ReactNode;
}

/** "40 s", "52 min", "1 h 45". */
export function shortTime(s: number): string {
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}`;
}

const many = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The four looks of a box: finished is quiet, colour is for running and failed, the rest muted. */
type Mark = "ok" | "run" | "fail" | "wait";
const markOf = (s: ProcessStatus | null): Mark => (s === "failed" ? "fail" : s === "running" ? "run" : s === "done" || s === "up_to_date" ? "ok" : "wait");

function Check({ mark }: { mark: Mark }) {
  return (
    <span className="sp-sf-mark" data-mark={mark} aria-hidden="true">
      {mark === "ok" && <Icon name="check" size="mark" />}
      {mark === "fail" && <Icon name="cross" size="mark" />}
    </span>
  );
}

/** The links of a map: one picture, hidden from a screen reader (each step's panel lists them). */
function Lines({ layout, lit }: { layout: Layout; lit: string | null }) {
  const draw = (on: boolean) => {
    const mine = layout.paths.filter((p) => (lit !== null && (p.a === lit || p.b === lit)) === on);
    return (
      <g data-lit={on || undefined} data-dim={(lit !== null && !on) || undefined}>
        <path className="sp-sf-line" d={mine.map((p) => p.d).join("")} />
        <path className="sp-sf-head" d={mine.map((p) => p.tip + p.tail).join("")} />
      </g>
    );
  };
  return (
    <svg className="sp-sf-lines" width={layout.width} height={layout.height} aria-hidden="true">
      {draw(false)}
      {draw(true)}
    </svg>
  );
}

const at = (b: { x: number; y: number; w: number; h: number }): CSSProperties => ({ left: b.x, top: b.y, width: b.w, height: b.h });

/** An element's width, followed; `fallback` where nothing is measured (tests). */
function useWidth(fallback: number) {
  const [el, ref] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => el.clientWidth > 0 && setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, [el]);
  return [width, ref] as const;
}

export function StageFlow({ doc, title, settings, onSettings, replayAt, onReplay, replay, narrow, details, onChoose, notes }: Props) {
  const phone = usePhone();
  const root = useRef<HTMLDivElement>(null);
  const [rootWidth, rootRef] = useWidth(1160);
  const [columnWidth, columnRef] = useWidth(820);
  const mapWidth = Math.max(280, columnWidth - 34); // the card's padding and border
  const word = doc.engine === "snakemake" ? "job" : "task";

  const view = useMemo(() => collapse(doc, "process"), [doc]);
  const byId = useMemo(() => new Map(view.nodes.map((n) => [n.id, n])), [view]);
  const docNodes = useMemo(() => new Map(doc.nodes.map((n) => [n.id, n])), [doc]);
  // the layout follows the graph's shape only, so a live refresh of the states moves nothing
  const shape = JSON.stringify([doc.nodes.map((n) => [n.id, n.stage_id, n.subworkflow]), doc.edges.map((e) => [e.source, e.target]), doc.groups.map((g) => [g.id, g.name])]);
  const { links, groups, split } = useMemo(() => {
    const links = stepLinks(doc);
    let groups = topGroups(doc);
    const split = doc.nodes.length > SMALL && groups.length > 1;
    if (!split) groups = [{ id: "all", name: "Workflow", full: "Workflow", steps: doc.nodes.map((n) => n.id) }];
    if (!links.length) {
      // no link known: the order the steps started, else the pipeline's
      const order = new Map(doc.nodes.map((n) => [n.id, `${n.first_start ?? "~"} ${String(n.pipeline_order ?? 0).padStart(6, "0")}`]));
      groups = groups.map((g) => ({ ...g, steps: [...g.steps].sort((a, b) => order.get(a)!.localeCompare(order.get(b)!)) }));
      groups.sort((a, b) => Number(a.id === OTHER) - Number(b.id === OTHER) || order.get(a.steps[0])!.localeCompare(order.get(b.steps[0])!));
    }
    return { links, groups, split };
  }, [shape]); // eslint-disable-line react-hooks/exhaustive-deps
  const groupOf = useMemo(() => new Map(groups.flatMap((g) => g.steps.map((s) => [s, g.id] as const))), [groups]);
  const groupName = (id: string) => groups.find((g) => g.id === id)!.name;

  const status = (n: ViewNode) => (replayAt !== null ? statusAt(n, replayAt) : n.status);
  const stateOf = (g: Group) => aggregateStatus(g.steps.map((id) => status(byId.get(id)!)));

  // the open stage: the chosen step's, else the one picked, else the failed one, the running one,
  // the first; kept once chosen so a live run does not move the page under the reader
  const node = settings.node && byId.has(settings.node) ? settings.node : null;
  const [picked, setPicked] = useState<string | null>(null);
  const open =
    (node ? groups.find((g) => g.id === groupOf.get(node)) : undefined) ??
    groups.find((g) => g.id === picked) ??
    groups.find((g) => stateOf(g) === "failed") ??
    groups.find((g) => stateOf(g) === "running") ??
    groups[0];
  useEffect(() => {
    if (picked !== open.id) setPicked(open.id);
  }, [open.id, picked]);

  const all = settings.view === "all" && split;
  const near = useMemo(() => new Set(node ? links.flatMap(([a, b]) => (a === node ? [b] : b === node ? [a] : [])) : []), [node, links]);

  const searching = settings.q.trim() !== "";
  const matches = useMemo(() => search(doc, view, settings.q), [doc, view, settings.q]);
  const ordered = useMemo(() => groups.flatMap((g) => g.steps.filter((id) => matches.has(id))), [groups, matches]);
  const [cursor, setCursor] = useState(-1);
  useEffect(() => setCursor(-1), [settings.q]);
  const now = searching && cursor >= 0 ? ordered[cursor % ordered.length] : undefined;
  // subworkflows opened or folded by hand in a large stage without links
  const [folds, setFolds] = useState<Record<string, boolean>>({});

  const goTo = useRef<string | null>(null);
  const move = (by: number) => {
    if (!ordered.length) return;
    const next = cursor < 0 ? (by > 0 ? 0 : ordered.length - 1) : (cursor + by + ordered.length) % ordered.length;
    setCursor(next);
    setPicked(groupOf.get(ordered[next])!);
    if (node) onChoose(null);
    goTo.current = ordered[next];
  };
  useEffect(() => {
    if (!goTo.current) return;
    const box = root.current?.querySelector<HTMLElement>(`[data-gid="${CSS.escape(goTo.current)}"]`);
    if (!box) return;
    goTo.current = null;
    box.focus({ preventScroll: true });
    box.scrollIntoView?.({ block: "nearest" });
  });

  const openStage = (id: string) => {
    setPicked(id);
    if (node) onChoose(null);
    if (all) root.current?.querySelector(`[data-stage="${CSS.escape(id)}"]`)?.scrollIntoView?.({ block: "start" });
  };

  // ---- colour by ---------------------------------------------------------------------------
  const overlay = settings.overlay;
  const crit = useMemo(() => (overlay === "critical" ? criticalPath(view) : null), [view, overlay]);
  const heated = useMemo(() => (overlay === "state" || overlay === "critical" ? null : heat(view, overlay)), [view, overlay]);

  const step = (id: string, style?: CSSProperties, width = 192) => {
    const n = byId.get(id)!;
    const s = status(n);
    const mark = markOf(s);
    const { done, total } = progress(n.counts);
    const failed = n.counts.failed ?? 0;
    const time = durationOf(n);
    const state =
      mark === "run" ? (total ? `${done} of ${total} · running` : "Running")
      : mark === "fail" ? (failed ? `${failed} of ${total} failed` : "Failed")
      : s === "done" ? [total ? many(total, word) : "Done", time ? shortTime(time) : null].filter(Boolean).join(" · ")
      : s === "pending" || s === null ? "Not started"
      : statusWord(s);
    const value = overlayText(n, overlay);
    const v = overlayValue(n, overlay);
    const band = (overlay === "cpu" || overlay === "memory") && v !== null ? bandOf(v) : null;
    const bar = heated ? (band ? v : heated.get(id) ?? null) : mark === "run" && total ? done / total : null;
    const extra = [searching && matches.has(id) ? "matches the search" : null, crit?.nodes.has(id) ? "on the critical path" : null, value].filter((x): x is string => !!x);
    return (
      <button
        key={id}
        type="button"
        className="sp-sf-step"
        data-gid={id}
        data-mark={mark}
        data-ring={node === id ? "selected" : near.has(id) ? "near" : undefined}
        data-dim={(searching ? !matches.has(id) : node !== null && node !== id && !near.has(id)) || undefined}
        data-match={(searching && matches.has(id)) || undefined}
        data-now={now === id || undefined}
        data-crit={crit?.nodes.has(id) || undefined}
        data-band={band ?? undefined}
        aria-pressed={node === id}
        aria-label={ariaOf(n, s, extra)}
        title={n.label}
        style={style}
        onClick={() => onChoose(node === id ? null : id)}
      >
        <span className="sp-sf-name">
          <span>{cutName(n.label, width)}</span>
          <Check mark={mark} />
        </span>
        <span className="sp-sf-meta">{heated ? value ?? "No value" : crit?.nodes.has(id) ? `Critical · ${state}` : state}</span>
        {bar !== null && (
          <span className="sp-sf-bar" aria-hidden="true">
            <span style={{ width: `${Math.round(Math.min(1, bar) * 100)}%` }} />
          </span>
        )}
      </button>
    );
  };

  // ---- the stages --------------------------------------------------------------------------
  const facts = (g: Group) => {
    const nodes = g.steps.map((id) => byId.get(id)!);
    const from = nodes.map((n) => n.first_start).filter((x): x is string => !!x).sort()[0];
    const to = nodes.map((n) => n.last_end).filter((x): x is string => !!x).sort().at(-1);
    return {
      nodes,
      jobs: nodes.reduce((a, n) => a + progress(n.counts).total, 0),
      time: from && to ? Math.max(0, (Date.parse(to) - Date.parse(from)) / 1000) : 0,
    };
  };
  const meta = (g: Group) => {
    if (searching) {
      const found = g.steps.filter((id) => matches.has(id)).length;
      return found ? `${found} found` : "None found";
    }
    const marks = g.steps.map((id) => markOf(status(byId.get(id)!)));
    const state = markOf(stateOf(g));
    if (state === "fail") return `${marks.filter((m) => m === "fail").length} of ${g.steps.length} failed`;
    if (state === "run") return `${marks.filter((m) => m === "ok").length} of ${many(g.steps.length, "step")}`;
    const { time } = facts(g);
    return [many(g.steps.length, "step"), state === "ok" && time ? shortTime(time) : null].filter(Boolean).join(" · ");
  };
  const stage = (g: Group, i: number, numbered: boolean, style?: CSSProperties) => {
    const state = stateOf(g);
    const mark = markOf(state);
    const done = g.steps.filter((id) => markOf(status(byId.get(id)!)) === "ok").length;
    const lit = node !== null && g.steps.some((id) => id === node || near.has(id));
    return (
      <button
        key={g.id}
        type="button"
        className="sp-sf-stage"
        data-mark={mark}
        data-open={(!all && open.id === g.id) || undefined}
        data-dim={(searching ? !g.steps.some((id) => matches.has(id)) : node !== null && !lit) || undefined}
        aria-pressed={!all && open.id === g.id}
        aria-label={`${g.full}, ${statusWord(state)}, ${many(g.steps.length, "step")}`}
        title={g.full}
        style={style}
        onClick={() => openStage(g.id)}
      >
        <span className="sp-sf-name">
          <span>
            {numbered && <span className="sp-sf-number">{i + 1}</span>}
            {g.name}
          </span>
          <Check mark={mark} />
        </span>
        <span className="sp-sf-meta">{meta(g)}</span>
        {mark === "run" && (
          <span className="sp-sf-bar" aria-hidden="true">
            <span style={{ width: `${Math.round((done / g.steps.length) * 100)}%` }} />
          </span>
        )}
      </button>
    );
  };
  const top = useMemo(() => (split && !phone ? overview(groups, links, rootWidth) : null), [split, phone, groups, links, rootWidth]);

  // ---- one stage's steps -------------------------------------------------------------------
  const maps = useMemo(() => new Map((all ? groups : [open]).map((g) => [g.id, stageMap(g.steps, groupOf, links, mapWidth)])), [all, groups, open.id, groupOf, links, mapWidth]); // eslint-disable-line react-hooks/exhaustive-deps
  const cell = columns(mapWidth);
  const grid = (ids: string[], numbered: boolean) => (
    <div className="sp-sf-grid" style={{ gridTemplateColumns: `repeat(auto-fill, ${cell.cell}px)`, columnGap: cell.gap, marginInline: GUTTER }}>
      {ids.map((id, i) =>
        numbered ? (
          <div key={id} className="sp-sf-cell">
            <span className="sp-sf-number" aria-hidden="true">
              {i + 1}
            </span>
            {step(id, undefined, cell.cell - 24)}
          </div>
        ) : (
          step(id, undefined, cell.cell)
        ),
      )}
    </div>
  );
  /** A large stage without links: its subworkflows, folded but the first two. */
  const folded = (g: Group, render: (ids: string[]) => ReactNode) => {
    if (links.length || g.steps.length <= FOLD_OVER) return null;
    const subs = new Map<string, string[]>();
    for (const id of g.steps) {
      const sub = docNodes.get(id)!.subworkflow ?? "";
      subs.set(sub, [...(subs.get(sub) ?? []), id]);
    }
    if (subs.size < 2) return null;
    return [...subs].map(([sub, ids], i) => {
      const k = `${g.id} ${sub}`;
      const isOpen = folds[k] ?? (i < 2 || ids.some((id) => id === node || id === now));
      const name = sub ? doc.groups.find((x) => x.id === sub)?.name ?? sub.split(":").at(-1)! : "Other steps";
      return (
        <div key={k}>
          <button type="button" className="sp-sf-fold" aria-expanded={isOpen} onClick={() => setFolds((f) => ({ ...f, [k]: !isOpen }))}>
            <Icon name={isOpen ? "chevronDown" : "chevronRight"} size="mark" />
            <span>{name}</span>
            <span className="sp-muted">{many(ids.length, "step")}</span>
          </button>
          {isOpen && render(ids)}
        </div>
      );
    });
  };
  const section = (g: Group) => {
    const map = maps.get(g.id)!;
    const { jobs, time } = facts(g);
    const drawn = map.boxes.length + map.pills.length > 0;
    return (
      <section key={g.id} className="sp-sf-card" data-stage={g.id} aria-label={g.full}>
        <header className="sp-sf-head-row">
          <span className="sp-sf-tile" aria-hidden="true">
            <Icon name={GICONS.stage} />
          </span>
          <span>
            <h3 title={g.full}>{g.name}</h3>
            <span className="sp-muted">{[many(g.steps.length, "step"), jobs ? many(jobs, word) : null, markOf(stateOf(g)) === "ok" && time ? shortTime(time) : null].filter(Boolean).join(" · ")}</span>
          </span>
        </header>
        {folded(g, (ids) => grid(ids, false)) ?? (
          <>
            {drawn && (
              <div className="sp-sf-map" style={{ width: map.width, height: map.height, marginInline: GUTTER }}>
                <Lines layout={map} lit={node} />
                {[...map.boxes.map((b) => ({ ...b, pill: null })), ...map.pills.map((p) => ({ ...p, pill: p }))]
                  .sort((a, b) => a.y - b.y || a.x - b.x)
                  .map((b) => {
                    if (!b.pill) return step(b.id, at(b), b.w);
                    const other = groups.find((x) => x.id === b.pill!.group)!;
                    const lit = node !== null && map.paths.some((p) => (p.a === node && p.b === b.id) || (p.b === node && p.a === b.id));
                    return (
                      <button key={b.id} type="button" className="sp-sf-pill" data-dim={searching || (node !== null && !lit) || undefined} style={at(b)} title={other.full} onClick={() => openStage(other.id)}>
                        <span>{b.pill.dir}</span> <strong>{other.name}</strong>
                      </button>
                    );
                  })}
              </div>
            )}
            {map.lone.length > 0 && (
              <>
                {drawn && <p className="sp-sf-subhead">{many(map.lone.length, "step")} with no known link</p>}
                {grid(map.lone, !links.length)}
              </>
            )}
          </>
        )}
      </section>
    );
  };

  const stageCard = () => {
    const { nodes, jobs, time } = facts(open);
    const state = stateOf(open);
    const slow = [...nodes].sort((a, b) => durationOf(b) - durationOf(a)).slice(0, 3).filter((n) => durationOf(n) > 0);
    const others = (dir: "from" | "to") => [
      ...new Set(
        links.flatMap(([a, b]) => {
          const [here, there] = dir === "from" ? [b, a] : [a, b];
          return groupOf.get(here) === open.id && groupOf.get(there) !== open.id ? [groupOf.get(there)!] : [];
        }),
      ),
    ];
    return (
      <aside className="sp-sf-card sp-sf-about" aria-label={`About ${open.full}`}>
        <div>
          <h3>{open.name}</h3>
          <span className="sp-muted">{split ? `${open.id.startsWith("sub:") ? "Subworkflow" : "Stage"} · ${groups.indexOf(open) + 1} of ${groups.length}` : many(open.steps.length, "step")}</span>
        </div>
        <span className="sp-state" data-tone={statusTone(state)}>
          {statusWord(state)}
        </span>
        <dl className="sp-sf-facts">
          <div>
            <dt>Steps</dt>
            <dd>{open.steps.length}</dd>
          </div>
          <div>
            <dt>{word === "job" ? "Jobs" : "Tasks"}</dt>
            <dd>{jobs}</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{time ? shortTime(time) : "—"}</dd>
          </div>
        </dl>
        {slow.length > 0 && (
          <>
            <p className="sp-sf-subhead">Longest steps</p>
            <ul className="sp-sf-slow">
              {slow.map((n) => (
                <li key={n.id}>
                  <button type="button" onClick={() => onChoose(n.id)} title={n.label}>
                    <span>{cutName(n.label, 260)}</span>
                    <span className="sp-muted">{shortTime(durationOf(n))}</span>
                  </button>
                  <span className="sp-sf-gauge" aria-hidden="true">
                    <span style={{ width: `${Math.round((durationOf(n) / durationOf(slow[0])) * 100)}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
        {(["from", "to"] as const).map((dir) => {
          const ids = others(dir);
          return (
            ids.length > 0 && (
              <div key={dir} className="sp-sf-links">
                <span className="sp-muted">{dir === "from" ? "From" : "To"}</span>
                <span>
                  {ids.map((id) => (
                    <button key={id} type="button" className="sp-sf-chip" onClick={() => openStage(id)}>
                      {groupName(id)}
                    </button>
                  ))}
                </span>
              </div>
            )
          );
        })}
      </aside>
    );
  };

  // ---- the phone: the stages as a list, the open one unfolded -------------------------------
  const rows = (ids: string[]) => <div className="sp-sf-rows">{ids.map((id) => step(id, undefined, 300))}</div>;
  const phoneList = () =>
    !split ? (
      <>{folded(open, rows) ?? rows(open.steps)}</>
    ) : (
      <ol className="sp-sf-stages">
        {groups.map((g, i) => {
          const after = [...new Set(links.flatMap(([a, b]) => (groupOf.get(b) === g.id && groupOf.get(a) !== g.id ? [groupOf.get(a)!] : [])))];
          return (
            <li key={g.id} data-stage={g.id}>
              {stage(g, i, !links.length)}
              {after.length > 0 && <p className="sp-muted">after {after.map(groupName).join(", ")}</p>}
              {(all || open.id === g.id) && (folded(g, rows) ?? rows(g.steps))}
            </li>
          );
        })}
      </ol>
    );

  // ---- toolbar -----------------------------------------------------------------------------
  const [legend, setLegend] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const save = (kind: ExportKind) => {
    setSaid(null);
    setFailure(null);
    exportGraph(kind, view, "layered-tb", title, doc.engine, setSaid, setFailure);
  };
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else root.current?.requestFullscreen?.().catch(() => setFailure("Full screen was refused by the browser."));
  };
  const freeMap = (patch: Partial<GraphSettings>) => onSettings({ view: "map", show: "map", ...patch });

  const toolbar = (
    <Toolbar
      label="Graph view"
      search={
        <TextInput
          size="sm"
          aria-label="Search"
          placeholder="Search steps"
          value={settings.q}
          leftSection={<Icon name="search" />}
          onChange={(e) => onSettings({ q: e.currentTarget.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              move(e.shiftKey ? -1 : 1);
            } else if (e.key === "Escape" && settings.q) {
              e.preventDefault();
              onSettings({ q: "" });
            }
          }}
        />
      }
      filters={
        <>
          {searching && (
            <span className="sp-sf-found">
              <span aria-live="polite">{now ? `${(cursor % ordered.length) + 1} of ${ordered.length}` : `${ordered.length} ${ordered.length === 1 ? "match" : "matches"}`}</span>
              <button type="button" className="sp-gicon" aria-label="Previous match" disabled={!ordered.length} onClick={() => move(-1)}>
                <Icon name="arrowUp" />
              </button>
              <button type="button" className="sp-gicon" aria-label="Next match" disabled={!ordered.length} onClick={() => move(1)}>
                <Icon name="arrowDown" />
              </button>
            </span>
          )}
          {split && (
            <div className="sp-gview" role="group" aria-label="Steps shown">
              <button type="button" className="sp-gbtn" aria-pressed={!all} onClick={() => onSettings({ view: "stages" })}>
                By stage
              </button>
              <button type="button" className="sp-gbtn" aria-pressed={all} onClick={() => onSettings({ view: "all" })}>
                All steps
              </button>
            </div>
          )}
        </>
      }
      actions={
        <span className="sp-actions">
          <NativeSelect size="sm" aria-label="Colour by" value={overlay} onChange={(e) => onSettings({ overlay: e.currentTarget.value as GraphSettings["overlay"] })} data={OVERLAYS.map((o) => ({ value: o.value, label: phone ? o.label : `Colour by: ${o.label}` }))} />
          <Menu position="bottom-end" withinPortal={false} shadow="md">
            <Menu.Target>
              <ActionIcon variant="default" size="lg" aria-label="More" className="sp-sf-more">
                <span aria-hidden="true">…</span>
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown onKeyDown={(e) => e.key === "Escape" && e.nativeEvent.preventDefault()}>
              <Menu.Label>View</Menu.Label>
              <Menu.Item leftSection={<Icon name="list" />} onClick={() => freeMap({ show: "list" })}>
                List
              </Menu.Item>
              <Menu.Item leftSection={<Icon name={GICONS.jobs} />} onClick={() => freeMap({ level: "jobs" })}>
                Jobs level
              </Menu.Item>
              <Menu.Item leftSection={<Icon name="route" />} onClick={() => freeMap({})}>
                Free map
              </Menu.Item>
              <Menu.Item leftSection={<Icon name={GICONS.fullscreen} />} onClick={fullscreen}>
                Full screen
              </Menu.Item>
              <Menu.Item leftSection={<Icon name={GICONS.legend} />} onClick={() => setLegend(!legend)}>
                Legend
              </Menu.Item>
              {onReplay && (
                <Menu.Item leftSection={<Icon name="history" />} onClick={onReplay}>
                  Replay
                </Menu.Item>
              )}
              <Menu.Label>Export</Menu.Label>
              {(["svg", "png", "html", "copy"] as const).map((k) => (
                <Menu.Item key={k} leftSection={<Icon name={k === "copy" ? GICONS.copy : "download"} />} onClick={() => save(k)}>
                  {k === "copy" ? "Copy PNG" : k.toUpperCase()}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        </span>
      }
    />
  );

  return (
    <div className="sp-graph sp-sf" ref={root}>
      <div ref={rootRef} className="sp-sf-body">
        {toolbar}
        {failure && <p role="alert">{failure}</p>}
        <p role="status" className="sp-gnote">
          {said}
        </p>
        {replay}
        {legend && (
          <section className="sp-sf-card" aria-label="Legend">
            <ul className="sp-sf-key">
              {(
                [
                  ["ok", "Done"],
                  ["run", "Running"],
                  ["fail", "Failed"],
                  ["wait", "Not started"],
                ] as const
              ).map(([mark, label]) => (
                <li key={mark}>
                  <Check mark={mark} /> {label}
                </li>
              ))}
              <li>A line goes from a step to the one that reads what it writes.</li>
            </ul>
            <p className="sp-muted">{OVERLAY_HELP[overlay]}</p>
            <button type="button" className="sp-link-button" onClick={() => setLegend(false)}>
              Close the legend
            </button>
          </section>
        )}
        {notes}
        {!links.length && <p className="sp-sf-notice">This run does not say how its steps are linked. They are shown in the order they started.</p>}
        {phone
          ? phoneList()
          : split &&
            (top ? (
              <div className="sp-sf-overview" role="group" aria-label="Stages">
                <div className="sp-sf-map" style={{ width: top.width, height: top.height, marginInline: GUTTER }}>
                  <Lines layout={top} lit={node ? groupOf.get(node)! : null} />
                  {groups.map((g, i) => stage(g, i, false, at(top.boxes.find((b) => b.id === g.id)!)))}
                </div>
              </div>
            ) : (
              <div className="sp-sf-numbered" role="group" aria-label="Stages">
                {groups.map((g, i) => stage(g, i, true))}
              </div>
            ))}
        <div className="sp-sf-cols" data-narrow={narrow || undefined}>
          {!phone && (
            <div ref={columnRef} className="sp-sf-maps">
              {(all ? groups : [open]).map(section)}
            </div>
          )}
          {details ?? (!narrow && !phone && stageCard())}
        </div>
      </div>
    </div>
  );
}
