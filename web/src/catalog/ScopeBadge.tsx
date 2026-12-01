import "./catalog.css";
import type { CatalogItem } from "../api";
import { Tag } from "../shell/ui";
import { SCOPES } from "./entry";

/** Whose an entry is in central mode: a person for Mine, a group for Shared, as the kit's Tag. The
 * one badge of the Launchpad table, the Launch gallery and Browse catalog. */
export function ScopeBadge({ scope, className, alsoShared }: { scope: NonNullable<CatalogItem["scope"]>; className?: string; alsoShared?: boolean }) {
  if (alsoShared && scope === "mine") {
    return (
      <span className="sp-scopes">
        <ScopeBadge scope="mine" className={className} />
        <ScopeBadge scope="shared" className={className} />
      </span>
    );
  }
  return (
    <Tag tone={scope === "mine" ? "brand" : "info"} icon={scope === "mine" ? "person" : "group"} className={className ? `sp-whose ${className}` : "sp-whose"}>
      {SCOPES[scope]}
    </Tag>
  );
}
