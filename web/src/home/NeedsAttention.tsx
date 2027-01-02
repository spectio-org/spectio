import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type Run, type RunDetail, type Stage, getRun, listStages } from "../api";
import { Icon } from "../icons";
import { BarTip, tallies } from "../runs/BarTip";
import { failureCulprit } from "../runs/FailureBanner";
import { ResumeAction } from "../runs/ResumeDialog";
import { Pipeline, ProcessName, RunLink, StateWord, failureText, runName, shortFailure, tasksText } from "../runs/RunState";
import { SegBar, SegLegend } from "../runs/RunVisuals";
import { classWord, lastSegment, plural, tone, words } from "../runs/stateWord";
import { useServer } from "../server";
import { Ago } from "../shell/Ago";
import { HomeCard } from "./HomeCard";

/** A failed run's culprit and the first line of its cause: the failed task's message, else the
 * run's; the class of the failure before it. */
function FailedWhy({ run, detail }: { run: Run; detail: RunDetail | null }) {
  const culprit = detail && Array.isArray(detail.failures) ? failureCulprit(detail) : null;
  const failure = run.failure as { class?: unknown; message?: unknown } | null;
  const kind = typeof failure?.class === "string" ? classWord(failure.class) : "";
  const own = typeof failure?.message === "string" ? failure.message : "";
  const cause = shortFailure(culprit?.message ?? "", run.workflow.location) || shortFailure(own, run.workflow.location);
  return (
    <span className="sp-home-why">
      {culprit && (
        <strong>
          <ProcessName name={culprit.process} />
          {culprit.tag && ` (${culprit.tag})`}
        </strong>
      )}
      {/* with no message, the run's words: "tool error · see the failed jobs" (UX-PAR-16) */}
      <span>{cause ? [kind, cause].filter(Boolean).join(" · ") : failureText(run)}</span>
    </span>
  );
}

/** The stage a run waits at, read from its stages. */
function GateWhy({ run }: { run: Run }) {
  const [stage, setStage] = useState<{ at: Stage; of: number } | null>(null);
  useEffect(() => {
    let current = true;
    listStages(run.id).then(
      (list) => {
        const items = Array.isArray(list.items) ? list.items : [];
        const at = items.find((s) => s.state === "awaiting_review");
        if (current) setStage(at ? { at, of: items.length } : null);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [run.id]);
  return (
    <span className="sp-home-why">
      <strong>
        {stage ? `Gate: ${stage.at.name ?? `stage ${stage.at.position}`} (stage ${stage.at.position} of ${stage.of})` : "Stopped at a gate"}
      </strong>
      <span>The run waits for your review before it goes on.</span>
    </span>
  );
}

function AttentionRow({ run }: { run: Run }) {
  const server = useServer();
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const failed = run.state === "failed";
  useEffect(() => {
    if (!failed) return;
    let current = true;
    getRun(run.id).then(
      (d) => current && setDetail(d),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [run.id, failed]);
  const name = runName(run);
  const openLink = (props: Record<string, unknown>) => <Link to="/runs/$id" params={{ id: run.id }} {...props} />;
  const launched = run.origin !== "cli-observed";
  // a resume of it already exists: it is named, and not offered again
  const resumed = detail && Array.isArray(detail.resumed_as) ? detail.resumed_as : [];
  const canResume = failed && launched && !!detail?.actions && resumed.length === 0;
  const { units } = words(run.workflow.engine);
  return (
    <li className="sp-home-run" data-tone={tone(run.state)}>
      <span className="sp-home-run-who">
        <RunLink run={run} />
        <span className="sp-muted">
          <Pipeline run={run} size={16} />
          {failed && (
            <span>
              {" · failed "}
              <Ago iso={run.ended_at} />
            </span>
          )}
          {run.summary.tasks.total > 0 && <span>{` · ${tasksText(run)} ${units}`}</span>}
        </span>
      </span>
      <span className="sp-home-run-side">
        <StateWord state={run.state} />
      </span>
      {run.summary.tasks.total > 0 && (
        <span className="sp-home-run-prog">
          <BarTip title={`${words(run.workflow.engine).Units} of ${name}`} lines={tallies(run.task_counts, run.summary.tasks.total)}>
            <span className="sp-prog-bar">
              <SegBar counts={run.task_counts} of={run.summary.tasks.total} />
            </span>
          </BarTip>
          <span className="sp-home-run-legend">
            <SegLegend counts={run.task_counts} label={`${name}, ${units} by state`} />
          </span>
        </span>
      )}
      {failed ? <FailedWhy run={run} detail={detail} /> : <GateWhy run={run} />}
      <span className="sp-home-acts">
        {failed ? (
          <>
            <Button variant="default" size="xs" renderRoot={openLink} aria-label={`Open ${name}`}>
              Open
            </Button>
            {canResume && detail && <ResumeAction run={detail} server={server} name={name} />}
            {resumed.length > 0 && (
              <span className="sp-muted">
                {"Resumed as "}
                <Link className="sp-text-link" to="/runs/$id" params={{ id: resumed[resumed.length - 1].id }}>
                  {resumed[resumed.length - 1].name ?? lastSegment(resumed[resumed.length - 1].id)}
                </Link>
              </span>
            )}
            {launched && (
              <Button
                variant="default"
                size="xs"
                renderRoot={(props) => <Link to="/launch" search={{ from: run.id }} {...props} />}
                leftSection={<Icon name="copy" size="button" />}
                aria-label={`Copy ${name} to a new launch`}
              >
                Copy to a new launch
              </Button>
            )}
          </>
        ) : (
          <Button size="xs" renderRoot={(props) => <Link to="/review" search={{ run: run.id }} {...props} />} leftSection={<Icon name="eye" size="button" />} aria-label={`Review ${name}`}>
            Review
          </Button>
        )}
      </span>
    </li>
  );
}

/** Needs attention (Proposal Home H, item 2): the runs stopped at a gate, then the recent failed
 * runs, each with why and the run page's actions (Open, Resume, Copy to a new launch). */
export function NeedsAttention({ runs }: { runs: Run[] }) {
  if (!runs.length) return null;
  const failed = runs.filter((r) => r.state === "failed").length;
  const gates = runs.length - failed;
  const meta = [failed && `${failed} failed`, gates && `${plural(gates, "run", "runs")} at a gate`].filter(Boolean).join(" · ");
  return (
    <HomeCard
      id="home-attention"
      icon="alert"
      section="runs"
      title="Needs attention"
      meta={meta}
      actions={
        <Link to="/runs" search={{ state: "failed" }} className="sp-link sp-link-end">
          Failed runs <Icon name="arrowRight" />
        </Link>
      }
    >
      <ul className="sp-home-runs" aria-label="Needs attention">
        {runs.map((run) => (
          <AttentionRow key={run.id} run={run} />
        ))}
      </ul>
    </HomeCard>
  );
}
