import { ActionIcon, Button, Menu } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { readRunsPlace } from "./runsPlace";
import { type ReactNode, type Ref, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Process, type RunDetail, type ServerVersion, setPinned } from "../api";
import { runEnvName, summary as envSummary } from "../environments/fields";
import { Icon } from "../icons";
import { LiveStatus } from "../live";
import { toYaml } from "../launch/schemaFields";
import { EngineMark, PipelineMark, markFor } from "../shell/EngineMark";
import { FoldSection } from "../shell/FoldSection";
import { LayoutContext, PhoneTitle, usePhone } from "../shell/layout";
import { type CopyItem, CopyButton, useCopyStatus } from "./CopyMenu";
import { DeleteRuns } from "./DeleteRuns";
import { extrasFacts } from "./RunDetailExtras";
import { ResumeAction, canResume } from "./ResumeDialog";
import { Ago } from "../shell/Ago";
import { ShareButton, SharedWith, useOwns, useShares } from "./RunSharing";
import { Progress, StateWord, runName } from "./RunState";
import { SegBar } from "./RunVisuals";
import { TargetLine } from "./target";
import { usedValues } from "./usedParams";
import { duration, engineName, executorLabel, isTerminal, plural, runWord, shortId, sum, tone, words } from "./stateWord";

// The run header that every tab of the run shares (ui-spec §4.4 run tools note; LiteRunDetail;
// UX-PAR-19, 21 and 22): the engine's mark tile, the name and state, one line of counts and times,
// the pipeline and engine, the actions, and for a run that is live or not complete its progress bar.
// The facts sit under the Summary (RunFacts). The actions (UI-09; ui-spec §12.4, §12.5): one primary
// chosen by the state (Cancel run, Resume, or Copy to a new launch), then a "More actions" menu with
// the rest: Copy to a new launch, Pin or Unpin, the Copy items and, once ended, Delete… last
// (FU-P3-115b). On the phone the primary sits in the bar pinned above the tab bar.

/** The counts under the bar: the states with tasks beside the done ones, retried when above zero. A
 * chip with a `filter` (a Tasks tab filter's label) opens the Tasks tab on it (P3-parD). */
export function taskChips(run: RunDetail, processes: Process[]): { label: string; n: number; tone: string; filter?: string }[] {
  const c = run.task_counts;
  const chips = [
    { label: "failed", n: run.summary.tasks.failed, tone: "failed", filter: "Failed" },
    { label: "running", n: sum(c, "running"), tone: "running", filter: "Running" },
    { label: "queued", n: sum(c, "submitted"), tone: "queued", filter: "Queued" },
    { label: isTerminal(run.state) ? "not run" : "pending", n: sum(c, "pending"), tone: "queued", filter: "Pending" },
    { label: "retried", n: processes.reduce((n, p) => n + p.retries, 0), tone: "review" },
    { label: "cached", n: sum(c, "cached", "stored"), tone: "cached" },
    { label: "aborted", n: sum(c, "aborted"), tone: "cancelled" },
    { label: "not scheduled", n: sum(c, "not_scheduled"), tone: "cancelled" },
  ];
  return chips.filter((chip) => chip.n > 0);
}

/** A driven run's directory, runs_root/<run id> (runner/rundir.py); a run from a terminal has its
 * own, which the API does not serve. */
export function runDirectory(run: RunDetail, server: ServerVersion | null): string | null {
  return run.origin !== "cli-observed" && server ? `${server.runs_root}/${run.id}` : null;
}

/** What Copy offers for this run (LiteRunActions B, H): the engine command, its config as the
 * engine reads it, its directory when known, its ID. */
export function copyItems(run: RunDetail, server: ServerVersion | null): CopyItem[] {
  const items: CopyItem[] = [];
  if (run.command) items.push({ label: "Copy command", what: "the command", text: run.command.text });
  const values = usedValues(run); // the values used when recorded, else those set at launch
  if (Object.keys(values).length) {
    items.push(
      run.workflow.engine === "snakemake"
        ? { label: "Copy config (config.yaml)", what: "the config", text: toYaml(values) }
        : { label: "Copy config (params.json)", what: "the params", text: `${JSON.stringify(values, null, 2)}\n` },
    );
  }
  const directory = runDirectory(run, server);
  if (directory) items.push({ label: "Copy run directory", what: "the run directory", text: directory });
  items.push({ label: "Copy run ID", what: "the run ID", text: run.id });
  return items;
}

