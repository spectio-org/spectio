import { ActionIcon, Drawer } from "@mantine/core";
import { type ReactNode, useEffect, useId, useState } from "react";
import type { Counts, Process, RunDetail, Stage } from "../api";
import { Icon, type IconName } from "../icons";
import { EngineMark } from "../shell/EngineMark";
import { usePhone } from "../shell/layout";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { CheckpointMark, ProcessName, Progress } from "./RunState";
import { SegBar } from "./RunVisuals";
import { noneText } from "./ProcessMaster";
import { type Axis, type Span, coverSpan, place, runAxis, stepSpan } from "./timeAxis";
import {
  engineName,
  formatDuration,
  isTerminal,
  lastSegment,
  neededFirst,
  processState,
  processWord,
  stageName,
  stageWord,
  sum,
  tone,
  total,
  words,
} from "./stateWord";
import "./stage-table.css";

// The Summary's one table (board Proposal-Summary-A, option A): a row per stage in pipeline order,
// its bar on the run's time axis, opening in place on its steps. With one stage or none, the steps
// alone. A chosen step's details stand at the right, in a sheet on the phone.

type Words = ReturnType<typeof words>;

const STAGE_BASIS: Record<string, string> = {
  subworkflows: "subworkflows",
  files: "rule files",
  module: "module names",
  prefix: "shared name prefixes",
  headers: "the Snakefile's section comments",
  folders: "output folders",
};

/** What the detected stages were grouped by (ui-spec §5.1.1); nothing to say for declared ones. */
function stagesBasis(basis: string[] | undefined, groups: string): string | null {
  if (basis?.includes("all")) return `Nothing here groups the ${groups}, so they are all in one stage. `;
  const by = (basis ?? []).flatMap((b) => STAGE_BASIS[b] ?? []);
  return by.length ? `Detected from ${by.join(", ")}. ` : null;
}

const MANY_STAGES = 30; // beyond it, only a failed stage opens by itself

interface Step {
  p: Process;
  state: string;
  /** The whole word, as the row's description reads it. */
  word: string;
  /** The word the state filter counts. */
  group: string;
  span: Span | null;
  started: boolean;
}

interface Group {
  id: string;
  /** Null for the steps of no stage, and for the flat list. */
  position: number | null;
  name: { short: string; full: string };
  word: string;
  counts: Counts;
  span: Span | null;
  steps: Step[];
}

const SHORT: Record<string, string> = { awaiting_checkpoint: "Waiting", not_needed: "Not needed", up_to_date: "Up to date", no_tasks: "No task" };

function stepOf(p: Process, run: RunDetail, open: string[], now: number): Step {
  const { state, word } = processState(p, isTerminal(run.state), open);
  const started = sum(p.counts, "running", "succeeded", "failed", "cached", "stored", "aborted") > 0;
  return { p, state, word, group: SHORT[state] ?? word, span: stepSpan(p, run, now), started };
}

const addCounts = (all: Counts[]): Counts =>
  all.reduce<Counts>((sumOf, counts) => {
    for (const [state, n] of Object.entries(counts)) sumOf[state] = (sumOf[state] ?? 0) + n;
    return sumOf;
  }, {});

function groupsOf(run: RunDetail, stages: Stage[], steps: Step[]): Group[] {
  const ended = isTerminal(run.state);
  const inStage = stages.map((s): Group => {
    const mine = steps.filter((x) => x.p.stage_id === s.id);
    return { id: s.id, position: s.position, name: stageName(s), word: stageWord(s, ended), counts: s.task_counts, span: coverSpan(mine.map((x) => x.span)), steps: mine };
  });
  const loose = steps.filter((x) => !stages.some((s) => s.id === x.p.stage_id));
  if (!loose.length) return inStage;
  const counts = addCounts(loose.map((x) => x.p.counts));
  const name = { short: "Not in a stage", full: "Not in a stage" };
  return [...inStage, { id: "", position: null, name, word: processWord(counts, ended), counts, span: coverSpan(loose.map((x) => x.span)), steps: loose }];
}

