import "./revisions.css";
import { Button, TextInput } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { Icon } from "../icons";
import { RevisionRow } from "./RevisionRow";
import { SHOWN } from "./RevisionPicker";
import { useRevisions } from "./useRevisions";

/** The repository's tags and branches as a list, each with a Launch link: the Versions tab's view of
 * what the picker offers. `pinned` is the revision the page's entry uses. */
export function RevisionList({ location, pinned, label }: { location: string; pinned: string | null; label: string }) {
  const revisions = useRevisions(location, true);
  const [search, setSearch] = useState("");
  if (revisions.status === "idle") return null;
  if (revisions.status === "loading") return <p className="sp-rev-note sp-muted" role="status">Listing the revisions…</p>;
  if (revisions.status === "error") {
    return (
      <p className="sp-rev-note" role="alert">
        {`Could not list the revisions: ${revisions.reason} `}
        <Button variant="default" size="xs" onClick={revisions.retry}>Try again</Button>
      </p>
    );
  }
  const { data } = revisions;
  const keep = (name: string) => name.toLowerCase().includes(search.trim().toLowerCase());
  const tags = data.tags.filter((t) => keep(t.name));
  const branches = data.branches.filter((b) => keep(b.name));
  const launch = (name: string) => (
    <Button
      variant={name === pinned ? "filled" : "light"}
      size="compact-sm"
      aria-label={`Launch ${label} at ${name}`}
      renderRoot={(props) => <Link to="/launch/$step" params={{ step: "parameters" }} search={{ location, revision: name }} {...props} />}
    >
      <Icon name="runs" /> Launch
    </Button>
  );
  const section = (title: string, rows: { key: string; name: string; row: ReactNode }[]) => (
    <section aria-label={title}>
      <h4 className="sp-rev-title">{title}</h4>
      <ul className="sp-rev-list">
        {rows.slice(0, SHOWN).map((r) => (
          <li key={r.key}>
            {r.row}
            {r.name === pinned && <span className="sp-rev-pinned sp-muted">Pinned here</span>}
            {launch(r.name)}
          </li>
        ))}
      </ul>
      {rows.length > SHOWN && <p className="sp-rev-note sp-muted">{`Showing ${SHOWN} of ${rows.length}: search to narrow them.`}</p>}
    </section>
  );
  return (
    <div className="sp-rev-panel">
      <TextInput aria-label="Search tags and branches" placeholder="Search tags and branches" value={search} onChange={(e) => setSearch(e.currentTarget.value)} leftSection={<Icon name="search" />} />
      {tags.length > 0 && section("Tags", tags.map((t) => ({ key: `tag:${t.name}`, name: t.name, row: <RevisionRow kind="tag" {...t} latest={t.name === data.tags[0]?.name} /> })))}
      {branches.length > 0 && section("Branches", branches.map((b) => ({ key: `branch:${b.name}`, name: b.name, row: <RevisionRow kind="branch" {...b} isDefault={b.name === data.default_branch} /> })))}
      {tags.length + branches.length === 0 && <p className="sp-rev-note sp-muted">No tag or branch matches.</p>}
    </div>
  );
}
