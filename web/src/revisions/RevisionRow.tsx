import { Icon } from "../icons";
import { Tag } from "../shell/ui";
import { age, shortCommit } from "./format";

export interface RowFacts {
  kind: "tag" | "branch";
  name: string;
  commit: string;
  date?: string;
  /** The newest tag. */
  latest?: boolean;
  /** The repository's default branch. */
  isDefault?: boolean;
}

/** One tag or branch: its icon, the name in mono, "latest" or "default" when it is, and its age
 * (a tag with a date) or its commit (a branch). Shared by the dropdown and the Versions list. */
export function RevisionRow({ kind, name, commit, date, latest, isDefault }: RowFacts) {
  const when = kind === "tag" ? age(date) : null;
  return (
    <span className="sp-rev-row">
      <Icon name={kind === "tag" ? "tag" : "gitBranch"} />
      <span className="sp-mono sp-rev-name">{name}</span>
      {latest && <Tag tone="ok">latest</Tag>}
      {isDefault && <Tag tone="brand">default</Tag>}
      <span className="sp-rev-meta">
        {when ? <time dateTime={date}>{when}</time> : <span className="sp-mono">{shortCommit(commit)}</span>}
      </span>
    </span>
  );
}