function headWord(run: RunDetail): string {
  if (!run.head) return "Not started yet";
  // a run started from a terminal on another host or boot: its head cannot be seen from here
  if (!run.head.checked) return `Not checked (on ${run.head.node}, started from a terminal)`;
  // the runner reports a head's end after its 60 s end grace (the spool may still hold events):
  // until then a run that has ended has a head that is ending, not alive (P3-parB)
  if (run.head.alive) return isTerminal(run.state) ? "Ending" : "Alive";
  return "Exited";
}

/** The engine's own settings that change what the job files show (ui-spec §5.2). */
function engineSettings(run: RunDetail): [string, ReactNode][] {
  const s = run.engine_settings;
  const said = [
    s?.cleanup && "Work directory cleaned after success (cleanup = true)",
    s?.notemp && "Temporary files kept (--notemp)",
  ].filter((x): x is string => !!x);
  return said.length ? [["Engine settings", <span className="sp-lines">{said.map((t) => <span key={t}>{t}</span>)}</span>]] : [];
}

/** The run's environment, from its own snapshot (ui-spec §4.8.1, Run detail): no row for a run
 * started from a terminal, and the Executor row reads the same snapshot, never `GET /version`. */
function environmentFacts(run: RunDetail, server: ServerVersion | null): [string, ReactNode][] {
  const env = run.environment;
  const word = !env || env.state === "not_recorded" ? "not recorded" : env.state === "not_readable" ? "cannot be read" : null;
  if (!env || word) return [...(env ? [["Environment", word] as [string, ReactNode]] : []), ["Executor", word]];
  const profile = run.workflow.engine === "snakemake" && env.executor === "slurm" ? run.profiles[0] : undefined;
  const sub = profile
    ? `resources and partition from the profile ${profile} (this environment's are not passed)`
    : envSummary({ executor: env.executor ?? "slurm", slurm: env.slurm, local: env.local }, run.head?.node ?? server?.node ?? "the server", server?.executor ?? "slurm");
  const executor = executorLabel(env.executor ?? "");
  const value = (
    <span className="sp-lines">
      <span>
        {runEnvName(env)}
        <span className="sp-chip sp-env-badge">
          <span className="sp-sr"> · </span>
          {executor}
        </span>
      </span>
      <span className="sp-muted">{sub}</span>
    </span>
  );
  return [["Environment", value], ["Executor", executor]];
}


/** The facts that read the same whatever their value: wide ones (a path, a list) take the row. */
const WIDE = new Set(["Pipeline directory", "Module directory", "Run directory", "Environment", "Engine settings", "Default resources", "Extra config file", "Resumed as"]);

/** A path in monospace with its Copy button. */
const pathFact = (path: string, name: string) => (
  <span className="sp-copy-line">
    <span className="sp-mono">{path}</span>
    <CopyButton text={path} label="Copy" name={name} />
  </span>
);

