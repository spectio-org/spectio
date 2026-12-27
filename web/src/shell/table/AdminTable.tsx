// Adapted from depictio depictio/viewer/src/admin/AdminTable.tsx (MIT, same author)
import "./table.css";
import { ActionIcon, Button, Checkbox, Table, TextInput } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { Fragment, type MouseEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Icon, type IconName } from "../../icons";
import { usePhone } from "../layout";
import { Toolbar } from "../Toolbar";
import { ColumnFilterField, FilterToggle, matchesFilter } from "./ColumnFilters";
import { SortHeader, type SortDir } from "./SortHeader";
import { TableDisplayMenu, type TableDensity } from "./TableDisplayMenu";
import { type ColumnDef, useTableColumns } from "./useTableColumns";

/** One density for all admin tables. */
const DENSITY_STORAGE_KEY = "spectio.admin.tableDensity.v1";
const DEFAULT_DENSITY: TableDensity = "cozy";

function loadDensity(): TableDensity {
  try {
    return window.localStorage.getItem(DENSITY_STORAGE_KEY) === "compact" ? "compact" : DEFAULT_DENSITY;
  } catch {
    return DEFAULT_DENSITY;
  }
}

/** Compact cells are clipped to one line: hovering a clipped one shows its full text. */
function titleIfClipped(e: MouseEvent<HTMLElement>) {
  const el = e.currentTarget;
  if (el.scrollWidth > el.clientWidth + 1) {
    const text = (el.innerText || el.textContent || "").replace(/\s*\n+\s*/g, ", ").trim();
    if (text) el.title = text;
  } else if (el.title) {
    el.removeAttribute("title");
  }
}

/** One column of an admin table: the picker metadata plus how to sort and draw it. */
export interface AdminTableColumn<T, K extends string> extends ColumnDef<K> {
  /** Value the column sorts by (dates as epoch ms); null or undefined sort last. Omit: not sortable. */
  sortValue?: (row: T) => string | number | null | undefined;
  /** Numbers read right-aligned, in tabular figures; the header follows. */
  align?: "right";
  /** A pictogram before the header's text (CPUs, memory…). */
  icon?: IconName;
  /** A filter in the column's filter row: a search inside the column ("text"), or a choice among the
   * values the rows have ("select"). Both match on `filterValue`, else on the sort value. */
  filter?: "text" | "select";
  filterValue?: (row: T) => string | null | undefined;
  /** The label of a "select" filter's value, when it is not the value itself. */
  filterLabel?: (value: string) => string;
  render: (row: T) => ReactNode;
}

/** Optional multi-select with a bulk-action bar. */
export interface AdminTableSelection<T> {
  getId: (row: T) => string;
  /** Rows for which this returns false get a disabled checkbox. Default: all selectable. */
  isSelectable?: (row: T) => boolean;
  /** Bulk actions, drawn in the bar that shows while at least one row is selected. */
  actions: (selected: T[], clear: () => void) => ReactNode;
}

export interface AdminTableProps<T, K extends string> {
  /** The table's accessible name (its caption). */
  label: string;
  rows: T[];
  rowKey: (row: T) => string;
  /** Names a row in its controls: "Select alice@embl.de", "Show details of alice@embl.de". */
  rowLabel: (row: T) => string;
  /** Must be referentially stable (a module constant or useMemo). The first column heads each row. */
  columns: AdminTableColumn<T, K>[];
  /** localStorage key of the visible columns, e.g. "spectio.admin.users.columns.v1". */
  storageKey: string;
  defaultSort: { key: K; dir?: SortDir };
  /** Everything a row can be found by; matched case-insensitively. */
  searchText: (row: T) => string;
  searchPlaceholder: string;
  /** The expandable body under a row; without it the rows do not expand. */
  renderDetail?: (row: T) => ReactNode;
  /** The row open at first (a link that names one), and the report of each open or close. */
  initialOpen?: string | null;
  onToggleRow?: (key: string, open: boolean) => void;
  /** The phone draws each row as a card: no header, no selection, and an expandable row's actions are
   * those of its open card. */
  cards?: boolean;
  /** Extra toolbar content, before the display menu (an "Invite user" button). */
  toolbarExtra?: ReactNode;
  /** Per-row actions in a narrow last column outside the column picker. */
  rowActions?: (row: T) => ReactNode;
  /** Clicking a row (not a control inside it) calls this: a table that picks one row. */
  onRowClick?: (row: T) => void;
  /** Extra class on the table's root, for a table in a dialog or a narrow place. */
  className?: string;
  selection?: AdminTableSelection<T>;
  /** Shown when there is no row at all. */
  emptyLabel?: string;
  /** A table that sits inside a panel (a master list, a members list): no display menu, no minimum width,
   * no surface of its own. */
  embedded?: boolean;
  /** Marks the row that is open elsewhere (a master list's selection). */
  isActive?: (row: T) => boolean;
  /** Controlled search text: with `onQueryChange`, the caller keeps it (a card view of the same rows shares it). */
  query?: string;
  onQueryChange?: (query: string) => void;
  /** Leaves out the count at the toolbar's end, for a page that shows it elsewhere. */
  hideCount?: boolean;
  /** Draws no surface of its own: the table sits in a panel but keeps its display menu. */
  bare?: boolean;
  /** No toolbar (search, display menu): a short table inside a card, with the kit's header. */
  hideToolbar?: boolean;
  /** The column filters (a funnel in the toolbar shows or hides their row); true: shown at first. */
  filtersOpen?: boolean;
}

