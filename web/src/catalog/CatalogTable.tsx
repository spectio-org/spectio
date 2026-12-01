import "./catalog.css";
import { type ReactNode, useMemo, useRef } from "react";
import type { CatalogItem } from "../api";
import { EngineMark } from "../shell/EngineMark";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ScopeBadge } from "./ScopeBadge";
import { ENGINES, type CatalogRow, defaultsLine, entryLabel, runsWith, searchText, where } from "./entry";

// The catalog as one searchable, sortable table (ui-spec §4.7.1): the Catalog page's default view,
// and the table of the Launch picker's "Browse catalog" dialog. The caller says how the name
// cell acts (a link, a pick button) and what a row's actions are.

type Col = "name" | "engine" | "location" | "defaults" | "profiles" | "scope";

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
}

export function CatalogTable({ label, items, storageKey, nameCell, rowActions, onRowClick, toolbarExtra, emptyLabel, className }: Props) {
  const cell = useRef(nameCell);
  cell.current = nameCell;
  const hasScope = items.some((e) => e.scope);
  const columns = useMemo<AdminTableColumn<CatalogRow, Col>[]>(
    () => [
      {
        key: "name",
        label: "Pipeline",
        alwaysVisible: true,
        sortValue: (e) => entryLabel(e).toLowerCase(),
        render: (e) => (
          <span className="sp-cat-cell">
            {cell.current(e)}
            {e.label && <span className="sp-mono sp-muted">{e.name}</span>}
          </span>
        ),
      },
      {
        key: "engine",
        label: "Engine",
        sortValue: (e) => ENGINES[e.engine],
        render: (e) => (
          <span className="sp-cat-engine">
            <EngineMark engine={e.engine} size={16} named /> {ENGINES[e.engine]}
          </span>
        ),
      },
      {
        key: "location",
        label: "Location",
        sortValue: (e) => e.location,
        render: (e) => <span className="sp-mono sp-cat-location">{where(e)}</span>,
      },
      { key: "defaults", label: "Defaults", sortValue: defaultsLine, render: defaultsLine },
      { key: "profiles", label: "Runs with", defaultVisible: false, sortValue: (e) => runsWith(e), render: (e) => runsWith(e)?.replace(/^runs with /, "") },
      ...(hasScope
        ? [{ key: "scope" as const, label: "Whose", alwaysVisible: true, sortValue: (e: CatalogRow) => e.scope, render: (e: CatalogRow) => e.scope && <ScopeBadge scope={e.scope} alsoShared={e.alsoShared} /> }]
        : []),
    ],
    [hasScope],
  );
  return (
    <AdminTable
      className={className}
      label={label}
      rows={items}
      rowKey={(e) => `${e.scope ?? ""}:${e.name}`}
      rowLabel={(e) => e.name}
      columns={columns}
      storageKey={storageKey}
      defaultSort={{ key: "name" }}
      searchText={searchText}
      searchPlaceholder="Search pipelines"
      emptyLabel={emptyLabel}
      toolbarExtra={toolbarExtra}
      rowActions={rowActions}
      onRowClick={onRowClick}
    />
  );
}