/** The stages open before a press: the failed ones, else the running ones, else the longest; past
 * thirty stages only the failed ones. */
export function openByDefault(groups: { id: string; word: string; span: Span | null }[]): string[] {
  const of = (word: string) => groups.filter((g) => g.word === word).map((g) => g.id);
  const failed = of("Failed");
  if (failed.length || groups.length > MANY_STAGES) return failed;
  const running = of("Running");
  if (running.length) return running;
  const longest = [...groups].sort((a, b) => took(b.span) - took(a.span))[0];
  return longest?.span ? [longest.id] : [];
}

const took = (s: Span | null) => (s ? s.to - s.from : -1);

const ICONS: Record<string, IconName> = { succeeded: "check", cached: "cached", failed: "cross", running: "play", cancelled: "slash", paused: "pause", review: "flag" };

/** The state's mark: a shape and a colour; the word is the row's, and the mark's title. */
function Mark({ word, state }: { word: string; state: string }) {
  const waiting = word === "Not run" || word === "Pending" || word.startsWith("No");
  const icon = waiting ? undefined : word === "Queued" ? "clock" : ICONS[tone(state)];
  return (
    <span className="sp-sg-mark" data-tone={tone(state)} data-empty={!icon || undefined} title={word} aria-hidden="true">
      {icon && <Icon name={icon} size="mark" />}
    </span>
  );
}

function Bar({ span, axis, state }: { span: Span | null; axis: Axis | null; state: string }) {
  if (!span || !axis) return null;
  const { left, width } = place(span, axis);
  return (
    <span className="sp-sg-track">
      <i data-tone={tone(state)} style={{ left: `${left}%`, width: `${width}%` }} aria-hidden="true" />
      <span className="sp-sr">Starts {formatDuration(span.from - axis.from)} into the run</span>
    </span>
  );
}

/** The total when all are done; else "done / total", what is wrong or moving, and a bar. */
function Jobs({ counts, word, retries, lower, planned, none }: { counts: Counts; word: string; retries: number; lower: boolean; planned: number; none?: string }) {
  const all = total(counts);
  const done = sum(counts, "succeeded", "cached", "stored");
  const failed = sum(counts, "failed");
  const running = sum(counts, "running");
  const queued = sum(counts, "submitted");
  const idle = word === "Not run" && done + failed + running === 0;
  const note = failed ? `${failed} failed` : running ? `${running} running` : queued ? `${queued} queued` : word === "Stopped" ? "stopped" : "";
  const retried = retries > 0 && <small data-tone="review">{retries} retried</small>;
  if (!all || idle || (done === all && !lower)) {
    return (
      <span className="sp-sg-jobs" data-whole="">
        <span>{all || planned || none || "—"}</span>
        {retried}
      </span>
    );
  }
  return (
    <span className="sp-sg-jobs">
      <span>
        <Progress done={done} total={all} lower={lower} />
        {note && <small data-tone={failed ? "failed" : running ? "running" : undefined}>{note}</small>}
        {retried}
      </span>
      <SegBar counts={counts} lower={lower} size="sm" />
    </span>
  );
}

/** What stands where a bar would, for a step that has not run. */
function idleWord(step: Step, ended: boolean): string {
  if (step.p.status && SHORT[step.p.status]) return step.word;
  const reused = sum(step.p.counts, "cached", "stored");
  if (reused > 0 && reused === total(step.p.counts)) return "Cached";
  return step.started ? "" : ended ? "Not run" : "Not started";
}

