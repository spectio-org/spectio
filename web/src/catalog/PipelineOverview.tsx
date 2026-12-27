import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { type Results, type Run, listResults } from "../api";
import { Ago } from "../shell/Ago";
import { EmptyState, SkeletonRows } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";
import { size } from "../runs/preview";
import { formatDuration, plural, runWord, shortId, tone } from "../runs/stateWord";
import { reportTitle } from "../runs/ReportViewer";
import { ReportMark, reportKind, reportWord } from "../runs/ResultsCards";
import { Markdown, parseMarkdown } from "./Markdown";
import { historyOf } from "./pipelineData";

// The Overview's cards of board Proposal-Pipeline-H: the run history as a small chart, what the
// last successful run produced, and the README.

/** The durations of the last runs, oldest first, one bar each coloured by its state. The chart is
 * an image with its summary as its name; the list under it gives each run as a link. */
export function RunHistory({ runs, successRate }: { runs: Run[]; successRate: number | null }) {
  const { bars, longest } = useMemo(() => historyOf(runs), [runs]);
  if (bars.length === 0) return null;
  const counts = new Map<string, number>();
  for (const b of bars) counts.set(runWord(b.run.state), (counts.get(runWord(b.run.state)) ?? 0) + 1);
  const legend = [...counts.entries()];
  const summary = `Durations of the last ${plural(bars.length, "run", "runs")}, oldest first: ${legend.map(([w, n]) => `${n} ${w.toLowerCase()}`).join(", ")}${longest ? `; longest ${formatDuration(longest)}` : ""}`;
  return (
    <div className="sp-pl-history">
      <div className="sp-pl-rate">
        <span className="sp-pl-rate-value">{successRate === null ? "—" : `${successRate}%`}</span>
        <span className="sp-muted">{successRate === null ? "no ended run yet" : "of the ended runs succeeded"}</span>
      </div>
      <div className="sp-pl-chart" role="img" aria-label={summary}>
        {bars.map((b) => (
          <span key={b.run.id} className="sp-pl-chart-bar" data-tone={tone(b.run.state)} style={{ blockSize: `${b.height}%` }} />
        ))}
      </div>
      <div className="sp-pl-chart-axis sp-muted" aria-hidden="true">
        <span>
          <Ago iso={bars[0].run.created_at} />
        </span>
        {longest !== null && <span>{`longest ${formatDuration(longest)}`}</span>}
        <span>
          <Ago iso={bars[bars.length - 1].run.created_at} />
        </span>
      </div>
      <ul className="sp-pl-legend" aria-label="Runs by state">
        {legend.map(([word, n]) => (
          <li key={word} data-tone={tone(bars.find((b) => runWord(b.run.state) === word)!.run.state)}>
            <span className="sp-pl-legend-dot" aria-hidden="true" />
            {`${word} ${n}`}
          </li>
        ))}
      </ul>
    </div>
  );
}

type Listing = { state: "loading" } | { state: "ok"; data: Results } | { state: "failed" };

/** What the newest succeeded run wrote: counts, reports and the top-level folders, each a link
 * into that run's results. */
export function Outputs({ runs }: { runs: Run[] }) {
  const last = runs.find((r) => r.state === "succeeded") ?? null;
  const [listing, setListing] = useState<Listing>({ state: "loading" });
  const id = last?.id;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    setListing({ state: "loading" });
    listResults(id, "", controller.signal).then(
      (data) => setListing({ state: "ok", data }),
      () => !controller.signal.aborted && setListing({ state: "failed" }),
    );
    return () => controller.abort();
  }, [id]);
  const title = "What it produces";
  if (!last) {
    return (
      <SectionCard title={title} icon="folder" section="catalog">
        <EmptyState icon="folder">No run of this pipeline has succeeded yet: its outputs show here after one does.</EmptyState>
      </SectionCard>
    );
  }
  const name = last.name ?? shortId(last.id);
  return (
    <SectionCard
      title={title}
      icon="folder"
      section="catalog"
      description={
        <>
          Last success: <Link to="/runs/$id" params={{ id: last.id }} className="sp-pl-lastrun">{name}</Link>
        </>
      }
      actions={
        <Button variant="default" renderRoot={(props) => <Link to="/runs/$id" params={{ id: last.id }} search={{ tab: "results" }} {...props} />}>
          Open its results
        </Button>
      }
    >
      {listing.state === "loading" ? (
        <SkeletonRows rows={2} label="Reading the results…" />
      ) : listing.state === "failed" ? (
        <p className="sp-muted">The results of {name} could not be read.</p>
      ) : (
        <OutputSummary id={last.id} engine={last.workflow.engine} data={listing.data} />
      )}
    </SectionCard>
  );
}

