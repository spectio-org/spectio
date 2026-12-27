import { ActionIcon, NativeSelect, TextInput } from "@mantine/core";
import { Icon } from "../../icons";

// The column filters every table shares (AdminTable's filter row, the runs list's floating
// filters): a funnel in the toolbar that shows or hides the row, a search in a column ("text") or
// a choice among its values ("select"), and the one way a row matches what was typed or chosen.

export type FilterKind = "text" | "select";

/** Whether a cell's value matches a filter: equal for a choice, "contains" (case-blind) for a search. */
export function matchesFilter(kind: FilterKind, have: string, want: string): boolean {
  return kind === "select" ? have === want : have.toLowerCase().includes(want.trim().toLowerCase());
}

export interface FilterOption {
  value: string;
  label: string;
}

/** The control of one column's filter: a small field named `Filter <column>`. */
export function ColumnFilterField({
  column,
  kind,
  value,
  onChange,
  options = [],
}: {
  column: string;
  kind: FilterKind;
  value: string;
  onChange: (value: string) => void;
  /** The choices of a "select" filter, after "All". */
  options?: FilterOption[];
}) {
  return kind === "text" ? (
    <TextInput size="xs" aria-label={`Filter ${column}`} placeholder="Filter" value={value} onChange={(e) => onChange(e.currentTarget.value)} />
  ) : (
    <NativeSelect size="xs" aria-label={`Filter ${column}`} value={value} onChange={(e) => onChange(e.currentTarget.value)} data={[{ value: "", label: "All" }, ...options]} />
  );
}

/** The toolbar's funnel: pressed while the filter row shows, lit while a filter is set. */
export function FilterToggle({ shown, active, onToggle, label = "Column filters" }: { shown: boolean; active: boolean; onToggle: () => void; label?: string }) {
  return (
    <ActionIcon variant={shown || active ? "light" : "default"} size="lg" aria-label={label} aria-pressed={shown} onClick={onToggle}>
      <Icon name="filter" />
    </ActionIcon>
  );
}
