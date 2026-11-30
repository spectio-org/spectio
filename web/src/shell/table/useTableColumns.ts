// Adapted from depictio depictio/viewer/src/lib/useTableColumns.ts (MIT, same author)
import { useCallback, useEffect, useMemo, useState } from "react";

/** Definition of one selectable table column. */
export interface ColumnDef<K extends string> {
  key: K;
  /** Header text. */
  label: string;
  /** Longer name used in the column picker when `label` is an abbreviation. */
  description?: string;
  /** Columns the user cannot hide (e.g. the entity's name). */
  alwaysVisible?: boolean;
  /** Shown by default on a fresh browser. Ignored when `alwaysVisible`. */
  defaultVisible?: boolean;
}

export interface UseTableColumnsResult<K extends string> {
  /** Columns to render, in definition order, honoring the user's selection. */
  visibleColumns: ColumnDef<K>[];
  isVisible: (key: K) => boolean;
  /** All columns, for the picker. */
  allColumns: ColumnDef<K>[];
  toggle: (key: K) => void;
  reset: () => void;
  showAll: () => void;
  /** True when the current selection differs from the defaults. */
  isCustomized: boolean;
}

function defaultKeys<K extends string>(columns: ColumnDef<K>[]): K[] {
  return columns.filter((c) => c.alwaysVisible || c.defaultVisible !== false).map((c) => c.key);
}

/** Persisted per-table column visibility, in `localStorage` under `storageKey` (it can throw: private
 * window, blocked data; the choice then stays in memory). Keys unknown to this build are dropped on
 * load, and `alwaysVisible` columns can never be turned off. `columns` must be referentially stable. */
export function useTableColumns<K extends string>(storageKey: string, columns: ColumnDef<K>[]): UseTableColumnsResult<K> {
  const defaults = useMemo(() => defaultKeys(columns), [columns]);

  const [selected, setSelected] = useState<K[]>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return defaults;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return defaults;
      const known = new Set<string>(columns.map((c) => c.key));
      const kept = parsed.filter((k): k is K => typeof k === "string" && known.has(k));
      // an empty selection would draw a table with no columns
      return kept.length > 0 ? kept : defaults;
    } catch {
      return defaults;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(selected));
    } catch {
      // storage blocked: the selection stays in memory
    }
  }, [storageKey, selected]);

  const selectedSet = useMemo(() => new Set<K>(selected), [selected]);

  const isVisible = useCallback(
    (key: K) => Boolean(columns.find((c) => c.key === key)?.alwaysVisible) || selectedSet.has(key),
    [columns, selectedSet],
  );

  const visibleColumns = useMemo(() => columns.filter((c) => c.alwaysVisible || selectedSet.has(c.key)), [columns, selectedSet]);

  const toggle = useCallback(
    (key: K) => {
      if (columns.find((c) => c.key === key)?.alwaysVisible) return;
      setSelected((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
    },
    [columns],
  );

  const reset = useCallback(() => setSelected(defaults), [defaults]);
  const showAll = useCallback(() => setSelected(columns.map((c) => c.key)), [columns]);

  const isCustomized = useMemo(() => {
    if (selected.length !== defaults.length) return true;
    const d = new Set(defaults);
    return selected.some((k) => !d.has(k));
  }, [selected, defaults]);

  return { visibleColumns, isVisible, allColumns: columns, toggle, reset, showAll, isCustomized };
}
