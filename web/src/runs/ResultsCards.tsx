import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ResultEntry, ResultFolder, ResultReport, ResultTally, Results, RunDetail } from "../api";
import { type IconName, Icon } from "../icons";
import { Ago, ago } from "../shell/Ago";
import { type Tool, ToolMark } from "../shell/EngineMark";
import { CopyButton } from "./CopyMenu";
import { size } from "./preview";

// The Results tab's three visual parts above the explorer (board Proposal-Results-H; api §5 note
// of 2026-11-04, Survey): the header strip (the directory, its figures and its files by type), the
// report cards (MultiQC first and wider, a folder of plain reports as one card that unfolds), and
// one card per output folder. Everything is read from the root listing and its `summary`.

const MULTIQC = "multiqc_report.html";

/** MultiQC's site: its logo's terms ask for a link back where possible (shell/EngineMark.tsx). */
export function MultiqcLink() {
  return (
    <a className="sp-text-link" href="https://multiqc.info" target="_blank" rel="noopener noreferrer">
      multiqc.info
    </a>
  );
}

/** "Send to depictio" waits for #361; no server feature names it yet, so the switch is here. */
const DEPICTIO_PUSH_ENABLED = false;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;

// --- Files by type -------------------------------------------------------------------------

/** The families a type chip names; any other type is its own chip. */
const FAMILIES: [label: string, types: string[]][] = [
  ["html", ["html", "htm"]],
  ["tsv / csv", ["tsv", "csv", "tab", "tsv.gz", "csv.gz"]],
  ["bam / cram", ["bam", "cram", "sam", "bai", "crai", "csi"]],
  ["vcf", ["vcf", "vcf.gz", "bcf", "tbi"]],
  ["fastq", ["fastq", "fq", "fastq.gz", "fq.gz"]],
  ["png / pdf", ["png", "pdf", "svg", "jpg", "jpeg"]],
  ["tiff", ["tif", "tiff"]],
  ["zarr", ["zarr"]],
  ["json / yaml", ["json", "yml", "yaml"]],
  ["text / log", ["txt", "log", "out", "err", "md"]],
];
const FAMILY_OF = new Map(FAMILIES.flatMap(([label, types]) => types.map((t) => [t, label] as const)));

export interface TypeChip {
  label: string;
  files: number;
}

/** The tally's files by family, most first, at most `max`; with `other`, the files left over
 * (types past the server's 12, or past `max`) as one last "other" chip. */
export function typeChips(tally: Pick<ResultTally, "files" | "types">, max: number, other = true): TypeChip[] {
  const counts = new Map<string, number>();
  for (const { type, files } of tally.types) {
    const label = FAMILY_OF.get(type) ?? (type || "no extension");
    counts.set(label, (counts.get(label) ?? 0) + files);
  }
  const chips = [...counts].map(([label, files]) => ({ label, files })).sort((a, b) => b.files - a.files || a.label.localeCompare(b.label));
  const shown = chips.slice(0, max);
  const rest = tally.files - shown.reduce((n, c) => n + c.files, 0);
  return other && rest > 0 ? [...shown, { label: "other", files: rest }] : shown;
}

function TypeChips({ chips, label }: { chips: TypeChip[]; label: string }) {
  return (
    <ul className="sp-type-chips" aria-label={label}>
      {chips.map((c) => (
        <li key={c.label} className="sp-type-chip">
          <b>{c.files.toLocaleString("en")}</b> {c.label}
        </li>
      ))}
    </ul>
  );
}

// --- Header strip --------------------------------------------------------------------------

/** The results directory, Copy, Browse all results (a button to the explorer below, or a link to
 * the results page), Send to depictio, then the figures and the files by type. */
