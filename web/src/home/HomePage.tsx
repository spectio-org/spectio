import "../runs/runs.css";
import "../catalog/catalog.css";
import "./home.css";
import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { type CatalogItem, type Run, type RunState, type ServerVersion, type Summary, listCatalog, listRuns } from "../api";
import { Source, Version } from "../catalog/CatalogTable";
import { entryLabel } from "../catalog/entry";
import { Icon, type IconName } from "../icons";
import { LiveStatus, nextSeq, useFrames } from "../live";
import { sharedSummary } from "../shared";
import { Bar, failureText, Pipeline, RunLink, StateWord, runName, stateContext, tasksText } from "../runs/RunState";
import { RunCard } from "../runs/RunsPage";
import { ACTIVE, executorLabel, plural, tone, words } from "../runs/stateWord";
import { useServer } from "../server";
import { EngineMark, PipelineMark } from "../shell/EngineMark";
import { Ago } from "../shell/Ago";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { IconChip, RowActions } from "../shell/ui";
import { GetStarted, Welcome } from "./GetStarted";
import { HomeCard } from "./HomeCard";

/** Home's three KPIs, always the same three in the same place (Thomas, 2026-12-01): every active
 * state counts as Active, then Failed and Succeeded; each opens the Runs list filtered to it. */
const KPIS: { key: "active" | "failed" | "succeeded"; label: string; icon: IconName; states: RunState[] }[] = [
  { key: "active", label: "Active", icon: "play", states: ["running", "queued", "cancelling", "pausing", "paused", "awaiting_review"] as RunState[] },
  { key: "failed", label: "Failed", icon: "cross", states: ["failed"] },
  { key: "succeeded", label: "Succeeded", icon: "check", states: ["succeeded"] },
];
/** The words of the active states in the subtitle, in the cards' order (UX-PAR-13). */
const ACTIVE_WORDS: Partial<Record<RunState, string>> = {
  running: "running",
  queued: "queued",
  cancelling: "cancelling",
  pausing: "pausing",
  paused: "paused",
  awaiting_review: "awaiting review",
};

