import "./catalog.css";
import type { CatalogItem } from "../api";
import { Icon } from "../icons";
import { SCOPES } from "./entry";

/** Whose an entry is in central mode: a person for Mine, a group for Shared, each in its own soft
 * colour. The one badge of the Catalog table and cards, the Launch gallery and Browse catalog. */
export function ScopeBadge({ scope, className }: { scope: NonNullable<CatalogItem["scope"]>; className?: string }) {
  return (
    <span className={className ? `sp-scope ${className}` : "sp-scope"} data-scope={scope}>
      <Icon name={scope === "mine" ? "person" : "group"} />
      {SCOPES[scope]}
    </span>
  );
}