export function ResultsHeader({ run, root, results, onBrowse }: { run: RunDetail; root: string; results: Results | null; onBrowse?: () => void }) {
  const from = run.workflow.engine === "snakemake" ? "Results directory: the launch directory." : "Results directory, from --outdir.";
  const summary = results?.summary ?? null;
  const atLeast = summary?.partial ? "at least " : "";
  return (
    <div className="sp-results-strip">
      <div className="sp-results-path">
        <span className="sp-results-tile" aria-hidden="true">
          <Icon name="folder" />
        </span>
        <span className="sp-mono">{root}</span>
        <CopyButton text={root} label="Copy" name="Copy the results directory" />
        {onBrowse ? (
          <Button variant="light" size="xs" onClick={onBrowse} rightSection={<Icon name="arrowDown" />}>
            Browse all results
          </Button>
        ) : (
          <Button renderRoot={(props) => <Link to="/runs/$id/results" params={{ id: run.id }} {...props} />} variant="light" size="xs" rightSection={<Icon name="arrowRight" />}>
            Browse all results
          </Button>
        )}
        <span className="sp-actions">
          <Button variant="default" size="xs" disabled={!DEPICTIO_PUSH_ENABLED}>
            Send to depictio
          </Button>
          {!DEPICTIO_PUSH_ENABLED && <span className="sp-muted">coming with #361</span>}
        </span>
      </div>
      <span className="sp-muted">{from} Read-only.</span>
      {summary && results?.exists && (
        <>
          <dl className="sp-results-figs">
            <div>
              <dt>Files</dt>
              <dd>
                {atLeast}
                {summary.files.toLocaleString("en")}
              </dd>
            </div>
            <div>
              <dt>Total size</dt>
              <dd>
                {atLeast}
                {size(summary.size)}
              </dd>
            </div>
            <div>
              <dt>Last modified</dt>
              <dd>
                <Ago iso={summary.mtime} />
              </dd>
            </div>
            <div>
              <dt>Reports</dt>
              <dd>{results.reports.length}</dd>
            </div>
          </dl>
          {summary.files > 0 && <TypeChips chips={typeChips(summary, 9)} label="Files by type" />}
          {summary.partial && <p className="sp-muted">Spectio counts the first 10,000 entries of the directory: the figures are a lower bound.</p>}
        </>
      )}
    </div>
  );
}

// --- Reports -------------------------------------------------------------------------------

export type ReportKind = "multiqc" | "nf-report" | "nf-timeline" | "nf-dag" | "snakemake" | "pdf" | "html";

const KINDS: Record<ReportKind, { icon: IconName; word: string; title?: string; tool?: Tool }> = {
  multiqc: { icon: "chart", word: "MultiQC", tool: "multiqc" },
  "nf-report": { icon: "report", word: "Nextflow report", title: "Execution report", tool: "nextflow" },
  "nf-timeline": { icon: "timeline", word: "Nextflow timeline", title: "Execution timeline", tool: "nextflow" },
  "nf-dag": { icon: "dag", word: "Nextflow DAG", title: "Pipeline DAG", tool: "nextflow" },
  snakemake: { icon: "route", word: "Snakemake report", tool: "snakemake" },
  pdf: { icon: "file", word: "PDF" },
  html: { icon: "fileCode", word: "HTML" },
};

/** What a report is, from its name: MultiQC's, one of Nextflow's `pipeline_info` reports, a
 * Snakemake report, or a plain HTML or PDF file. */
export function reportKind(path: string, engine: string | null): ReportKind {
  const name = (path.split("/").pop() ?? path).toLowerCase();
  if (name.endsWith(MULTIQC)) return "multiqc";
  if (name.startsWith("execution_report")) return "nf-report";
  if (name.startsWith("execution_timeline")) return "nf-timeline";
  if (name.startsWith("pipeline_dag")) return "nf-dag";
  if (engine === "snakemake" && name.includes("report")) return "snakemake";
  return name.endsWith(".pdf") ? "pdf" : "html";
}

/** A report kind's word: "MultiQC", "Nextflow timeline", "HTML". */
export const reportWord = (kind: ReportKind): string => KINDS[kind].word;

/** A report's mark: the tool's own (MultiQC, Nextflow, Snakemake), else the kind's line icon;
 * decorative, as the report's name is written beside it. */
export function ReportMark({ kind, size = 20 }: { kind: ReportKind; size?: number }) {
  const { tool, icon } = KINDS[kind];
  return tool ? <ToolMark tool={tool} size={size} /> : <Icon name={icon} size="nav" />;
}

/** The report's mark in its card's tile; a tool's mark sits on a plain tile. */
function ReportTile({ kind }: { kind: ReportKind }) {
  return (
    <span className="sp-report-icon" data-tool={KINDS[kind].tool} aria-hidden="true">
      <ReportMark kind={kind} />
    </span>
  );
}

export type ReportCard = { kind: "one"; report: ResultReport; rkind: ReportKind } | { kind: "group"; group: string; reports: ResultReport[] };

/** One card per report, MultiQC's first; plain reports that share a folder with another plain
 * report (FastQC's) become one card for the folder, where its first one stood. */
export function reportCards(reports: ResultReport[], engine: string | null): ReportCard[] {
  const plain = (r: ResultReport) => ["html", "pdf"].includes(reportKind(r.path, engine));
  const groups = new Map<string, ResultReport[]>();
  for (const r of reports) if (r.group && plain(r)) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
  const cards: ReportCard[] = [];
  const seen = new Set<string>();
  for (const r of reports) {
    const group = r.group && plain(r) ? groups.get(r.group)! : null;
    if (!group || group.length === 1) cards.push({ kind: "one", report: r, rkind: reportKind(r.path, engine) });
    else if (!seen.has(r.group!)) {
      seen.add(r.group!);
      cards.push({ kind: "group", group: r.group!, reports: group });
    }
  }
  return cards.sort((a, b) => Number(b.kind === "one" && b.rkind === "multiqc") - Number(a.kind === "one" && a.rkind === "multiqc"));
}

const folderOf = (path: string) => (path.includes("/") ? `${path.slice(0, path.lastIndexOf("/"))}/` : "results root");
const facts = (bytes: number | null, mtime: string | null) => [bytes !== null ? size(bytes) : null, mtime ? `modified ${ago(mtime)}` : null].filter(Boolean).join(" · ");
const titleOf = (r: ResultReport, rkind: ReportKind) => KINDS[rkind].title ?? r.title;

/** Open (the report viewer) and New tab (the viewer in a new tab), each named for its report. */
function ReportActions({ id, report, title, compact = false }: { id: string; report: ResultReport; title: string; compact?: boolean }) {
  const multiqc = report.path.endsWith(MULTIQC);
  const size_ = compact ? "compact-xs" : "xs";
  return (
    <span className="sp-report-acts">
      <Button renderRoot={(props) => <Link to="/runs/$id/report" params={{ id }} search={{ path: report.path }} {...props} />} variant={compact ? "subtle" : "light"} size={size_} aria-label={multiqc ? "Open the MultiQC report" : `Open the report ${title}`}>
        Open
      </Button>
      <Button
        renderRoot={(props) => <Link to="/runs/$id/report" params={{ id }} search={{ path: report.path }} target="_blank" rel="noopener noreferrer" {...props} />}
        variant={compact ? "subtle" : "default"}
        size={size_}
        aria-label={`Open ${multiqc ? "the MultiQC report" : `the report ${title}`} in a new tab`}
        rightSection={<Icon name="externalLink" />}
      >
        New tab
      </Button>
    </span>
  );
}

function OneReport({ id, report, rkind }: { id: string; report: ResultReport; rkind: ReportKind }) {
  const title = titleOf(report, rkind);
  const line = facts(report.size, report.mtime);
  return (
    <li className="sp-report-card" data-kind={rkind} data-wide={rkind === "multiqc" || undefined}>
      <div className="sp-report-top">
        <ReportTile kind={rkind} />
        <span className="sp-report-name">
          <h3>{title}</h3>
          <span className="sp-mono sp-muted">{folderOf(report.path)}</span>
        </span>
      </div>
      <p className="sp-muted">
        <span className="sp-report-kind">{KINDS[rkind].word}</span> {[KINDS[rkind].title ? report.path.split("/").pop() : null, line].filter(Boolean).join(" · ")}
        {rkind === "multiqc" && (
          <>
            {" · "}
            <MultiqcLink />
          </>
        )}
      </p>
      <ReportActions id={id} report={report} title={title} />
    </li>
  );
}

function GroupReport({ id, group, reports, onFolder }: { id: string; group: string; reports: ResultReport[]; onFolder?: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  const listId = `report-group-${group.replace(/[^\w-]/g, "_")}`;
  const sizes = reports.map((r) => r.size).filter((n): n is number => n !== null);
  const latest = reports.map((r) => r.mtime).filter((t): t is string => !!t).sort().pop() ?? null;
  const line = facts(sizes.length ? sizes.reduce((a, b) => a + b, 0) : null, latest);
  const name = group.split("/").pop() ?? group;
  return (
    <li className="sp-report-card" data-kind="html" data-open={open || undefined}>
      <div className="sp-report-top">
        <span className="sp-report-icon" aria-hidden="true">
          <Icon name="layers" size="nav" />
        </span>
        <span className="sp-report-name">
          <h3>
            {name} · {plural(reports.length, "report")}
          </h3>
          <span className="sp-mono sp-muted">{group}/</span>
        </span>
      </div>
      <p className="sp-muted">
        <span className="sp-report-kind">HTML</span> {line}
      </p>
      <span className="sp-report-acts">
        <Button variant="light" size="xs" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)} rightSection={<Icon name={open ? "chevronDown" : "chevronRight"} />}>
          {open ? "Hide" : "Show"} the {reports.length} reports in {group}/
        </Button>
        {onFolder ? (
          <Button variant="default" size="xs" onClick={() => onFolder(group)}>
            Browse {group}/
          </Button>
        ) : (
          <Button renderRoot={(props) => <Link to="/runs/$id/results" params={{ id }} search={{ path: group }} {...props} />} variant="default" size="xs">
            Browse {group}/
          </Button>
        )}
      </span>
      {open && (
        <ul id={listId} className="sp-report-rows">
          {reports.map((r) => (
            <li key={r.path}>
              <span className="sp-report-row-name">{r.title}</span>
              <span className="sp-muted">{facts(r.size, null)}</span>
              <ReportActions id={id} report={r} title={r.title} compact />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** The reports as cards; `missing` stands in for MultiQC's while an nf-core run has none yet. */
export function ReportGrid({ run, reports, missing, onFolder }: { run: RunDetail; reports: ResultReport[]; missing: string | null; onFolder?: (path: string) => void }) {
  const cards = reportCards(reports, run.workflow.engine);
  if (!cards.length && !missing) return <p className="sp-muted">No HTML report found yet.</p>;
  return (
    <ul className="sp-report-grid">
      {missing && (
        <li className="sp-report-card" data-kind="multiqc" data-wide="" data-missing="">
          <div className="sp-report-top">
            <ReportTile kind="multiqc" />
            <span className="sp-report-name">
              <h3>MultiQC report</h3>
              <span className="sp-muted">{missing}</span>
            </span>
          </div>
        </li>
      )}
      {cards.map((c) =>
        c.kind === "one" ? <OneReport key={c.report.path} id={run.id} report={c.report} rkind={c.rkind} /> : <GroupReport key={c.group} id={run.id} group={c.group} reports={c.reports} onFolder={onFolder} />,
      )}
    </ul>
  );
}

// --- Output folders ------------------------------------------------------------------------

/** One card per folder at the root: counted by the survey when it has them, else the listing's
 * folders with their date only. A card opens its folder in the explorer, or on the results page. */
export function FolderGrid({ id, folders, entries, onFolder }: { id: string; folders: ResultFolder[] | null; entries: ResultEntry[]; onFolder?: (path: string) => void }) {
  const cards: (Partial<ResultFolder> & { name: string; mtime: string | null })[] = folders ?? entries.filter((e) => e.type === "dir").map((e) => ({ name: e.name, mtime: e.mtime }));
  if (!cards.length) return <p className="sp-muted">No folder at the root of the results directory.</p>;
  return (
    <ul className="sp-folder-grid">
      {cards.map((f) => {
        const line = [f.files !== undefined ? plural(f.files, "file") : null, f.size !== undefined ? size(f.size) : null, f.mtime ? `modified ${ago(f.mtime)}` : null].filter(Boolean).join(" · ");
        const body = (
          <>
            <span className="sp-folder-top">
              <span className="sp-results-tile" aria-hidden="true">
                <Icon name="folder" />
              </span>
              <span className="sp-folder-name sp-mono">{f.name}/</span>
            </span>
            {line && <span className="sp-muted">{line}</span>}
            {f.types && f.files ? (
              <span className="sp-type-chips" aria-hidden="true">
                {typeChips({ files: f.files, types: f.types }, 3, false).map((c) => (
                  <span key={c.label} className="sp-type-chip">
                    <b>{c.files.toLocaleString("en")}</b> {c.label}
                  </span>
                ))}
              </span>
            ) : null}
            {f.first && f.first.length > 0 && (
              <span className="sp-folder-first sp-mono" aria-hidden="true">
                {f.first.map((n) => (
                  <span key={n}>{n}</span>
                ))}
              </span>
            )}
          </>
        );
        const name = `Browse ${f.name}/${line ? `, ${line}` : ""}`;
        return (
          <li key={f.name}>
            {onFolder ? (
              <button type="button" className="sp-folder-card" aria-label={name} onClick={() => onFolder(f.name)}>
                {body}
              </button>
            ) : (
              <Link className="sp-folder-card" to="/runs/$id/results" params={{ id }} search={{ path: f.name }} aria-label={name}>
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
