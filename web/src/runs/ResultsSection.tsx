import { useEffect, useState } from "react";
import type { ApiError, Provenance, ProvenanceSample, Results, RunDetail } from "../api";
import { getProvenance, listResults } from "../api";
import { FoldSection } from "../shell/FoldSection";
import { CopyButton } from "./CopyMenu";
import { Disclosure } from "./Disclosure";
import { FolderGrid, ReportGrid, ResultsHeader } from "./ResultsCards";
import { type ExplorerTarget, ResultsExplorer } from "./ResultsExplorer";

// The run's Results tab, and the Summary's "Results and reports" before a run has succeeded (P1
// Task 32 part two; ui-spec §4.4 run tools note; board Proposal-Results-H): a header strip (the
// results directory with Copy, Browse all results, Send to depictio, its figures and files by
// type), then the reports as cards, MultiQC first, the output folders as cards, the provenance,
// and in the tab the explorer. Read from `GET /runs/{id}/results` when the run changes state.

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const MULTIQC = "multiqc_report.html";

/** Where MultiQC's report stands while none is found: only for an nf-core pipeline, which writes
 * one at its end (ui-spec §4.4 run tools note). */
function multiqcMissing(run: RunDetail): string | null {
  if (!run.workflow.name?.startsWith("nf-core/")) return null;
  if (run.state === "failed") return "No MultiQC report: the run failed before it";
  if (run.state === "queued" || run.state === "running") return "written at the end of the run";
  return null;
}

/** "120 B", "2.4 KiB", "3.1 MiB". */
function fileSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${(n / 1024 / 1024).toFixed(1)} MiB`;
}

/** One sample's provenance: a compact row, and its manifest outputs behind a button. */
function ProvenanceRow({ s }: { s: ProvenanceSample }) {
  const [open, setOpen] = useState(false);
  const last = s.last_invocation;
  const listId = `prov-${s.sample}`;
  const pipeline = [last?.pipeline.version, last?.pipeline.commit?.slice(0, 7)].filter(Boolean).join(" ");
  return (
    <li className="sp-prov-row">
      <span className="sp-results-what">
        <span>{s.sample}</span>
        <span className="sp-muted">
          {pipeline || "pipeline not recorded"} · {s.invocations} {s.invocations === 1 ? "invocation" : "invocations"}
          {last?.status ? ` · ${last.status}` : ""}
        </span>
        {last?.container.image && (
          <span className="sp-muted sp-mono">
            {last.container.image}
            {last.container.digest && (
              <>
                {" "}
                {last.container.digest}{" "}
                <CopyButton text={last.container.digest} label="Copy digest" name={`Copy the container digest of ${s.sample}`} />
              </>
            )}
          </span>
        )}
        {s.outputs.length > 0 && (
          <button type="button" className="sp-prov-toggle" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)}>
            {open ? "Hide" : "Show"} {s.outputs.length} {s.outputs.length === 1 ? "output" : "outputs"} of {s.sample}
          </button>
        )}
        {open && (
          <ul id={listId} className="sp-results-list">
            {s.outputs.map((o) => (
              <li key={o.path}>
                <span className="sp-mono">{o.path}</span>
                <span className="sp-muted">
                  {o.role ?? "no role"}
                  {o.size !== null && ` · ${fileSize(o.size)}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </span>
    </li>
  );
}

/** The pipeline provenance of the run's results; nothing when none is written or the read fails. */
function ProvenanceBlock({ provenance }: { provenance: Provenance }) {
  return (
    <>
      <ul className="sp-results-list">
        {provenance.samples.map((s) => (
          <ProvenanceRow key={s.sample} s={s} />
        ))}
      </ul>
      {provenance.warnings?.map((w) => (
        <p key={w} className="sp-muted">
          {w}
        </p>
      ))}
    </>
  );
}

/** The reports, the output folders, the provenance and (in the Results tab) the explorer, each a
 * card that folds; nothing until the directory exists. */