function compareValues(a: string | number | null | undefined, b: string | number | null | undefined, dir: SortDir): number {
  const aNull = a === null || a === undefined || a === "" || (typeof a === "number" && Number.isNaN(a));
  const bNull = b === null || b === undefined || b === "" || (typeof b === "number" && Number.isNaN(b));
  // nulls last whatever the direction, so empty cells do not hop to the top on desc
  if (aNull && bNull) return 0;
  if (aNull) return 1;
  if (bNull) return -1;
  const mul = dir === "asc" ? 1 : -1;
  if (typeof a === "number" && typeof b === "number") return mul * (a - b);
  return mul * String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

/** Interactive controls inside a row keep their own click: they must not toggle the detail. */
function isInteractive(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('a, button, input, select, textarea, [role="button"], [role="menuitem"], label') !== null;
}

/** A searchable, sortable table with a column and density menu, optional row selection with a bulk
 * bar, and an optional expandable detail row; the one table of the admin pages. */
export function AdminTable<T, K extends string>({
  label,
  rows,
  rowKey,
  rowLabel,
  columns,
  storageKey,
  defaultSort,
  searchText,
  searchPlaceholder,
  renderDetail,
  toolbarExtra,
  rowActions,
  onRowClick,
  className,
  selection,
  emptyLabel = "Nothing here yet",
  embedded,
  isActive,
  query,
  onQueryChange,
  hideCount,
  bare,
  hideToolbar,
  filtersOpen,
  initialOpen,
  onToggleRow,
  cards,
}: AdminTableProps<T, K>) {
  const asCards = usePhone() && !!cards;
  const columnState = useTableColumns<K>(storageKey, columns);
  const { isVisible } = columnState;
  // `columnState.visibleColumns` carries the picker metadata only; keep the full column
  const visibleColumns = useMemo(() => columns.filter((c) => isVisible(c.key)), [columns, isVisible]);

  const [density, setDensityState] = useState<TableDensity>(loadDensity);
  const setDensity = useCallback((d: TableDensity) => {
    setDensityState(d);
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, d);
    } catch {
      // storage blocked: the choice does not persist
    }
  }, []);
  const compact = density === "compact";

  const [ownSearch, setOwnSearch] = useState("");
  const search = query ?? ownSearch;
  const setSearch = onQueryChange ?? setOwnSearch;
  const [debouncedSearch] = useDebouncedValue(search, 200);
  const [sortKey, setSortKey] = useState<K>(defaultSort.key);
  const [sortDir, setSortDir] = useState<SortDir>(defaultSort.dir ?? "asc");
  // per-column filters: only a visible column's filter applies, and its control shows in the filter row
  const filterable = useMemo(() => columns.filter((c) => c.filter), [columns]);
  const [filtersShown, setFiltersShown] = useState(!!filtersOpen);
  const [filters, setFilters] = useState<Partial<Record<K, string>>>({});
  const valueOf = useCallback((col: AdminTableColumn<T, K>, row: T) => String(col.filterValue?.(row) ?? col.sortValue?.(row) ?? ""), []);
  const activeFilters = useMemo(() => filterable.filter((c) => isVisible(c.key) && (filters[c.key] ?? "") !== ""), [filterable, filters, isVisible]);
  const setFilter = (key: K, value: string) => setFilters((prev) => ({ ...prev, [key]: value }));
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(initialOpen ? [initialOpen] : []));
  // the details toggle, the selection box, the visible columns and the actions
  const totalColumns = visibleColumns.length + (renderDetail ? 1 : 0) + (selection ? 1 : 0) + (rowActions ? 1 : 0);

  // a hidden column cannot stay the sort key: fall back to the default
  const activeKey = isVisible(sortKey) ? sortKey : defaultSort.key;
  const activeDir = isVisible(sortKey) ? sortDir : (defaultSort.dir ?? "asc");

  const toggleSort = (key: K) => {
    if (key === activeKey) {
      setSortDir(activeDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };
  const toggleRow = (key: string) => {
    onToggleRow?.(key, !expanded.has(key));
    setExpanded((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const shown = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    const searched = q ? rows.filter((r) => searchText(r).toLowerCase().includes(q)) : rows;
    const filtered = activeFilters.length
      ? searched.filter((r) =>
          activeFilters.every((c) => matchesFilter(c.filter!, valueOf(c, r), filters[c.key] ?? "")),
        )
      : searched;
    const value = columns.find((c) => c.key === activeKey)?.sortValue;
    if (!value) return filtered;
    return [...filtered].sort((a, b) => compareValues(value(a), value(b), activeDir));
  }, [rows, debouncedSearch, searchText, columns, activeKey, activeDir, activeFilters, filters, valueOf]);

  // selected ids, pruned so they only hold rows currently shown (a reload or a new search drops the others)
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const selectableRows = useMemo(() => (selection ? shown.filter((r) => selection.isSelectable?.(r) ?? true) : []), [shown, selection]);
  useEffect(() => {
    setSelected((prev) => {
      if (prev.size === 0 || !selection) return prev;
      const ids = new Set(selectableRows.map((r) => selection.getId(r)));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [selectableRows, selection]);

  const selectedRows = useMemo(() => (selection ? selectableRows.filter((r) => selected.has(selection.getId(r))) : []), [selectableRows, selected, selection]);
  const allSelected = selectableRows.length > 0 && selectedRows.length === selectableRows.length;
  const clearSelection = () => setSelected(new Set());
  const toggleAll = () => selection && setSelected(allSelected ? new Set() : new Set(selectableRows.map((r) => selection.getId(r))));
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className={["sp-atable", embedded && "sp-atable-embedded", bare && "sp-atable-bare", asCards && "sp-atable-cards", className].filter(Boolean).join(" ")} data-density={density}>
      {!hideToolbar && <Toolbar
        label={`${label}: search and display`}
        search={
          <TextInput
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            leftSection={<Icon name="search" />}
            rightSectionPointerEvents="all"
            rightSection={
              search ? (
                <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => setSearch("")} aria-label="Clear search">
                  <Icon name="cross" />
                </ActionIcon>
              ) : null
            }
          />
        }
        caption={hideCount ? undefined : <span aria-live="polite">{shown.length === rows.length ? `${rows.length}` : `${shown.length} of ${rows.length}`}</span>}
        actions={
          <>
            {toolbarExtra}
            {filterable.length > 0 && <FilterToggle shown={filtersShown} active={activeFilters.length > 0} onToggle={() => setFiltersShown((v) => !v)} />}
            {!embedded && !asCards && <TableDisplayMenu columns={columnState} density={density} defaultDensity={DEFAULT_DENSITY} onDensityChange={setDensity} />}
          </>
        }
      />}
      {selection && selectedRows.length > 0 && (
        <div className="sp-atable-bulk" role="group" aria-label="Selected rows">
          <span>{selectedRows.length} selected</span>
          <div className="sp-atable-bulk-actions">
            {selection.actions(selectedRows, clearSelection)}
            <Button variant="default" size="xs" onClick={clearSelection}>
              Clear
            </Button>
          </div>
        </div>
      )}
      <div className="sp-atable-frame">
        <Table verticalSpacing={compact ? 4 : "sm"} highlightOnHover miw={embedded || asCards ? 0 : bare ? visibleColumns.length * 100 : Math.max(600, visibleColumns.length * 150)}>
          <Table.Caption className="sp-sr">{label}</Table.Caption>
          <Table.Thead>
            <Table.Tr>
              {selection && (
                <Table.Th className="sp-atable-fixed">
                  <Checkbox
                    checked={allSelected}
                    indeterminate={selectedRows.length > 0 && !allSelected}
                    disabled={selectableRows.length === 0}
                    onChange={toggleAll}
                    aria-label="Select all"
                  />
                </Table.Th>
              )}
              {renderDetail && <Table.Th className="sp-atable-fixed" aria-label="Details" />}
              {visibleColumns.map((col) => (
                <Table.Th key={col.key} data-col={col.key} data-align={col.align} aria-sort={col.sortValue ? (activeKey === col.key ? (activeDir === "asc" ? "ascending" : "descending") : "none") : undefined}>
                  {col.sortValue ? <SortHeader label={col.label} icon={col.icon} active={activeKey === col.key} dir={activeDir} onClick={() => toggleSort(col.key)} /> : col.label}
                </Table.Th>
              ))}
              {rowActions && <Table.Th className="sp-atable-actions" aria-label="Actions" />}
            </Table.Tr>
            {filtersShown && filterable.length > 0 && (
              <Table.Tr className="sp-atable-filterrow">
                {selection && <Table.Td className="sp-atable-fixed" />}
                {renderDetail && <Table.Td className="sp-atable-fixed" />}
                {visibleColumns.map((col) => (
                  <Table.Td key={col.key} data-col={col.key}>
                    {col.filter && (
                      <ColumnFilterField
                        column={col.label}
                        kind={col.filter}
                        value={filters[col.key] ?? ""}
                        onChange={(value) => setFilter(col.key, value)}
                        options={
                          col.filter === "select"
                            ? [...new Set(rows.map((r) => valueOf(col, r)).filter(Boolean))].sort().map((v) => ({ value: v, label: col.filterLabel?.(v) ?? v }))
                            : undefined
                        }
                      />
                    )}
                  </Table.Td>
                ))}
                {rowActions && <Table.Td className="sp-atable-actions" />}
              </Table.Tr>
            )}
          </Table.Thead>
          <Table.Tbody>
            {shown.length === 0 && (
              <Table.Tr>
                <Table.Td colSpan={totalColumns} className="sp-atable-empty">
                  {rows.length === 0 ? emptyLabel : "No match"}
                </Table.Td>
              </Table.Tr>
            )}
            {shown.map((row) => {
              const key = rowKey(row);
              const name = rowLabel(row);
              const open = expanded.has(key);
              const selectable = selection?.isSelectable?.(row) ?? true;
              return (
                <Fragment key={key}>
                  <Table.Tr
                    data-open={open || undefined}
                    data-expandable={renderDetail ? true : undefined}
                    data-clickable={onRowClick ? true : undefined}
                    data-active={isActive?.(row) || undefined}
                    onClick={
                      onRowClick
                        ? (e) => !isInteractive(e.target) && onRowClick(row)
                        : renderDetail
                          ? (e) => !isInteractive(e.target) && toggleRow(key)
                          : undefined
                    }
                  >
                    {selection && (
                      <Table.Td className="sp-atable-fixed sp-atable-check">
                        <Checkbox checked={selectable && selected.has(selection.getId(row))} disabled={!selectable} onChange={() => toggleOne(selection.getId(row))} aria-label={`Select ${name}`} />
                      </Table.Td>
                    )}
                    {renderDetail && (
                      <Table.Td className="sp-atable-fixed">
                        <ActionIcon variant="subtle" color="gray" size="sm" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} details of ${name}`} onClick={() => toggleRow(key)}>
                          <Icon name={open ? "chevronDown" : "chevronRight"} />
                        </ActionIcon>
                      </Table.Td>
                    )}
                    {visibleColumns.map((col, i) => {
                      const cell = { "data-col": col.key, "data-align": col.align, "data-primary": i === 0 || undefined, onMouseEnter: compact ? titleIfClipped : undefined };
                      return i === 0 ? (
                        <Table.Th key={col.key} scope="row" {...cell}>
                          {col.render(row)}
                        </Table.Th>
                      ) : (
                        <Table.Td key={col.key} {...cell}>{col.render(row)}</Table.Td>
                      );
                    })}
                    {rowActions && <Table.Td className="sp-atable-actions">{rowActions(row)}</Table.Td>}
                  </Table.Tr>
                  {open && renderDetail && (
                    <Table.Tr className="sp-atable-detail">
                      <Table.Td colSpan={totalColumns}>{renderDetail(row)}</Table.Td>
                    </Table.Tr>
                  )}
                </Fragment>
              );
            })}
          </Table.Tbody>
        </Table>
      </div>
    </div>
  );
}