function Facts({ run, server }: { run: RunDetail; server: ServerVersion | null }) {
  const w = run.workflow;
  const ended = isTerminal(run.state);
  const engine = [engineName(w.engine), w.engine_version].filter(Boolean).join(" ");
  const pipeline = w.name ? (w.version ? `${w.name} ${w.version}` : `${w.name} (no version declared)`) : w.location;
  // a module run names its module, and only a local one has a directory (ui-spec §4.15)
  const module = run.target?.kind === "module" ? run.target : null;
  const directory: [string, ReactNode][] =
    module?.source === "registry"
      ? []
      : [
          [
            module ? "Module directory" : "Pipeline directory",
            pathFact(w.location, module ? "Copy the module directory" : "Copy the pipeline directory"),
          ],
        ];
  const facts: [string, ReactNode][] = [
    [
      module ? "Module" : "Pipeline",
      // the pipeline's mark: nf-core for an nf-core/ name, else the engine's (inbox #91)
      <span className="sp-pipeline">
        <PipelineMark engine={w.engine} name={w.name} size={18} />
        <span>{pipeline}</span>
      </span>,
    ],
    [
      "Engine · profile",
      <span className="sp-pipeline">
        <EngineMark engine={w.engine} size={18} named />
        <span>{[engine, ...run.profiles].join(" · ")}</span>
      </span>,
    ],
    // a fact with no value yet has no row (the header's line says "Not started" or "live")
    ["Started", run.started_at ? <Ago iso={run.started_at} /> : null],
    ["Ended", ended && run.ended_at ? <Ago iso={run.ended_at} /> : null],
    ["Duration", run.started_at ? duration(run.started_at, run.ended_at) : null],
    ["Head", headWord(run)],
    ["Head session", run.head?.session ? <span className="sp-mono">{run.head.session}</span> : null],
    ["Login node", run.head?.node ?? server?.node ?? null],
    ["Exit code", run.head?.exit_code != null ? String(run.head.exit_code) : null],
    ...directory,
    ["Run directory", runDirectory(run, server) ? pathFact(runDirectory(run, server)!, "Copy the run directory") : null],
    ...environmentFacts(run, server),
    ...extrasFacts(run),
    ...engineSettings(run),
  ];
  // a Resume and its parent link to each other (LiteRunActions G); the parent is named by its short ID
  if (run.parent_run_id) {
    facts.push([
      "Resume of",
      <Link className="sp-text-link" to="/runs/$id" params={{ id: run.parent_run_id }}>
        run {shortId(run.parent_run_id)}
      </Link>,
    ]);
  }
  if (run.resumed_as.length) {
    facts.push([
      "Resumed as",
      <span className="sp-lines">
        {run.resumed_as.map((child) => (
          <Link key={child.id} className="sp-text-link" to="/runs/$id" params={{ id: child.id }}>
            {child.name ?? `run ${shortId(child.id)}`} · {runWord(child.state)}
          </Link>
        ))}
      </span>,
    ]);
  }
  // two label/value columns; a wide fact takes the row, the short ones fill the gaps (dense)
  return (
    <dl className="sp-facts sp-run-facts">
      {facts.filter(([, value]) => value !== null && value !== undefined && value !== "").map(([name, value]) => (
        <div key={name} data-wide={WIDE.has(name) || undefined}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const NOT_RECORDED: Record<string, string> = { commit: "Git commit" }; // the others read as they are

/** The facts of the run, folded at the bottom of the Summary; open for a run with no task, where
 * they are what there is to read. A choice is not remembered (ui-spec §12.7, inbox #161). */
export function RunFacts({ run, server, open }: { run: RunDetail; server: ServerVersion | null; open: boolean }) {
  return (
    <FoldSection id="facts" icon="info" title="Facts" summary="When, where, versions, directories" defaultOpen={open} card>
      <Facts run={run} server={server} />
      {run.not_recorded && run.not_recorded.length > 0 && (
        <ul className="sp-legend" aria-label="What this run did not record">
          {run.not_recorded.map((g) => (
            <li key={g.item}>{`${NOT_RECORDED[g.item] ?? g.item} not recorded: ${g.reason}`}</li>
          ))}
        </ul>
      )}
    </FoldSection>
  );
}

const RESUMABLE = new Set(["failed", "cancelled"]);

interface Props {
  run: RunDetail;
  processes: Process[];
  server: ServerVersion | null;
  titleRef: Ref<HTMLHeadingElement>;
  canCancel: boolean;
  onCancel: () => void;
  cancelError: string | null;
  /** A count chip pressed: the Tasks tab filter it names. */
  onChip: (filter: string) => void;
  /** The run as `PATCH /runs/{id}` answered it (Pin, Unpin). */
  onRun: (run: RunDetail) => void;
}

export function RunHeader({ run, processes, server, titleRef, canCancel, onCancel, cancelError, onChip, onRun }: Props) {
  const phone = usePhone();
  const { headSlot } = useContext(LayoutContext);
  const navigate = useNavigate();
  const [pinError, setPinError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copied, copy] = useCopyStatus();
  const more = useRef<HTMLButtonElement>(null);
  // the full header is only at the top: once its name row has scrolled away, its compact form shows
  // in the top bar, where a page head's does (PageHead), and the run tabs stick under the bar
  const top = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const el = top.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting && e.boundingClientRect.top < window.innerHeight / 2));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const { shares, load: reloadShares } = useShares(run.id);
  const owns = useOwns(run);
  const pin = () =>
    setPinned(run.id, !run.pinned)
      .then((r) => {
        onRun(r);
        setPinError(null);
      })
      .catch((e: Error) => setPinError(e.message));
  const ended = isTerminal(run.state);
  // Failed and Cancelled add Resume, every ended state Copy to a new launch; a run started from a
  // terminal has neither (ui-spec §4.4 run tools note, header actions)
  const launched = run.origin !== "cli-observed";
  // a run that failed before any task, or that the server will not resume, is copied to a new launch;
  // its failure card has the Resume, or the reason
  const early = run.state === "failed" && run.summary.tasks.total === 0;
  const refused = run.state === "failed" && !canResume(run);
  const resumable = launched && RESUMABLE.has(run.state) && !early && !refused;
  const relaunch = launched && ended;
  const relaunchLink = (props: Record<string, unknown>) => <Link to="/launch" search={{ from: run.id }} {...props} />;
  // the one primary, by state (ui-spec §12.4); Cancel run is not filled: it stops the run
  const primary = canCancel ? (
    <Button variant="default" onClick={onCancel} fullWidth={phone}>
      Cancel run
    </Button>
  ) : resumable ? (
    <ResumeAction run={run} server={server} fullWidth={phone} />
  ) : relaunch ? (
    <Button renderRoot={relaunchLink} leftSection={<Icon name="launch" size="button" />} fullWidth={phone}>
      Copy to a new launch
    </Button>
  ) : null;
  const { unit, units, Units } = words(run.workflow.engine);
  const all = run.summary.tasks;
  const w = run.workflow;
  const pipeline = [w.name, w.version].filter(Boolean).join(" ") || w.location;
  const engine = [engineName(w.engine), w.engine_version].filter(Boolean).join(" ");
  const state = <StateWord state={run.state} />;
  // one line of counts and times; a `preparing` run (api §5.16) says the step its preparation is on,
  // and a started one, until its first task, the step its head is on
  const took = run.started_at ? duration(run.started_at, run.ended_at) : null;
  const when = (
    <p className="sp-run-when">
      {run.state === "preparing" || run.preparing_step ? (
        <span>{run.preparing_step ?? "Preparing the pipeline"}</span>
      ) : !ended ? (
        run.started_at ? (
          <span>
            Started <Ago iso={run.started_at} />
            {!all.total && ` · No ${units} yet`}
          </span>
        ) : (
          <span>Not started</span>
        )
      ) : (
        <span>
          {run.state === "succeeded"
            ? `${plural(all.total, unit, units)}${took ? ` in ${took}` : ""}`
            : !all.total
              ? `Stopped before the first ${unit}${took ? `, after ${took}` : ""}`
              : `Stopped${took ? ` after ${took}` : ""}`}
          , ended <Ago iso={run.ended_at} />
        </span>
      )}
      {!ended && <LiveStatus />}
    </p>
  );
  // the bar only while it says something: a live run, or one that did not complete
  const bar = all.total > 0 && (!ended || all.done < all.total || all.failed > 0);
  const chips = taskChips(run, processes);
  const progress = (bar || chips.length > 0) && (
    <div className="sp-run-progress">
      {bar && <SegBar counts={run.task_counts} lower={all.lower_bound} size="lg" of={all.total} />}
      <div className="sp-run-progress-line">
        {bar && (
          <strong>
            <Progress done={all.done} total={all.total} lower={all.lower_bound} unit={units} /> done
          </strong>
        )}
        {chips.length > 0 && (
          <ul className="sp-counts" aria-label={`${Units} by state`}>
            {chips.map((chip) =>
              chip.filter ? (
                <li key={chip.label}>
                  <button
                    type="button"
                    className="sp-chip sp-chip-button"
                    data-tone={chip.tone}
                    aria-label={`Show the ${plural(chip.n, `${chip.label} ${unit}`, `${chip.label} ${units}`)}`}
                    onClick={() => onChip(chip.filter!)}
                  >
                    {chip.n} {chip.label}
                  </button>
                </li>
              ) : (
                <li key={chip.label} className="sp-chip" data-tone={chip.tone}>
                  {chip.n} {chip.label}
                </li>
              ),
            )}
          </ul>
        )}
      </div>
    </div>
  );
  const line = (
    <p className="sp-run-line">
      {[pipeline, engine, ...run.profiles].join(" · ")} · run <span className="sp-mono">{shortId(run.id)}</span>
    </p>
  );
  return (
    <>
      {!phone &&
        scrolled &&
        headSlot &&
        createPortal(
          <div className="sp-compact-head sp-run-compact" role="group" aria-label="Run, compact" data-tone={tone(run.state)}>
            <strong className="sp-compact-title">{runName(run)}</strong>
            <span className="sp-run-state" data-tone={tone(run.state)}>
              <StateWord state={run.state} />
            </span>
            <span className="sp-run-compact-progress">
              {all.total ? <Progress done={all.done} total={all.total} lower={all.lower_bound} unit={units} /> : <span className="sp-done">No {units} yet</span>}
              <SegBar counts={run.task_counts} lower={all.lower_bound} size="sm" />
            </span>
            {primary}
          </div>,
          headSlot,
        )}
      <header className="sp-run-head" data-tone={tone(run.state)}>
        {/* The phone: the name and state in the top bar, with the way back (MLiteRunDetail; UX-PAR-08). */}
        <PhoneTitle title={runName(run)} sub={state} back={{ to: "/runs", label: "Runs" }} titleRef={titleRef} />
        {/* the phone: the name is in the top bar, so the target comes first, the card's full width */}
        {phone && run.target && <TargetLine target={run.target} />}
        <div ref={top} className="sp-run-top">
          {markFor(w.engine, w.name) && (
            <span className="sp-mark-tile">
              <PipelineMark engine={w.engine} name={w.name} size={26} />
            </span>
          )}
          <div className="sp-grow">
            {!phone && (
              <div className="sp-title-row">
                <h1 ref={titleRef} tabIndex={-1} className="sp-page-title">
                  {runName(run)}
                </h1>
                <span className="sp-run-state" data-tone={tone(run.state)}>
                  {state}
                </span>
              </div>
            )}
            {!phone && run.target && <TargetLine target={run.target} />}
            {when}
            {line}
            <SharedWith shares={shares} />
          </div>
          <div className="sp-run-actions">
            <Menu position="bottom-end" withinPortal returnFocus middlewares={{ flip: true, shift: true }}>
              <Menu.Target>
                <ActionIcon ref={more} variant="default" size={phone ? "xl" : "lg"} aria-label="More actions">
                  <Icon name="more" size="button" />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown className="sp-run-menu">
                {relaunch && resumable && (
                  <Menu.Item renderRoot={relaunchLink} leftSection={<Icon name="launch" size="button" />}>
                    Copy to a new launch
                  </Menu.Item>
                )}
                <Menu.Item onClick={pin} leftSection={<Icon name="pin" size="button" />}>
                  {run.pinned ? "Unpin" : "Pin"}
                </Menu.Item>
                <Menu.Divider />
                {copyItems(run, server).map((item) => (
                  <Menu.Item key={item.label} onClick={() => copy(item)} leftSection={<Icon name="copy" size="button" />}>
                    {item.label}
                  </Menu.Item>
                ))}
                {ended && (
                  <>
                    <Menu.Divider />
                    <Menu.Item className="sp-menu-danger" onClick={() => setDeleting(true)} leftSection={<Icon name="trash" size="button" />}>
                      Delete…
                    </Menu.Item>
                  </>
                )}
              </Menu.Dropdown>
            </Menu>
            {owns && <ShareButton run={run} shares={shares} onChange={reloadShares} fullWidth={phone} />}
            {!phone && primary}
            <span role="status" className="sp-copy-status">
              {copied}
            </span>
          </div>
        </div>
        {phone && primary && <div className="sp-run-bar">{primary}</div>}
        {progress}
        {ended && (
          <DeleteRuns
            runs={[run]}
            why={null}
            opened={deleting}
            onClose={() => {
              setDeleting(false);
              more.current?.focus();
            }}
            onDeleted={(said) => navigate({ to: "/runs", search: (readRunsPlace()?.search ?? {}) as never, state: { said } })}
          />
        )}
        {cancelError && <p role="alert">Cancel failed: {cancelError}</p>}
        {pinError && <p role="alert">Pin failed: {pinError}</p>}
      </header>
    </>
  );
}
