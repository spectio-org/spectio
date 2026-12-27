// The Performance page (ui-spec §4.12; board Proposal-Performance-A, inbox #194): jobs across
// runs. Filters, the control bar, then the distribution per process, the trend, the efficiency per
// partition and the jobs, over GET /performance:summary, /attempts and /facets (api §5.5).
import { Button } from "@mantine/core";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ApiError, type PerfAttempt, getPerfFacets, getPerfSummary, listPerfAttempts } from "../api";
import { Icon } from "../icons";
import { Sheet } from "../launch/CatalogPicker";
import { MetricControls } from "../runs/PerformanceControls";
import { PERF_TABS, chosenMetric } from "../runs/performance";
import "../runs/performance.css";
import "../runs/runs.css";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { type PerfSearch, type Read, filterCount, filterParams, performanceSearch, periodOf, queued, timeZone, useQueued, windowOf } from "./across";
import { Distribution, DistributionNotes, Jobs, Partitions, Trend, count } from "./cards";
import { FilterFields } from "./Filters";
import "./performance-page.css";

/** Attempts read at a time: the route's most, fewer cards on the phone. */
const PAGE = 200;
const PHONE_PAGE = 20;

const tooWide = (e?: Error) => e instanceof ApiError && e.slug === "range-too-wide";

/** A read with no answer yet: busy, failed or loading. */
function Waiting({ read, what }: { read: Read<unknown>; what: string }) {
  if (read.error) {
    if (tooWide(read.error)) return <ErrorPanel onRetry={read.retry}>Too many jobs in this range for {what}: narrow the dates or pick a process or rule.</ErrorPanel>;
    const busy = read.error instanceof ApiError && read.error.status === 429;
    return (
      <ErrorPanel onRetry={read.retry}>
        {busy ? "Another performance query is still running." : `Could not read ${what}: ${read.error.message}`}
      </ErrorPanel>
    );
  }
  return (
    <>
      {read.busy !== null && (
        <p className="sp-note" role="status">
          Another performance query is running; trying again in {read.busy} s.
        </p>
      )}
      <SkeletonRows rows={3} label="Loading performance…" />
    </>
  );
}

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function CopyLink() {
  const [said, setSaid] = useState("");
  return (
    <>
      <Button
        variant="default"
        leftSection={<Icon name="copy" size="button" />}
        onClick={() =>
          Promise.resolve(navigator.clipboard?.writeText(window.location.href))
            .then(() => setSaid(navigator.clipboard ? "Link copied" : "The link could not be copied"))
            .catch(() => setSaid("The link could not be copied"))
        }
      >
        Copy link
      </Button>
      <span role="status" className="sp-muted">
        {said}
      </span>
    </>
  );
}

/** The attempts beyond the first page, for the same filters and sort. */
function useMore(key: string, first: { items: PerfAttempt[]; next: string | null } | undefined, read: (cursor: string) => Promise<{ items: PerfAttempt[]; next: string | null }>) {
  const [more, setMore] = useState<{ key: string; items: PerfAttempt[]; next: string | null }>();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<{ key: string; message: string } | null>(null);
  const current = useRef(key);
  current.current = key;
  useEffect(() => () => void (current.current = ""), []);
  const mine = more?.key === key ? more : undefined;
  const next = mine ? mine.next : (first?.next ?? null);
  const load = () => {
    if (!next) return;
    setLoading(key);
    setError(null);
    queued(
      () => read(next),
      () => current.current !== key,
    )
      .then((page) => {
        if (current.current === key) setMore({ key, items: [...(mine?.items ?? []), ...page.items], next: page.next });
      })
      .catch((e: Error) => current.current === key && setError({ key, message: e.message }))
      .finally(() => setLoading((l) => (l === key ? null : l)));
  };
  return { rows: [...(first?.items ?? []), ...(mine?.items ?? [])], next, load, loading: loading === key, error: error?.key === key ? error.message : null };
}