function Parts({ run, results, provenance, explorer, target, onFolder }: { run: RunDetail; results: Results; provenance: Provenance | null; explorer: boolean; target: ExplorerTarget; onFolder?: (path: string) => void }) {
  const multiqc = results.reports.some((r) => r.path.endsWith(MULTIQC));
  const missing = multiqc ? null : multiqcMissing(run);
  const folders = results.summary?.folders ?? null;
  const nFolders = folders?.length ?? results.entries.filter((e) => e.type === "dir").length;
  return (
    <>
      <FoldSection id="results-reports" screen="run" icon="chart" title="Reports" summary={plural(results.reports.length, "report")} card>
        <div className="sp-results-part">
          <ReportGrid run={run} reports={results.reports} missing={missing} onFolder={onFolder} />
          {multiqc && <p className="sp-muted">Plots need Download</p>}
          <Disclosure label="About the report viewer">
            <p className="sp-muted">
              Reports open in Spectio's sandboxed report viewer, where they cannot reach Spectio.
              {multiqc &&
                " MultiQC's scripts stop there: its tables show, its plots and toolbox do not. To see all of a report you trust, use Download in the viewer: the report then runs outside Spectio's sandbox."}
            </p>
          </Disclosure>
        </div>
      </FoldSection>
      <FoldSection id="results-folders" screen="run" icon="folder" title="Output folders" summary={plural(nFolders, "folder")} card>
        <FolderGrid id={run.id} folders={folders} entries={results.entries} onFolder={onFolder} />
      </FoldSection>
      {provenance && provenance.samples.length > 0 && (
        <FoldSection id="results-provenance" screen="run" icon="dna" title="Provenance" summary={plural(provenance.samples.length, "sample")} card>
          <ProvenanceBlock provenance={provenance} />
        </FoldSection>
      )}
      {explorer && (
        <FoldSection id="results-browse" screen="run" icon="search" title="Browse all results" reveal={target.n ? `go-${target.n}` : false} card>
          <ResultsExplorer id={run.id} root={results} target={target} />
        </FoldSection>
      )}
    </>
  );
}

/** "Results and reports": the header strip and the parts below it. In the Results tab
 * (`explorer`), Browse all results and the folder cards open the explorer at the end of the tab;
 * in the Summary they link to the results page. */
export function ResultsSection({ run, explorer = false }: { run: RunDetail; explorer?: boolean }) {
  const [results, setResults] = useState<Results | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [provenance, setProvenance] = useState<Provenance | null>(null);
  const [target, setTarget] = useState<ExplorerTarget>({ path: "", n: 0 });
  const root = run.results_dir;
  useEffect(() => {
    if (!root) return;
    const controller = new AbortController();
    listResults(run.id, "", controller.signal)
      .then((found) => {
        setResults(found);
        setError(null);
      })
      .catch((e: ApiError) => controller.signal.aborted || setError(e.message));
    // provenance is optional: a 404 or any error shows nothing
    getProvenance(run.id, controller.signal)
      .then((found) => setProvenance(Array.isArray(found.samples) ? found : null))
      .catch(() => setProvenance(null));
    return () => controller.abort();
  }, [run.id, root, run.state]);
  // a jump to the explorer: once its section is open, it scrolls into view and its head takes focus
  useEffect(() => {
    if (!target.n) return;
    const timer = setTimeout(() => {
      const section = document.getElementById("results-browse-title")?.closest("section");
      section?.scrollIntoView?.({ block: "start", behavior: "smooth" });
      section?.querySelector<HTMLButtonElement>(".sp-fold-btn")?.focus({ preventScroll: true });
    });
    return () => clearTimeout(timer);
  }, [target.n]);
  const browse = explorer ? (path = "") => setTarget((t) => ({ path, n: t.n + 1 })) : undefined;

  return (
    <div className="sp-results-tab">
      <FoldSection id="results" screen="run" icon="folder" title="Results and reports" card>
        {!root && run.target?.kind === "module" ? (
          // a module run publishes nothing (spike-module-run-2026-11-10, finding 4; ui-spec §4.15)
          <p className="sp-muted">
            This module run publishes no results directory: its outputs are in the task's work directory (Tasks tab, then the
            task's files).
          </p>
        ) : !root ? (
          <p className="sp-muted">
            No results directory to show: the run sets no outdir, or one Spectio does not show (one that holds the runs or your home
            directory, a hidden or engine folder, or a path with ..).
          </p>
        ) : (
          <div className="sp-results">
            <ResultsHeader run={run} root={root} results={results} onBrowse={browse && (() => browse())} />
            {error ? (
              <p role="alert">The results could not be read: {error}</p>
            ) : !results ? (
              <p className="sp-muted">Loading the results…</p>
            ) : (
              !results.exists && (
                <div className="sp-results-state">
                  <strong>The results directory does not exist yet</strong>
                  <span className="sp-muted">The pipeline creates it when its first results are published. Spectio checks again when the run changes state.</span>
                </div>
              )
            )}
          </div>
        )}
      </FoldSection>
      {root && results?.exists && !error && <Parts run={run} results={results} provenance={provenance} explorer={explorer} target={target} onFolder={browse} />}
    </div>
  );
}