/** "4 runs running, 1 queued and 1 cancelling"; "No run is active" at zero. */
export function activeLine(groups: Summary["groups"]): string {
  const parts = (Object.keys(ACTIVE_WORDS) as RunState[])
    .map((state) => [state, groups.find((g) => g.key === state)?.count ?? 0] as const)
    .filter(([, n]) => n > 0)
    .map(([state, n], i) => (i === 0 ? `${plural(n, "run", "runs")} ${ACTIVE_WORDS[state]}` : `${n} ${ACTIVE_WORDS[state]}`));
  if (!parts.length) return "No run is active";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** A count card's detail line, from the lists Home already holds (UX-PAR-12). */
function cardDetail(state: RunState, active: Run[], ended: Run[]): string | null {
  if (state === "running") {
    const hand = active.filter((r) => r.state === "running" && r.origin === "cli-observed").length;
    return hand ? `${hand} started from a terminal` : null;
  }
  if (state === "queued") return active.some((r) => r.state === "queued" && !r.head) ? "head not started yet" : null;
  if (state === "cancelling") return "stopping the engine";
  const latest = ended.find((r) => r.state === state);
  return latest ? `latest: ${runName(latest)}` : null;
}

/** An active run's context: "from a terminal · 288 / 384 tasks", or its state's context line;
 * "" when a state has none (the caller then renders nothing). */
function activeContext(run: Run): string {
  const own = run.state === "running" ? `${tasksText(run)} ${words(run.workflow.engine).units}` : stateContext(run);
  return [run.origin === "cli-observed" ? "from a terminal" : "", own].filter(Boolean).join(" · ");
}

/** A finished run's context: its tasks, or why it failed (UX-PAR-16); "" for a cancelled run or a
 * succeeded one with no task, whose word says it all. */
function endedContext(run: Run): string {
  if (run.state === "failed") return failureText(run);
  if (run.state === "succeeded" && run.summary.tasks.total) return `${tasksText(run)} ${words(run.workflow.engine).units}`;
  return stateContext(run);
}

/** Where heads, tasks and run directories are, from `GET /version` (UX-PAR-11), drawn as the route a
 * run takes: the server, its head (one tmux session or process per run), the executor that runs the tasks. */
function WhereRunsGo({ server }: { server: ServerVersion }) {
  const local = server.executor === "local";
  const executor = executorLabel(server.executor);
  const hops = [
    { icon: "server", section: "home", name: server.node, note: `as ${server.account}` },
    { icon: "terminal", section: "launch", name: local ? "Process" : "tmux", note: local ? "one per run" : "one session per run" },
    { icon: local ? "laptop" : "cluster", section: "environments", name: executor, note: "runs the tasks" },
  ] as const;
  return (
    <HomeCard id="home-where" icon="server" section="environments" title="Where your runs go" meta={`Spectio ${server.version} · ${executor}`}>
      <ol className="sp-flow">
        {hops.map((hop) => (
          <li key={hop.name}>
            <IconChip icon={hop.icon} size="lg" section={hop.section} />
            <strong>{hop.name}</strong>
            <span className="sp-muted">{hop.note}</span>
          </li>
        ))}
      </ol>
      <p className="sp-flow-dir">
        <Icon name="folder" />
        <span className="sp-sr">Run directories: </span>
        <span className="sp-mono">{server.runs_root}</span>
      </p>
    </HomeCard>
  );
}

/** Home (P1 Task 20, LiteHome): counts by state, the active runs, the runs that ended recently,
 * the pipeline directories of the recent runs and where runs go, refreshed from the stream. */
export function HomePage() {
  const server = useServer();
  const phone = usePhone();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [active, setActive] = useState<Run[]>([]);
  const [ended, setEnded] = useState<Run[]>([]);
  const [recent, setRecent] = useState<Run[]>([]);
  const [error, setError] = useState<string | null>(null);
  // the Launchpad's pipelines, when it can be read: Your pipelines shows them, else the runs' directories
  const [saved, setSaved] = useState<CatalogItem[]>([]);
  const loads = useRef(0); // only the latest refresh is shown: an older one can land last

  useEffect(() => {
    document.title = "Home · Spectio";
  }, []);
  const load = useCallback((since = 0) => {
    const mine = ++loads.current;
    Promise.all([
      sharedSummary(since),
      listRuns({ state: ACTIVE.join(","), limit: 20 }),
      listRuns({ sort: "-ended_at", limit: 5 }),
      listRuns({ limit: 50 }),
    ])
      .then(([sum, a, e, r]) => {
        if (mine !== loads.current) return;
        setSummary(sum);
        setActive(a.items ?? []);
        setEnded(e.items ?? []);
        setRecent(r.items ?? []);
        setError(null);
      })
      .catch((e: Error) => mine === loads.current && setError(e.message));
  }, []);
  useEffect(() => load(), [load]);
  useFrames(load);
  useEffect(() => {
    let current = true;
    listCatalog().then(
      (list) => current && setSaved(list.items ?? []),
      () => {},
    );
    return () => {
      current = false;
    };
  }, []);

  const groups = summary?.groups ?? [];
  const total = groups.reduce((n, g) => n + g.count, 0);
  const empty = summary !== null && total === 0;
  const pipelines = [...new Map(recent.map((r) => [r.workflow.location, r])).values()].slice(0, 6);

  return (
    <div className="sp-runs sp-homepage">
      <PageHead
        section="home"
        title="Home"
        sub={
          <>
            <span>{empty ? "Nothing has run yet" : activeLine(groups)}</span>
            <LiveStatus />
          </>
        }
        phoneTitle="page"
        // the welcome carries the filled button while nothing has run
        primary={
          empty ? undefined : (
            <Button component={Link} to="/launch">
              Launch a workflow
            </Button>
          )
        }
      />
      {error && (
        <div role="alert" className="sp-empty">
          <p>The runs could not be read: {error}</p>
          <Button variant="default" onClick={() => load(nextSeq())}>
            Retry
          </Button>
        </div>
      )}
      {summary === null && !error && <p className="sp-muted">Loading…</p>}
      {empty && (
        <>
          <Welcome />
          <div className="sp-home-grid">
            <GetStarted runs={recent} total={total} />
            <div className="sp-runs">{server && <WhereRunsGo server={server} />}</div>
          </div>
        </>
      )}
      {total > 0 && (
        <>
          <ul className="sp-kpis" aria-label="Runs by state">
            {KPIS.map(({ key, label, icon, states }) => {
              const n = groups.filter((g) => (states as string[]).includes(g.key)).reduce((sum, g) => sum + g.count, 0);
              const detail = key === "active" ? (cardDetail("running", active, ended) ?? (n ? activeLine(groups) : null)) : cardDetail(key, active, ended);
              return (
                <li key={key} data-tone={tone(key === "active" ? "running" : key)}>
                  <Link
                    to="/runs"
                    search={{ state: key }}
                    aria-label={`${plural(n, "run", "runs")} ${label.toLowerCase()}, show them`}
                  >
                    <span className="sp-kpi-icon" aria-hidden="true">
                      <Icon name={icon} size="hero" />
                    </span>
                    <span className="sp-kpi-text">
                      <span className="sp-kpi-label">{label}</span>
                      <strong className="sp-kpi-n">{n}</strong>
                      <span className="sp-kpi-detail">{detail ?? (n ? "\u00a0" : "none yet")}</span>
                    </span>
                    <Icon name="arrowRight" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="sp-home-grid">
            <div className="sp-runs">
              {/* a card with nothing to show is left out: the count cards and the subtitle already say so */}
              {active.length > 0 && (
                <HomeCard
                  id="home-active"
                  icon="pulse"
                  section="runs"
                  title="Active runs"
                  meta={`${active.length} active`}
                  actions={
                    <Link to="/runs" className="sp-link sp-link-end">
                      All runs <Icon name="arrowRight" />
                    </Link>
                  }
                >
                  {phone ? (
                    <ul className="sp-run-cards" aria-label="Active runs">
                      {active.map((run) => (
                        <RunCard key={run.id} run={run} />
                      ))}
                    </ul>
                  ) : (
                    <ul className="sp-list">
                      {active.map((run) => {
                        const context = activeContext(run);
                        return (
                        <li key={run.id} data-rail="" data-tone={tone(run.state)} className="sp-row">
                          <PipelineMark engine={run.workflow.engine} name={run.workflow.name} size={22} />
                          <span>
                            <RunLink run={run} />
                            <span className="sp-muted">
                              {[run.workflow.name ?? run.workflow.location, run.workflow.version].filter(Boolean).join(" ")}
                            </span>
                          </span>
                          <span>
                            <StateWord state={run.state} />
                            {context && <span className="sp-muted">{context}</span>}
                            {run.state === "running" && run.summary.tasks.total > 0 && (
                              <Bar done={run.summary.tasks.done} all={run.summary.tasks.total} lower={run.summary.tasks.lower_bound} />
                            )}
                          </span>
                        </li>
                        );
                      })}
                    </ul>
                  )}
                </HomeCard>
              )}
              {ended.length > 0 && (
                <HomeCard id="home-ended" icon="history" section="runs" title="Finished recently" meta={plural(ended.length, "run", "runs")}>
                  {phone ? (
                    <ul className="sp-run-cards" aria-label="Finished recently">
                      {ended.map((run) => (
                        <RunCard key={run.id} run={run} />
                      ))}
                    </ul>
                  ) : (
                    <ul className="sp-list sp-ended">
                      {ended.map((run) => {
                        const context = endedContext(run);
                        return (
                        <li key={run.id} data-rail="" data-tone={tone(run.state)} className="sp-row">
                          <span className="sp-ended-state">
                            <StateWord state={run.state} />
                          </span>
                          <PipelineMark engine={run.workflow.engine} name={run.workflow.name} size={20} />
                          <span>
                            <RunLink run={run} />
                            <span className="sp-muted">
                              <span>{run.workflow.name ?? run.workflow.location}</span>
                              {context && ` · ${context}`}
                            </span>
                          </span>
                          <span>
                            <Ago iso={run.ended_at} />
                          </span>
                        </li>
                        );
                      })}
                    </ul>
                  )}
                </HomeCard>
              )}
            </div>
            <div className="sp-runs">
              <HomeCard
                id="home-pipelines"
                icon="route"
                section="catalog"
                title="Your pipelines"
                meta={saved.length > 0 ? plural(saved.length, "pipeline", "pipelines") : plural(pipelines.length, "directory", "directories")}
                actions={
                  <Link to="/catalog" className="sp-link sp-link-end">
                    Launchpad <Icon name="arrowRight" />
                  </Link>
                }
              >
                <ul className="sp-quick">
                  {saved.length > 0
                    ? saved.slice(0, 6).map((entry) => (
                        <li key={`${entry.scope ?? ""}:${entry.name}`} className="sp-quick-entry">
                          <span className="sp-lp-mark">
                            <EngineMark engine={entry.engine} size={22} />
                          </span>
                          <span className="sp-quick-text">
                            <span className="sp-quick-title">
                              <strong>{entryLabel(entry)}</strong>
                              <Version revision={entry.revision} />
                            </span>
                            <Source location={entry.location} />
                          </span>
                          <RowActions
                            name={entryLabel(entry)}
                            main={{
                              label: "Launch",
                              icon: "runs",
                              renderRoot: (props) => <Link to="/launch" search={{ pipeline: entry.name }} {...props} />,
                            }}
                          />
                        </li>
                      ))
                    : pipelines.map((run) => {
                        const label = run.workflow.name ?? run.workflow.location;
                        return (
                          <li key={run.workflow.location}>
                            <span className="sp-quick-text">
                              <Pipeline run={run} size={18} />
                              {run.workflow.name && <span className="sp-mono sp-muted">{run.workflow.location}</span>}
                            </span>
                            <RowActions
                              name={`${label}, ${run.workflow.location}`}
                              main={{
                                label: "Launch",
                                icon: "runs",
                                renderRoot: (props) => <Link to="/launch" search={{ location: run.workflow.location }} {...props} />,
                              }}
                            />
                          </li>
                        );
                      })}
                </ul>
              </HomeCard>
              {server && <WhereRunsGo server={server} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
