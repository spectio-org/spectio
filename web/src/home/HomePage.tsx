import "../runs/runs.css";
import "../runs/run-c.css";
import "../catalog/catalog.css";
import "./home.css";
import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type CatalogItem, type Run, type RunState, type RunsDay, type ServerVersion, type Summary, listCatalog, listRuns, runsActivity } from "../api";
import { Icon, type IconName } from "../icons";
import { LiveStatus, nextSeq, useFrames } from "../live";
import { sharedSummary } from "../shared";
import { runName } from "../runs/RunState";
import { ACTIVE, executorLabel, isTerminal, plural, tone } from "../runs/stateWord";
import { useServer } from "../server";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { IconChip } from "../shell/ui";
import { ActivityCard } from "./ActivityCard";
import { FinishedTable } from "./FinishedTable";
import { GetStarted, Welcome } from "./GetStarted";
import { HomeCard } from "./HomeCard";
import { activity, activityStart, needsAttention, quickLaunch } from "./homeData";
import { NeedsAttention } from "./NeedsAttention";
import { QuickLaunch } from "./QuickLaunch";
import { RunnerNotice } from "./RunnerNotice";
import { RunningNow } from "./RunningNow";

/** Home's three KPIs, always the same three in the same place (Thomas, 2026-12-01): every active
 * state counts as Active, then Failed and Succeeded; each opens the Runs list filtered to it. */
const KPIS: { key: "active" | "failed" | "succeeded"; label: string; icon: IconName; states: RunState[] }[] = [
  { key: "active", label: "Active", icon: "play", states: ["preparing", "running", "queued", "cancelling", "pausing", "paused", "awaiting_review"] as RunState[] },
  { key: "failed", label: "Failed", icon: "cross", states: ["failed"] },
  { key: "succeeded", label: "Succeeded", icon: "check", states: ["succeeded"] },
];
/** The words of the active states in the subtitle, in the cards' order (UX-PAR-13). */
const ACTIVE_WORDS: Partial<Record<RunState, string>> = {
  preparing: "preparing",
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
      <ol className="sp-flow" data-size="sm">
        {hops.map((hop) => (
          <li key={hop.name}>
            <IconChip icon={hop.icon} size="sm" section={hop.section} />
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

/** Home (P1 Task 20, LiteHome; Proposal Home H): counts by state, the runs running now, the runs
 * that need attention, the last 14 days, the runs that ended recently, the pipelines launched
 * lately and where runs go, refreshed from the stream. */
export function HomePage() {
  const server = useServer();
  const phone = usePhone();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [active, setActive] = useState<Run[]>([]);
  const [ended, setEnded] = useState<Run[]>([]);
  // the latest runs, newest first: Needs attention and Quick launch read them
  const [recent, setRecent] = useState<Run[]>([]);
  const [created, setCreated] = useState<RunsDay[]>([]);
  const [error, setError] = useState<string | null>(null);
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
      listRuns({ sort: "-created_at", limit: 200 }),
      runsActivity({ since: activityStart().toISOString(), utc_offset: -new Date().getTimezoneOffset() }),
    ])
      .then(([sum, a, e, r, days]) => {
        if (mine !== loads.current) return;
        setSummary(sum);
        setActive(a.items ?? []);
        setEnded(e.items ?? []);
        setRecent(r.items ?? []);
        setCreated(days.days ?? []);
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
  const running = active.filter((r) => r.state !== "awaiting_review");
  const attention = useMemo(() => needsAttention(active, recent), [active, recent]);
  const days = useMemo(() => activity(created), [created]);
  const quick = useMemo(() => quickLaunch(recent, saved), [recent, saved]);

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
      <RunnerNotice />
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
                      <Icon name={icon} size="nav" />
                    </span>
                    <span className="sp-kpi-text">
                      <span className="sp-kpi-label">{label}</span>
                      <span className="sp-kpi-line">
                        <strong className="sp-kpi-n">{n}</strong>
                        <span className="sp-kpi-detail">{detail ?? (n ? "\u00a0" : "none yet")}</span>
                      </span>
                    </span>
                    <Icon name="arrowRight" />
                  </Link>
                </li>
              );
            })}
          </ul>
          <div className="sp-home-grid">
            <div className="sp-runs">
              <RunningNow runs={running} />
              <NeedsAttention runs={attention} />
              <FinishedTable runs={ended.filter((r) => isTerminal(r.state))} phone={phone} />
            </div>
            <div className="sp-runs">
              <ActivityCard data={days} />
              <QuickLaunch items={quick} />
              {server && <WhereRunsGo server={server} />}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
