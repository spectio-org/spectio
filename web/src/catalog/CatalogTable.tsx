import "./catalog.css";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useMemo, useRef } from "react";
import type { CatalogItem, Run } from "../api";
import { Icon, type IconName } from "../icons";
import { Ago } from "../shell/Ago";
import { EngineMark, markFor } from "../shell/EngineMark";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { Tag } from "../shell/ui";
import { runWord, tone } from "../runs/stateWord";
import { ScopeBadge } from "./ScopeBadge";
import { ENGINES, SCOPES, type CatalogRow, type SourceKind, defaultsLine, entryLabel, lastRunOf, runsWith, searchText, sourceOf } from "./entry";

// The Launchpad as one searchable, sortable table (ui-spec §4.7.1): the Launchpad's pipelines, and the
// table of the Launch picker (step 1). One font; monospace only for the source and
// the version. Its columns read in the order of a Launch again card: name, version, source, last run. The caller says how the name cell acts (a link, a pick button) and what a row's
// actions are. `runs` adds the Last run column.

type Col = "name" | "source" | "version" | "scope" | "last" | "engine" | "defaults" | "profiles";

const SOURCE_ICONS: Record<Exclude<SourceKind, "nf-core">, IconName> = { github: "github", git: "gitBranch", path: "folder" };

/** Where the pipeline lives: the nf-core mark, a GitHub or Git icon, or a folder, then the short location. */
export function Source({ location }: { location: string }) {
  const { kind, short } = sourceOf(location);
  const mark = kind === "nf-core" ? markFor("nextflow", short) : null;
  return (
    <span className="sp-lp-source">
      {mark ? <img className="sp-engine-mark" src={mark.src} width={16} height={16} alt="" /> : <Icon name={SOURCE_ICONS[kind as Exclude<SourceKind, "nf-core">]} />}
      <span className="sp-mono" title={location}>{short}</span>
    </span>
  );
}

/** An empty cell: a dash, and the reason for a screen reader. */
const None = ({ children }: { children: string }) => (
  <span className="sp-muted">
    <span aria-hidden="true">—</span>
    <span className="sp-sr">{children}</span>
  </span>
);

/** The pinned revision as a version Tag; a local path has none. */
export const Version = ({ revision }: { revision: string | null }) =>
  revision ? (
    <Tag icon="tag" className="sp-mono">
      {revision}
    </Tag>
  ) : (
    <None>No version</None>
  );

/** A state's coloured dot, never alone: the word is read by screen readers. */
export const StateDot = ({ state }: { state: Run["state"] }) => (
  <>
    <span className="sp-lp-dot" data-tone={tone(state)} aria-hidden="true" />
    <span className="sp-sr">{runWord(state)}, </span>
  </>
);

interface Props {
  label: string;
  items: CatalogRow[];
  storageKey: string;
  /** The first cell: the entry's name as a link or a button. */
  nameCell: (entry: CatalogItem) => ReactNode;
  rowActions?: (entry: CatalogItem) => ReactNode;
  onRowClick?: (entry: CatalogItem) => void;
  toolbarExtra?: ReactNode;
  emptyLabel?: string;
  className?: string;
  /** The server's recent runs, newest first (null while they load or cannot be read): given, the table has a Last run column. */
  runs?: Run[] | null;
  /** Marks the row that is chosen (the Launch picker's). */
  isActive?: (entry: CatalogItem) => boolean;
  /** The column filters are shown at first (the Launch picker's). */
  filtersOpen?: boolean;
}

export function CatalogTable({ label, items, storageKey, nameCell, rowActions, onRowClick, toolbarExtra, emptyLabel, className, runs, isActive, filtersOpen }: Props) {
  const cell = useRef(nameCell);
  cell.current = nameCell;
  const hasScope = items.some((e) => e.scope);
  const withRuns = runs !== undefined;
  const columns = useMemo<AdminTableColumn<CatalogRow, Col>[]>(
    () => [
      {
        key: "name",
        label: "Pipeline",
        alwaysVisible: true,
        sortValue: (e) => entryLabel(e).toLowerCase(),
        filter: "text",
        filterValue: entryLabel,
        render: (e) => (
          <span className="sp-lp-name">
            <span className="sp-lp-mark">
              <EngineMark engine={e.engine} size={22} />
            </span>
            <span className="sp-lp-name-text">
              {cell.current(e)}
              {/* the phone shows one column: where it is and its version go under the name */}
              <span className="sp-lp-meta sp-mono">{[sourceOf(e.location).short, e.revision].filter(Boolean).join(" @ ")}</span>
            </span>
          </span>
        ),
      },
      { key: "version", label: "Version", sortValue: (e) => e.revision, filter: "select", filterValue: (e) => (e.revision ? "with" : "without"), filterLabel: (v) => (v === "with" ? "Versioned" : "No version"), render: (e) => <Version revision={e.revision} /> },
      { key: "source", label: "Source", sortValue: (e) => e.location, filter: "text", filterValue: (e) => e.location, render: (e) => <Source location={e.location} /> },
      ...(hasScope
        ? [{ key: "scope" as const, label: "Whose", alwaysVisible: true, sortValue: (e: CatalogRow) => e.scope, filter: "select" as const, filterLabel: (v: string) => SCOPES[v as keyof typeof SCOPES], render: (e: CatalogRow) => e.scope && <ScopeBadge scope={e.scope} alsoShared={e.alsoShared} /> }]
        : []),
      ...(withRuns
        ? [
            {
              key: "last" as const,
              label: "Last run",
              sortValue: (e: CatalogRow) => {
                const at = lastRunOf(e, runs ?? null)?.created_at;
                return at ? Date.parse(at) : null;
              },
              render: (e: CatalogRow) => {
                const run = lastRunOf(e, runs ?? null);
                return run ? (
                  <Link to="/runs/$id" params={{ id: run.id }} className="sp-lp-last">
                    <StateDot state={run.state} />
                    <Ago iso={run.created_at} />
                  </Link>
                ) : (
                  <None>{runs ? "Not run yet" : "Runs not read"}</None>
                );
              },
            },
          ]
        : []),
      { key: "engine", label: "Engine", defaultVisible: false, sortValue: (e) => ENGINES[e.engine], filter: "select", filterValue: (e) => e.engine, filterLabel: (v) => ENGINES[v as keyof typeof ENGINES], render: (e) => ENGINES[e.engine] },
      { key: "defaults", label: "Defaults", defaultVisible: false, sortValue: defaultsLine, render: defaultsLine },
      { key: "profiles", label: "Runs with", defaultVisible: false, sortValue: (e) => runsWith(e), render: (e) => runsWith(e)?.replace(/^runs with /, "") },
    ],
    [hasScope, withRuns, runs],
  );
  return (
    <AdminTable
      className={className ? `sp-atable-panel sp-lp-table ${className}` : "sp-atable-panel sp-lp-table"}
      label={label}
      rows={items}
      rowKey={(e) => `${e.scope ?? ""}:${e.name}`}
      rowLabel={entryLabel}
      columns={columns}
      storageKey={storageKey}
      defaultSort={{ key: "name" }}
      searchText={searchText}
      searchPlaceholder="Search pipelines"
      emptyLabel={emptyLabel}
      toolbarExtra={toolbarExtra}
      rowActions={rowActions}
      onRowClick={onRowClick}
      isActive={isActive}
      filtersOpen={filtersOpen}
    />
  );
}
