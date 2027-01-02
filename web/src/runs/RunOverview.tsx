import type { ReactNode } from "react";
import type { Process, RunDetail, Stage } from "../api";
import { BarTip, tallies } from "./BarTip";
import { bytes, percent } from "./resources";
import { SegBar } from "./RunVisuals";
import { duration, isTerminal, stageName, stageWord, sum, tone, words } from "./stateWord";

// The run header's overview (direction A "Ops console", Redesign-A board): a stage progress bar
// under the title, then a strip of compact cards. Only what the API serves: the stages, the
// tasks' counts and the processes' efficiency. The API has no estimate of the time left, so
// there is no ETA.

/** The run's progress block (Run C), the same on the phone: the headline the header builds
 * ("24 / 32 tasks", the time), one segmented bar of every task state, the legend (the state chips,
 * each one a button to its tasks) and the stages as segments. The text says the values; the bars
 * and tones are decoration. */
export function StageProgress({ run, stages, headline, legend }: { run: RunDetail; stages: Stage[]; headline: ReactNode; legend?: ReactNode }) {
  const { lower_bound: lower } = run.summary.tasks;
  return (
    <div className="sp-stageprog">
      <div className="sp-stageprog-line sp-run-progress">{headline}</div>
      <BarTip title={`${words(run.workflow.engine).Units} by state`} lines={tallies(run.task_counts, run.summary.tasks.total)}>
        <span className="sp-prog-bar">
          <SegBar counts={run.task_counts} lower={lower} size="lg" of={run.summary.tasks.total} />
        </span>
      </BarTip>
      {legend}
      {stages.length > 0 && (
        <ol className="sp-stageprog-stages" aria-label="Stages">
          {stages.map((s) => (
            <li key={s.id} data-tone={tone(stageWord(s, isTerminal(run.state)))} data-state={s.state}>
              <span className="sp-stageprog-seg" aria-hidden="true" />
              <span className="sp-stageprog-name" title={stageName(s).full}>
                {stageName(s).short}
              </span>
              <span className="sp-sr"> · {stageWord(s, isTerminal(run.state))}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** The mean of a ratio over the measured jobs of every process; null when none was measured. */
export function weightedMean(processes: Process[], key: "cpu_mean" | "mem_mean"): number | null {
  let total = 0;
  let weight = 0;
  for (const p of processes) {
    const e = p.efficiency;
    if (e && e.measured > 0 && e[key] !== null) {
      total += e[key] * e.measured;
      weight += e.measured;
    }
  }
  return weight ? total / weight : null;
}

function Card({ label, value, sub, tone: t }: { label: string; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <li className="sp-kpi" data-tone={t}>
      <span className="sp-kpi-label">{label}</span>
      <span className="sp-kpi-value">{value}</span>
      {sub && <span className="sp-kpi-sub">{sub}</span>}
    </li>
  );
}

/** The strip. While the run is live: done, running, pending and retries (they move), then CPU and
 * memory use once a job has been measured. Once it has ended the live tiles go: done of all, how long
 * it took, the largest peak memory, CPU and memory use. The counts by state stay in the chips under
 * the Facts, which open the Tasks tab on one. */
export function KpiStrip({ run, processes }: { run: RunDetail; processes: Process[] }) {
  const c = run.task_counts;
  const { Units, units } = words(run.workflow.engine);
  const { done, total, failed } = run.summary.tasks;
  const cpu = weightedMean(processes, "cpu_mean");
  const mem = weightedMean(processes, "mem_mean");
  const measured = processes.reduce((n, p) => n + (p.efficiency?.measured ?? 0), 0);
  const use = (
    <>
      {cpu !== null && <Card label="CPU use" value={percent(cpu)} sub={`mean over ${measured} measured`} />}
      {mem !== null && <Card label="Memory use" value={percent(mem)} sub={`mean over ${measured} measured`} />}
    </>
  );
  if (isTerminal(run.state)) {
    const peaks = processes.map((p) => p.efficiency?.used.peak_rss_bytes_max ?? null).filter((n): n is number => n !== null);
    const peak = peaks.length ? Math.max(...peaks) : null;
    return (
      <ul className="sp-kpis" data-ended="" aria-label="Key figures">
        <Card label={`${Units} done`} value={done} sub={total ? `of ${total}` : undefined} tone={done && done === total ? "succeeded" : undefined} />
        {failed > 0 && <Card label="Failed" value={failed} sub={`of ${total}`} tone="failed" />}
        {run.started_at && <Card label={run.state === "succeeded" ? "Took" : "Ran for"} value={duration(run.started_at, run.ended_at)} />}
        {peak !== null && <Card label="Peak memory" value={bytes(peak)} sub="largest of any job" />}
        {use}
      </ul>
    );
  }
  const running = sum(c, "running");
  const queued = sum(c, "submitted");
  const pending = queued + sum(c, "pending");
  const retries = processes.reduce((n, p) => n + p.retries, 0);
  return (
    <ul className="sp-kpis" aria-label="Key figures">
      <Card label={`${Units} done`} value={done} sub={total ? `of ${total}` : undefined} tone="succeeded" />
      <Card label="Running" value={running} sub={queued ? `${queued} in the queue` : undefined} tone="running" />
      <Card label="Pending" value={pending} />
      <Card label="Retries" value={retries} sub={retries ? `across ${units}` : undefined} tone={retries ? "review" : undefined} />
      {use}
    </ul>
  );
}
