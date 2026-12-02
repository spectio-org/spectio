import "../runs/runs.css";
import { Button } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { ApiError, type CatalogItem, type CatalogList as List, getCatalogEntry, listCatalog } from "../api";
import { Icon } from "../icons";
import { useRecentRuns } from "../launch/TryPipelines";
import { usePageCrumb } from "../shell/crumb";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { copyName } from "../compute/fields";
import { CatalogForm, type Draft, EMPTY, fromItem } from "./CatalogForm";
import { LaunchAgain } from "./LaunchAgain";
import { handoff } from "./PipelinePage";
import { mergeScopes } from "./entry";
import { CatalogList, DeleteAsk, WAITS_ID, entryLabel, focusHeading, waitsFor } from "./CatalogList";

// The Launchpad pages (FU-P3-87d; ui-spec §4.7.1; mockup Proposal-Launchpad-B): `/catalog` (and
// `/launchpad`), the catalog's pipelines with "Launch again" above them, headed Home › Launchpad;
// `/catalog/new` and `/catalog/<name>/edit`, the form (`/catalog/<name>` is the pipeline's page, PipelinePage.tsx). The focus rules are those of the Environments pages (§4.8.1).

/** What the list says and focuses when it opens next: after Save, "Saved <name>"; after Cancel,
 * the opener (its label: "Edit <name>", "Add pipeline"), else the row's heading. */
let next: { focus: string | null; say: string; opener?: string } | null = null;

export function CatalogPage() {
  const runs = useRecentRuns();
  const [data, setData] = useState<List | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const load = useCallback(() => listCatalog().then(setData, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load().then(() => {
      if (next) (setSaid(next.say), focusHeading(next.focus, next.opener));
      next = null;
    });
  }, [load]);
  const why = waitsFor(data);
  const add = why ? (
    <Button aria-disabled data-disabled aria-describedby={WAITS_ID} leftSection={<Icon name="plus" />}>Add pipeline</Button>
  ) : (
    <Button component={Link} to="/catalog/new" leftSection={<Icon name="plus" />}>Add pipeline</Button>
  );
  const rows = data && mergeScopes(data.items).length;
  const count = rows !== null && `${rows} ${rows === 1 ? "pipeline" : "pipelines"}`;
  return (
    <div className="sp-page">
      <PageHead section="catalog" title="Launchpad" sub={`Your saved pipelines: launch one in a click, or add a path or Git repository.${count ? ` · ${count}` : ""}`} primary={add} />
      <p role="status" className="sp-sr">{said}</p>
      {error ? (
        <ErrorPanel onRetry={() => (setError(null), load())}>The Launchpad could not be read. {error}</ErrorPanel>
      ) : (
        <>
          <LaunchAgain runs={runs} items={data?.items ?? []} />
          <CatalogList data={data} runs={runs} onReload={load} onChanged={(say, focus) => load().then(() => (setSaid(say), focusHeading(focus)))} />
        </>
      )}
    </div>
  );
}

/** `/catalog/new` (`from=<name>` duplicates an entry: its fields under a free `<name>-copy`) and `/catalog/<name>/edit`. */
export function CatalogEntryPage({ name, from }: { name: string | null; from?: string }) {
  const navigate = useNavigate();
  const phone = usePhone();
  const [item, setItem] = useState<CatalogItem | null>(null);
  const [failed, setFailed] = useState<{ missing: boolean; text: string } | null>(null);
  const [round, setRound] = useState(0);
  const [copy, setCopy] = useState<Draft | null>(null);
  const [asking, setAsking] = useState(false);
  usePageCrumb(name ? "Edit" : from ? "Duplicate pipeline" : "Add pipeline", null, name && item ? [{ label: entryLabel(item), to: `/catalog/${encodeURIComponent(name)}` }] : undefined);
  // Add and Edit open with focus on the page's heading (§4.8.1, inbox #146 item 10)
  const ready = (!name && (!from || !!copy)) || !!item || !!failed;
  useEffect(() => {
    if (ready) document.querySelector<HTMLElement>("h1")?.focus();
  }, [ready]);
  useEffect(() => {
    if (name)
      getCatalogEntry(name).then(setItem, (e: Error) =>
        setFailed(e instanceof ApiError && e.status === 404 ? { missing: true, text: `No entry named ${name}` } : { missing: false, text: e.message }),
      );
  }, [name, round]);
  useEffect(() => {
    if (!from) return;
    Promise.all([getCatalogEntry(from), listCatalog()]).then(
      ([entry, list]) => setCopy({ ...fromItem(entry), name: copyName(entry.name, list.items.map((e) => e.name)) }),
      (e: Error) => setFailed(e instanceof ApiError && e.status === 404 ? { missing: true, text: `No entry named ${from}` } : { missing: false, text: e.message }),
    );
  }, [from]);
  const reload = () => setRound((r) => r + 1);
  const toList = (say: string, focus: string | null, opener?: string) => ((next = { focus, say, opener }), navigate({ to: "/catalog" }));
  // Edit leaves for the pipeline's page, which says what happened and gives the focus back to its Edit
  const toPipeline = (say: string) => ((handoff.say = say), (handoff.focusEdit = true), navigate({ to: "/catalog/$name", params: { name: name ?? "" } }));
  if (failed?.missing) {
    return (
      <div className="sp-page">
        <h1 className="sp-page-title" tabIndex={-1}>{failed.text}</h1>
        <p>It may have been deleted in another tab. <Link to="/catalog">The Launchpad</Link></p>
      </div>
    );
  }
  if (failed) {
    return (
      <div className="sp-page">
        <PageHead section="catalog" title={name} />
        <ErrorPanel onRetry={() => (setFailed(null), reload())}>{name} could not be read. {failed.text}</ErrorPanel>
      </div>
    );
  }
  if ((name && !item) || (from && !copy)) return <SkeletonRows label="Loading the Launchpad…" />;
  return (
    <div className="sp-page">
      <PageHead
        section="catalog"
        title={item ? entryLabel(item) : from ? "Duplicate pipeline" : "Add pipeline"}
        sub={item?.label ? <span className="sp-mono">{item.name}</span> : "Save a pipeline under a name to launch it in one click"}
      />
      <CatalogForm
        key={`${round}:${item?.etag ?? ""}`}
        initial={item ? fromItem(item) : (copy ?? EMPTY)}
        etag={item?.etag ?? null}
        onSaved={(saved) => (name ? toPipeline(`Saved ${entryLabel(saved)}`) : toList(`Saved ${entryLabel(saved)}`, saved.name))}
        onCancel={() => (name ? toPipeline("") : toList("", name, from ? `Actions for ${from}` : "Add pipeline"))}
        onReload={reload}
      />
      {/* The phone (UX-PRE-FU87-09): the entry's actions under its form, Delete last. */}
      {phone && item && (
        <div role="group" aria-labelledby="cat-more" className="sp-env-more">
          <h2 id="cat-more">More for this entry</h2>
          <Button variant="default" fullWidth onClick={() => setAsking(true)}>Delete {entryLabel(item)}</Button>
          <DeleteAsk entry={asking ? item : null} onClose={() => setAsking(false)} onDeleted={() => toList(`Deleted ${entryLabel(item)}`, null)} onReload={reload} />
        </div>
      )}
    </div>
  );
}

/** The hand-off to the list from another page (the pipeline page's Delete): the line it says and where focus goes. */
export function useToList() {
  const navigate = useNavigate();
  return (say: string, focus: string | null) => ((next = { focus, say }), navigate({ to: "/catalog" }));
}