function Help({ run, w, staged }: { run: RunDetail; w: Words; staged: boolean }) {
  const engine = engineName(run.workflow.engine);
  return (
    <div className="sp-sg-help">
      {staged && (
        <p>
          Stages are in order, each with its {w.groups} in the order {engine} first reported them. A stage is declared in{" "}
          <span className="sp-mono">spectio.yml</span>, else detected and for display only. {stagesBasis(run.stages_basis, w.groups)}
        </p>
      )}
      <p>
        Failed: a {w.unit} failed on its last attempt. Running: at least one {w.unit} is running. Queued: none is running and some wait in
        the scheduler. Pending: more {w.units} are to come, even when some are done. Succeeded: every {w.unit} succeeded or was reused.
        Stopped: the run ended before it finished.{" "}
        {run.workflow.engine === "snakemake"
          ? `Waiting for checkpoint: its jobs may appear once the checkpoint ends. Up to date: its outputs already exist. ${
              run.target ? "Outside the target: the rule is not needed to make the target." : "Not needed in this run: the targets or an input function left it out."
            } "at least": a checkpoint is open and more jobs may come.`
          : "No task (condition or empty input): a when: condition was false, or its input was empty. Processes the script does not call in this run are not listed."}
      </p>
    </div>
  );
}

interface Props {
  run: RunDetail;
  stages: Stage[];
  processes: Process[];
  /** The process shown at the right (`?p=`), and the choice of another. */
  selected: string | undefined;
  onSelect: (process: string) => void;
  /** The chosen process's or job's panel, and its name for the sheet. */
  detail: { name: string; panel: ReactNode } | null;
  onClose: () => void;
  /** Stall, checkpoint and launch notes. */
  notes: ReactNode;
  /** A rule target run's steps to its target (ui-spec §4.15). */
  chain?: ReactNode;
  /** On the phone with no stage, that chain says it all. */
  chainOnly?: boolean;
  /** A target run whose processes are not read yet: loading, or why the read failed. */
  unread: { error: string | null } | null;
  onRetry: () => void;
}

