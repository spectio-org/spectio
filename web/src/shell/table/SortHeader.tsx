// Adapted from depictio depictio/viewer/src/components/SortHeader.tsx (MIT, same author)
import { UnstyledButton } from "@mantine/core";
import { Icon, type IconName } from "../../icons";

export type SortDir = "asc" | "desc";

/** A column header that sorts: a native button naming the column, showing the current direction.
 * The `th` around it carries `aria-sort`. */
export function SortHeader({ label, icon, active, dir, onClick }: { label: string; icon?: IconName; active: boolean; dir: SortDir; onClick: () => void }) {
  return (
    <UnstyledButton className="sp-sortheader" data-active={active || undefined} onClick={onClick} aria-label={`Sort by ${label}`}>
      {icon && <Icon name={icon} />}
      {label}
      <Icon name={active ? (dir === "asc" ? "sortUp" : "sortDown") : "sortBoth"} />
    </UnstyledButton>
  );
}