function OutputSummary({ id, engine, data }: { id: string; engine: string | null; data: Results }) {
  const summary = data.summary ?? null;
  const reports = data.reports ?? [];
  const folders = summary?.folders ?? (data.entries ?? []).filter((e) => e.type === "dir").map((e) => ({ name: e.name, files: null, size: null }));
  if (data.exists === false || (!summary?.files && reports.length === 0 && folders.length === 0)) {
    return <p className="sp-muted">That run left no results.</p>;
  }
  return (
    <div className="sp-pl-outputs">
      {summary && (
        <dl className="sp-pl-ofigs">
          <div>
            <dt>Files</dt>
            <dd>{`${summary.files.toLocaleString("en")}${summary.partial ? "+" : ""}`}</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>{size(summary.size)}</dd>
          </div>
          <div>
            <dt>Reports</dt>
            <dd>{reports.length}</dd>
          </div>
        </dl>
      )}
      {reports.length > 0 && (
        <ul className="sp-pl-olist" aria-label="Reports">
          {reports.slice(0, 5).map((r) => (
            <li key={r.path}>
              <Tag tone="neutral" className="sp-pl-okind">
                <ReportMark kind={reportKind(r.path, engine)} size={16} />
                {reportWord(reportKind(r.path, engine))}
              </Tag>
              <Link to="/runs/$id/report" params={{ id }} search={{ path: r.path }}>
                {r.title || reportTitle(r.path)}
              </Link>
              <span className="sp-muted sp-mono">{r.path.includes("/") ? r.path.slice(0, r.path.lastIndexOf("/")) : ""}</span>
            </li>
          ))}
        </ul>
      )}
      {folders.length > 0 && (
        <ul className="sp-pl-olist" aria-label="Top-level folders">
          {folders.slice(0, 8).map((f) => (
            <li key={f.name}>
              <Link to="/runs/$id/results" params={{ id }} search={{ path: f.name.replace(/\/$/, "") }} className="sp-mono">
                {f.name.endsWith("/") ? f.name : `${f.name}/`}
              </Link>
              {f.files !== null && <span className="sp-muted">{`${plural(f.files, "file", "files")} · ${size(f.size ?? 0)}`}</span>}
            </li>
          ))}
        </ul>
      )}
      {summary && summary.types.length > 0 && (
        <ul className="sp-pl-chips" aria-label="File types">
          {summary.types.slice(0, 8).map((t) => (
            <li key={t.type} className="sp-mono">{`${t.type || "no extension"} ${t.files}`}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const README_FOLDED = 6;

/** The README as markdown with no raw HTML; long ones fold after a few blocks behind Show all. */
export function Readme({ text }: { text: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  const [all, setAll] = useState(false);
  if (blocks.length === 0) return null;
  const folds = blocks.length > README_FOLDED;
  return (
    <SectionCard
      title="README"
      icon="catalog"
      section="catalog"
      description="The pipeline's README.md"
      actions={
        folds && (
          <Button variant="default" aria-expanded={all} aria-controls="pl-readme" onClick={() => setAll(!all)}>
            {all ? "Show less" : "Show all"}
          </Button>
        )
      }
    >
      <div id="pl-readme" className="sp-md">
        <Markdown blocks={all ? blocks : blocks.slice(0, README_FOLDED)} />
      </div>
    </SectionCard>
  );
}