export function StageTable({ run, stages, processes, selected, onSelect, detail, onClose, notes, chain, chainOnly, unread, onRetry }: Props) {
  const phone = usePhone();
  const w = words(run.workflow.engine);
  const ended = isTerminal(run.state);
  const titleId = useId();
  const helpId = useId();
  const [query, setQuery] = useState("");
  const [only, setOnly] = useState<string | null>(null);
  const [byStage, setByStage] = useState(true);
  const [byTime, setByTime] = useState(false);
  const [help, setHelp] = useState(false);
  const [pressed, setPressed] = useState<Record<string, boolean>>({});

  // the bars of a live run grow to the right edge, which is now
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    setNow(Date.now() / 1000);
    if (ended) return;
    const timer = setInterval(() => setNow(Date.now() / 1000), 5000);
    return () => clearInterval(timer);
  }, [ended, processes]);

  const steps = neededFirst([...processes].sort((a, b) => (a.pipeline_order ?? 0) - (b.pipeline_order ?? 0))).map((p) =>
    stepOf(p, run, run.summary.open_checkpoints ?? [], now),
  );
  const axis = runAxis(run, steps.map((s) => s.span), now);
  const staged = stages.length > 1;
  const grouped = staged && byStage;
  const groups = staged ? groupsOf(run, stages, steps) : [];
  const states = [...new Set(steps.map((s) => s.group))];
  const filtering = !!query || only !== null;
  const keep = (s: Step) => (only === null || s.group === only) && s.p.process.toLowerCase().includes(query.trim().toLowerCase());
  const longest = <T extends { span: Span | null }>(all: T[]) => (byTime ? [...all].sort((a, b) => took(b.span) - took(a.span)) : all);
  const shown = longest(steps.filter(keep));
  const autoOpen = openByDefault(groups);
  const isOpen = (g: Group) => pressed[g.id] ?? (filtering || autoOpen.includes(g.id) || g.steps.some((s) => s.p.process === selected));

  const stepRow = (s: Step, last: boolean, flat: boolean) => {
    const described = `${titleId}-${s.p.process}`;
    const current = s.p.process === selected;
    return (
      <tr key={s.p.process} className="sp-sg-step" data-tone={tone(s.state)} data-flat={flat || undefined} data-last={last || undefined} data-sel={current || undefined} data-quiet={s.p.status === "not_needed" || undefined}>
        <th scope="row">
          <button type="button" className="sp-sg-name" aria-current={current || undefined} aria-label={`Show ${w.group} ${s.p.process}`} aria-describedby={described} onClick={() => onSelect(s.p.process)}>
            <Mark word={s.group} state={s.state} />
            <ProcessName name={s.p.process} />
            {s.p.is_checkpoint && <CheckpointMark />}
          </button>
          <span id={described} className="sp-sr">
            {s.word}
          </span>
        </th>
        {grouped && <td className="sp-sg-count" />}
        <td className="sp-sg-time">
          <Bar span={s.span} axis={axis} state={s.state} />
          {!s.span && <span className="sp-sg-idle">{idleWord(s, ended)}</span>}
        </td>
        <td className="sp-sg-took">{s.span ? formatDuration(s.span.to - s.span.from) : s.started && idleWord(s, ended) === "" ? "—" : ""}</td>
        <td>
          <Jobs
            counts={s.p.counts}
            word={s.group}
            retries={s.p.retries}
            lower={!!s.p.lower_bound}
            planned={s.p.efficiency?.jobs.total ?? 0}
            none={ended || s.p.status === "no_tasks" ? undefined : noneText(s.p, w, ended)}
          />
        </td>
      </tr>
    );
  };

  const head = (
    <thead>
      <tr>
        <th scope="col" aria-sort={byTime ? undefined : "other"}>
          <button type="button" aria-label={`${grouped ? "Stage" : w.Group}, in pipeline order`} onClick={() => setByTime(false)}>
            {grouped ? "Stage" : w.Group}
          </button>
        </th>
        {grouped && (
          <th scope="col" className="sp-sg-count">
            {w.Groups}
          </th>
        )}
        <th scope="col" className="sp-sg-time">
          <span className="sp-sr">{axis ? "When, from the run's start" : "Progress"}</span>
          <span className="sp-sg-axis" aria-hidden="true">
            {axis?.ticks.map((t) => (
              <b key={t.at} style={{ left: `${t.at}%` }}>
                {t.label}
              </b>
            ))}
          </span>
        </th>
        <th scope="col" className="sp-sg-took" aria-sort={byTime ? "descending" : undefined}>
          <button type="button" aria-label="Took, longest first" aria-pressed={byTime} onClick={() => setByTime(!byTime)}>
            Took <Icon name={byTime ? "sortDown" : "sortBoth"} />
          </button>
        </th>
        <th scope="col">{w.Units}</th>
      </tr>
    </thead>
  );

  const rows = !grouped
    ? shown.map((s) => stepRow(s, false, true))
    : longest(groups)
        .filter((g) => !filtering || g.steps.some(keep))
        .flatMap((g) => {
          const open = isOpen(g);
          const mine = longest(g.steps.filter(keep));
          const row = (
            <tr key={`stage:${g.id}`} className="sp-sg-stage" data-tone={tone(g.word)} data-open={open || undefined}>
              <th scope="row">
                <button type="button" className="sp-sg-name" aria-expanded={open} onClick={() => setPressed({ ...pressed, [g.id]: !open })}>
                  <span className="sp-sg-chev">
                    <Icon name={open ? "chevronDown" : "chevronRight"} />
                  </span>
                  <span className="sp-sg-n">{g.position}</span>
                  <Mark word={g.word} state={g.word} />
                  <span className="sp-sg-title" title={g.name.full}>
                    {g.name.short}
                  </span>
                  <span className="sp-sr">, {g.word}</span>
                </button>
              </th>
              <td className="sp-sg-count">{g.steps.length}</td>
              <td className="sp-sg-time">
                <Bar span={g.span} axis={axis} state={g.word} />
                {!g.span && (g.word === "Not run" || g.word === "Pending") && <span className="sp-sg-idle">{ended ? "Not run" : "Not started"}</span>}
              </td>
              <td className="sp-sg-took">{g.span ? formatDuration(g.span.to - g.span.from) : g.word === "Not run" || g.word === "Pending" ? "" : "—"}</td>
              <td>
                <Jobs
                  counts={g.counts}
                  word={g.word}
                  retries={g.steps.reduce((n, s) => n + s.p.retries, 0)}
                  lower={g.steps.some((s) => s.p.lower_bound)}
                  planned={g.steps.reduce((n, s) => n + (s.p.efficiency?.jobs.total ?? 0), 0)}
                />
              </td>
            </tr>
          );
          return open ? [row, ...mine.map((s, i) => stepRow(s, i === mine.length - 1, false))] : [row];
        });

  const title = staged ? "Stages" : w.Groups;
  const body = unread ? (
    unread.error ? (
      <ErrorPanel onRetry={onRetry}>
        The {w.groups} could not be loaded: {unread.error}
      </ErrorPanel>
    ) : (
      <SkeletonRows label={`Loading the ${w.groups}…`} />
    )
  ) : !processes.length && !stages.length ? (
    <EmptyState icon={<EngineMark engine={run.workflow.engine} size={28} />}>
      No {w.unit} started.{!ended && ` The steps appear once ${engineName(run.workflow.engine)} plans the ${w.units}.`}
    </EmptyState>
  ) : chainOnly ? null : !rows.length ? (
    <p className="sp-muted">
      No {w.group} matches.{" "}
      <button type="button" className="sp-link-button" onClick={() => (setQuery(""), setOnly(null))}>
        Clear the search and filter
      </button>
    </p>
  ) : (
    <table className="sp-sg" aria-label={title} style={{ "--sp-tick": `${axis?.step ?? 100}%` } as React.CSSProperties} data-grouped={grouped || undefined} data-untimed={!axis || undefined}>
      {head}
      <tbody>{rows}</tbody>
    </table>
  );

  const close = (
    <ActionIcon variant="subtle" aria-label="Close the details" onClick={onClose} className="sp-sg-close">
      <Icon name="cross" />
    </ActionIcon>
  );

  return (
    <section className="sp-card sp-stagecard" aria-labelledby={titleId}>
      <header className="sp-sg-head">
        <h2 id={titleId}>{title}</h2>
        {!unread && <span className="sp-muted">{staged ? stages.length : processes.length}</span>}
        <ActionIcon variant="subtle" aria-label="What the states mean" aria-expanded={help} aria-controls={help ? helpId : undefined} onClick={() => setHelp(!help)}>
          <Icon name="info" />
        </ActionIcon>
        <span className="sp-grow" />
        {!unread && processes.length > 0 && !chainOnly && (
          <>
            <input type="search" className="sp-sg-search" aria-label={`Find a ${w.group}`} placeholder={`Find a ${w.group}`} value={query} onChange={(e) => setQuery(e.target.value)} />
            {states.length > 1 && (
              <div className="sp-segments sp-pilltabs" role="group" aria-label={`${w.Groups} by state`}>
                {[null, ...states].map((s) => (
                  <button key={s ?? ""} type="button" aria-pressed={only === s} onClick={() => setOnly(s)}>
                    {s ?? "All"}
                    <span className="sp-count">{s === null ? steps.length : steps.filter((x) => x.group === s).length}</span>
                  </button>
                ))}
              </div>
            )}
            {staged && (
              <div className="sp-segments sp-pilltabs" role="group" aria-label="Rows">
                {[true, false].map((v) => (
                  <button key={String(v)} type="button" aria-pressed={byStage === v} onClick={() => setByStage(v)}>
                    {v ? "By stage" : `All ${w.groups}`}
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </header>
      {help && (
        <div id={helpId}>
          <Help run={run} w={w} staged={stages.length > 0} />
        </div>
      )}
      {notes}
      {chain}
      <div className="sp-sg-split" data-detail={(!phone && !!detail) || undefined}>
        <div className="sp-sg-list">
          {body}
          {!unread && !axis && steps.some((s) => s.started) && <p className="sp-muted">Times not recorded for this run.</p>}
        </div>
        {!phone && detail && (
          <div className="sp-sg-detail">
            {close}
            {detail.panel}
          </div>
        )}
      </div>
      {phone && (
        <Drawer opened={!!detail} onClose={onClose} position="bottom" size="85%" title={detail ? lastSegment(detail.name) : ""} closeButtonProps={{ "aria-label": "Close the details" }}>
          {detail?.panel}
        </Drawer>
      )}
    </section>
  );
}
