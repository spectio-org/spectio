// Adapted from depictio depictio/viewer/src/components/SortHeader.tsx (MIT, same author)
import { UnstyledButton } from "@mantine/core";
import { Icon } from "../../icons";

export type SortDir = "asc" | "desc";

/** A column header that sorts: a native button naming the column, showing the current direction.
 * The `th` around it carries `aria-sort`. */
export function SortHeader({ label, active, dir, onClick }: { label: string; active: boolean; dir: SortDir; onClick: () => void }) {
  return (
    <UnstyledButton className="sp-sortheader" data-active={active || undefined} onClick={onClick} aria-label={`Sort by ${label}`}>
      {label}
      <Icon name={active ? (dir === "asc" ? "sortUp" : "sortDown") : "sortBoth"} />
    </UnstyledButton>
  );
}
