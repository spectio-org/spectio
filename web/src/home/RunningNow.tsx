import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type Run, listProcesses } from "../api";
import { Icon } from "../icons";
import { BarTip, tallies } from "../runs/BarTip";
import { Pipeline, ProcessName, RunLink, StateWord, progressText, runName } from "../runs/RunState";
import { SegBar, SegLegend } from "../runs/RunVisuals";
import { duration, plural, tone, words } from "../runs/stateWord";
import { HomeCard } from "./HomeCard";
import { currentProcess } from "./homeData";

/** The clock of the elapsed times, a tick every 30 s: a run with no event still ages. */
function useNow(every = 30_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

/** The process a running run is busy with, read again when its counts move. */
function CurrentProcess({ run }: { run: Run }) {
  const [busy, setBusy] = useState<ReturnType<typeof currentProcess>>(null);
  const running = run.task_counts.running ?? 0;
  const done = run.summary.tasks.done;
  useEffect(() => {
    if (run.state !== "running") {
      setBusy(null);
      return;
    }
    let current = true;
    listProcesses(run.id).then(
      (list) => current && setBusy(currentProcess(Array.isArray(list.items) ? list.items : [])),
      () => current && setBusy(null),
    );
    return () => {
      current = false;
    };
  }, [run.id, run.state, running, done]);
  if (!busy) return null;
  const { unit, units } = words(run.workflow.engine);
  return (
    <span className="sp-home-proc">
      <span className="sp-sr">Now in </span>
      <ProcessName name={busy.process} />
      <span>{busy.running ? `${busy.running} running` : `${plural(busy.queued, unit, units)} queued`}</span>
    </span>
  );
}

function RunningRow({ run, now }: { run: Run; now: Date }) {
  const t = run.summary.tasks;
  const { units } = words(run.workflow.engine);
  const name = runName(run);
  return (
    <li className="sp-home-run" data-tone={tone(run.state)}>
      <span className="sp-home-run-who">
        <RunLink run={run} />
        <span className="sp-muted">
          <Pipeline run={run} size={16} />
          {run.origin === "cli-observed" && <span> · from a terminal</span>}
        </span>
      </span>
      <span className="sp-home-run-side">
        {run.state !== "running" && <StateWord state={run.state} />}
        <span className="sp-home-elapsed">
          <Icon name="clock" />
          <span className="sp-sr">{run.started_at ? "Running for" : "Waiting for"} </span>
          {duration(run.started_at ?? run.created_at, null, now)}
        </span>
      </span>
      <span className="sp-home-run-prog">
        <BarTip title={`${words(run.workflow.engine).Units} of ${name}`} lines={tallies(run.task_counts, t.total)}>
          <span className="sp-prog-bar">
            <SegBar counts={run.task_counts} lower={t.lower_bound} size="lg" of={t.total} />
          </span>
        </BarTip>
        <span className="sp-home-run-legend">
          <strong>
            {progressText(t.done, t.total, t.lower_bound)} {units}
          </strong>
          <SegLegend counts={run.task_counts} label={`${name}, ${units} by state`} />
          <CurrentProcess run={run} />
        </span>
      </span>
    </li>
  );
}

/** Running now (Proposal Home H, item 1): each active run but those stopped at a gate (Needs
 * attention has them), with its live bar, elapsed time and current process; one quiet line when none. */
export function RunningNow({ runs }: { runs: Run[] }) {
  const now = useNow();
  if (!runs.length) {
    return (
      <p className="sp-home-quiet" id="home-running">
        <Icon name="pulse" /> Nothing is running right now.
      </p>
    );
  }
  return (
    <HomeCard
      id="home-running"
      icon="pulse"
      section="runs"
      title="Running now"
      meta={plural(runs.length, "run", "runs")}
      actions={
        <Link to="/runs" search={{ state: "active" }} className="sp-link sp-link-end">
          All runs <Icon name="arrowRight" />
        </Link>
      }
    >
      <ul className="sp-home-runs" aria-label="Running now">
        {runs.map((run) => (
          <RunningRow key={run.id} run={run} now={now} />
        ))}
      </ul>
    </HomeCard>
  );
}