export function PerformancePage() {
  const phone = usePhone();
  const navigate = useNavigate();
  const search = performanceSearch(useSearch({ from: "/performance" }) as Record<string, unknown>);
  const set = (patch: Partial<PerfSearch>) => navigate({ to: "/performance", search: performanceSearch({ ...search, ...patch }), replace: true, resetScroll: false });
  const [resets, setResets] = useState(0);
  const reset = () => (setResets((n) => n + 1), set(Object.fromEntries(["range", "since", "until", "pipeline", "pipeline_version", "process", "partition", "environment", "engine", "state", "run_state"].map((k) => [k, undefined]))));

  const tab = search.metric ?? "memory";
  const choice = chosenMetric(tab, search.sub, search.scale ?? "used");
  const metric = choice.metric;
  const period = periodOf(search);
  const sort = search.sort ?? "-ended_at";
  const params = filterParams(search);
  const filters = JSON.stringify(params);
  const limit = String(phone ? PHONE_PAGE : PAGE);

  // asked in this order, one after another (across.ts)
  const facets = useQueued(filters, () => getPerfFacets(params));
  const summary = (group_by: string, metrics: string) => getPerfSummary({ ...params, group_by, metrics, tz: timeZone() });
  const dist = useQueued(`${filters}|${metric}`, () => summary("process", metric));
  const trend = useQueued(`${filters}|${metric}|${period}`, () => summary(`process,${period}`, metric));
  const parts = useQueued(`${filters}|partition`, () => summary("partition", "cpu_eff,mem_eff"));
  const attemptsKey = `${filters}|${sort}|${limit}`;
  const jobs = useQueued(attemptsKey, () => listPerfAttempts({ ...params, sort, limit }));
  const more = useMore(attemptsKey, jobs.data, (cursor) => listPerfAttempts({ ...params, sort, limit, cursor }));

  const [sheet, setSheet] = useState(false);
  const [draft, setDraft] = useState<PerfSearch>(search);
  const opener = useRef<HTMLButtonElement>(null);
  const table = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const pick = (process: string) => {
    setPicked(process);
    set({ process: [process] });
  };
  useEffect(() => {
    // once the filtered jobs are on screen
    if (!picked || search.process?.[0] !== picked || !jobs.data) return;
    setPicked(null);
    table.current?.scrollIntoView?.({ block: "start" });
    table.current?.focus({ preventScroll: true });
  }, [picked, search.process, jobs.data]);

  const totals = dist.data?.totals;
  const { since, until } = windowOf(search);
  const range = `${day(since)} to ${day(until)}, ${timeZone()}`;
  const active = filterCount(search);
  const facetsError = facets.error && (
    <ErrorPanel onRetry={facets.retry}>The filter options could not be read: {facets.error.message}</ErrorPanel>
  );
  const widen = !search.since && search.range !== "90d" && (
    <Button variant="default" onClick={() => set({ range: "90d" })}>
      Last 90 days
    </Button>
  );

  let body;
  if (!dist.data && tooWide(dist.error)) {
    body = (
      <ErrorPanel onRetry={dist.retry}>Too many jobs in this range: narrow the dates or pick a process or rule.</ErrorPanel>
    );
  } else if (dist.data && dist.data.totals.jobs === 0) {
    body = (
      <EmptyState
        icon="chart"
        action={
          <span className="sp-pf-actions">
            {active > 0 && (
              <Button variant="default" onClick={reset}>
                Reset filters
              </Button>
            )}
            {widen}
            {active === 0 && <Link to="/launch">Launch a workflow</Link>}
          </span>
        }
      >
        No finished jobs match these filters between {day(since)} and {day(until)}.
      </EmptyState>
    );
  } else {
    const unmeasured = dist.data && dist.data.groups.every((g) => Object.keys(g.sources).length === 0);
    body = (
      <>
        <MetricControls
          tab={tab}
          shown={[...PERF_TABS]}
          choice={choice}
          onTab={(metric) => set({ metric })}
          onSub={(sub) => set({ sub })}
          onScale={(s) => set({ scale: s === "request" ? "request" : undefined })}
          attempts={search.attempts ?? "last"}
          onAttempts={(a) => set({ attempts: a === "all" ? "all" : undefined })}
        />
        <div role="tabpanel" id={`perf-metric-panel-${tab}`} aria-labelledby={`perf-metric-${tab}`} className="sp-runs">
          {unmeasured && <p className="sp-note">These jobs have no measures: for Snakemake, add a `benchmark:` to the rule, or run on SLURM.</p>}
          {dist.data ? (
            <>
              <DistributionNotes summary={dist.data} byPipeline={!!search.pipeline} />
              <Distribution summary={dist.data} metric={metric} byPipeline={!!search.pipeline} phone={phone} view={search.view ?? "chart"} onView={(v) => set({ view: v === "table" ? v : undefined })} onPick={pick} />
            </>
          ) : (
            <Waiting read={dist} what="the distribution" />
          )}
          {trend.data ? <Trend summary={trend.data} metric={metric} period={period} phone={phone} view={search.trend ?? "chart"} onView={(v) => set({ trend: v === "table" ? v : undefined })} /> : <Waiting read={trend} what="the trend" />}
          {parts.data ? <Partitions summary={parts.data} view={search.eff ?? "chart"} onView={(v) => set({ eff: v === "table" ? v : undefined })} /> : <Waiting read={parts} what="the partitions" />}
          <div ref={table} tabIndex={-1}>
            {jobs.data ? (
              <Jobs rows={more.rows} more={!!more.next} loadingMore={more.loading} moreError={more.error} sort={sort} phone={phone} onSort={(s) => set({ sort: s })} onMore={more.load} />
            ) : (
              <Waiting read={jobs} what="the jobs" />
            )}
          </div>
        </div>
      </>
    );
  }

  return (
    <div className="sp-runs sp-perf sp-perf-page">
      <PageHead section="performance" title="Performance" sub="Jobs across runs. A job is one attempt of a task or rule." secondary={[<CopyLink key="copy" />]} phonePrimary="none" />
      {phone ? (
        <>
          <Button
            ref={opener}
            variant="default"
            fullWidth
            leftSection={<Icon name="sliders" size="button" />}
            aria-haspopup="dialog"
            onClick={() => {
              setDraft(search);
              setSheet(true);
            }}
          >
            Filters{active > 0 ? ` · ${active}` : ""}
          </Button>
          <Sheet opened={sheet} onClose={() => setSheet(false)} title="Filters">
            <div className="sp-perf sp-runs">
              {facetsError}
              <FilterFields key={resets} search={draft} facets={facets.data ?? facets.last} onChange={(patch) => setDraft((d) => performanceSearch({ ...d, ...patch }))} />
              <div className="sp-pf-actions">
                <Button
                  variant="default"
                  onClick={() => {
                    reset();
                    setSheet(false);
                  }}
                >
                  Reset
                </Button>
                <Button
                  onClick={() => {
                    // the draft replaces every filter, the ones it dropped included
                    navigate({ to: "/performance", search: draft, replace: true });
                    setSheet(false);
                  }}
                >
                  Apply
                </Button>
              </div>
            </div>
          </Sheet>
        </>
      ) : (
        <div className="sp-pf-card">
          <FilterFields key={resets} search={search} facets={facets.data ?? facets.last} onChange={set} />
          {facetsError}
        </div>
      )}
      {facets.data?.truncated && <p className="sp-note">The filter lists show the 500 most frequent values.</p>}
      <div className="sp-perf-status">
        <span role="status" aria-live="polite">
          {totals ? `${count(totals.jobs)} ${totals.jobs === 1 ? "job" : "jobs"} in ${count(totals.runs)} ${totals.runs === 1 ? "run" : "runs"}` : ""}
        </span>
        <span>{range}</span>
        {!phone && active > 0 && (
          <Button variant="default" size="xs" onClick={reset}>
            Reset filters
          </Button>
        )}
      </div>
      {body}
    </div>
  );
}
