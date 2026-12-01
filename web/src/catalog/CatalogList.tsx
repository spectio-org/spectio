import "../compute/compute.css";
import "./catalog.css";
import { ActionIcon, Button, Drawer, Menu, Modal } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { ApiError, type CatalogItem, type CatalogList as List, deleteCatalogEntry } from "../api";
import { Icon } from "../icons";
import { EngineMark } from "../shell/EngineMark";
import { Toolbar } from "../shell/Toolbar";
import { usePhone } from "../shell/layout";
import { EmptyState, SkeletonRows } from "../shell/States";
import { CatalogTable } from "./CatalogTable";
import { ENGINES, entryLabel, mergeScopes, runsWith } from "./entry";
import { ScopeBadge } from "./ScopeBadge";

// The one catalog list (ui-spec §4.7.1; boards LiteCatalog, LiteCatalogStates, MLiteCatalog): the
// Catalog page's, as a table (the default) or as cards (`?view=cards`).

const FILE_LINES: Record<string, (path: string, detail: string) => string> = {
  refused: (p, d) => `Spectio does not read ${p}: ${d}. Fix it with the command shown; Spectio will not change it.`,
  invalid: (p, d) => `${p} has a mistake: ${d}. No pipeline is listed until it is fixed.`,
  unreachable: () => "Spectio cannot read the cluster's files right now. Your catalog is not listed until they answer.",
};
const WAITS: Record<string, string> = {
  refused: "Waits until the catalog file can be read",
  invalid: "Waits until the mistake in the file is fixed",
  unreachable: "Waits until the cluster's files can be read",
};
/** Why Add pipeline waits for this file state (§4.6 pattern), or null; `WAITS_ID` describes it. */
export const waitsFor = (data: List | null) => (data?.file && WAITS[data.file.state]) || null;
export const WAITS_ID = "cat-waits";

// Only these known refusals are sure to have changed nothing, so only they say so; a network
// failure or a 5xx may come after the server deleted the entry.
const UNCHANGED = " Reload reads it again; nothing was deleted.";
const PROBLEMS: Record<string, string> = {
  "412": "This entry changed in another tab." + UNCHANGED,
  "catalog-file-changed": "The file changed on disk since this page read it." + UNCHANGED,
  "catalog-file-unusable": "The catalog file cannot be changed right now." + UNCHANGED,
};
export const problem = (e: Error) => (e instanceof ApiError ? (PROBLEMS[String(e.status)] ?? PROBLEMS[e.slug ?? ""]) : undefined) ?? e.message;

const headingId = (name: string) => `cat-${name}`;
const byLabel = (label: string) => {
  const els = [...document.querySelectorAll<HTMLElement>("a, button")];
  const named = (l: string) => els.find((el) => (el.getAttribute("aria-label") ?? el.textContent) === l);
  // the table's Edit is in the row's menu: its button is the opener
  return named(label) ?? (label.startsWith("Edit ") ? named(`Actions for ${label.slice(5)}`) : undefined);
};
/** Focus the opener (its label), else the entry's heading, else the page's (or dialog's) h1 (§4.8.1). */
export const focusHeading = (name: string | null, opener?: string) =>
  requestAnimationFrame(() => ((opener && byLabel(opener)) || document.getElementById(name ? headingId(name) : "") || document.querySelector("h1"))?.focus());

export { entryLabel };

/** Delete asks first: a dialog, a bottom sheet on the phone; a 412 or a 409 in place, with Reload. */
export function DeleteAsk({ entry, onClose, onDeleted, onReload, onClosed }: { entry: CatalogItem | null; onClose: () => void; onDeleted: () => void; onReload: () => void; onClosed?: () => void }) {
  const phone = usePhone();
  const [error, setError] = useState<string | null>(null);
  const close = () => (setError(null), onClose());
  const body = entry && (
    <>
      <p>It leaves your catalog and the picker at Launch. Runs launched from it keep their pipeline.</p>
      {error && <p role="alert" className="sp-note sp-alert">{error}</p>}
      <div className="sp-actions">
        <Button variant="default" data-autofocus onClick={close}>Cancel</Button>
        {error ? (
          <Button variant="default" onClick={() => (close(), onReload())}>Reload</Button>
        ) : (
          <Button color="red" onClick={() => deleteCatalogEntry(entry.name, entry.etag).then(onDeleted, (e: Error) => setError(problem(e)))}>
            Delete {entry.name}
          </Button>
        )}
      </div>
    </>
  );
  const props = { opened: !!entry, onClose: close, title: entry && `Delete ${entry.name}?`, returnFocus: true, transitionProps: { onExited: onClosed } };
  return phone ? (
    <Drawer {...props} position="bottom" classNames={{ content: "sp-bottom-sheet", title: "sp-sheet-title" }}>{body}</Drawer>
  ) : (
    <Modal {...props} centered>{body}</Modal>
  );
}


interface Props {
  /** null while the list loads. */
  data: List | null;
  /** The table (default) or the cards. */
  view?: "table" | "cards";
  /** The view switch: in the table's toolbar, or in one of its own above the cards. */
  viewToggle?: ReactNode;
  /** After a delete: what the polite region says and which heading takes the focus. */
  onChanged: (say: string, focus: string | null) => void;
  /** Retry (`unreachable`) and the Delete dialog's Reload. */
  onReload: () => void;
}

export function CatalogList({ data, view = "table", viewToggle, onChanged, onReload }: Props) {
  const phone = usePhone();
  const navigate = useNavigate();
  const [asking, setAsking] = useState<CatalogItem | null>(null);
  const asked = useRef<string | null>(null);
  asked.current = asking?.name ?? asked.current;
  const items = useMemo(() => mergeScopes(data?.items ?? []), [data]);
  const state = data?.file?.state ?? "ok";
  const why = waitsFor(data);
  const removed = (entry: CatalogItem) => {
    const i = items.findIndex((e) => e.name === entry.name);
    setAsking(null);
    onChanged(`Deleted ${entry.name}`, (items[i + 1] ?? items[i - 1])?.name ?? null);
  };
  const actions = (entry: CatalogItem) => (
    <div className="sp-actions">
      <Button component={Link} to={`/catalog/${entry.name}`} variant="default" size="sm" aria-label={`Edit ${entry.name}`}>Edit</Button>
      <Button variant="default" size="sm" aria-label={`Delete ${entry.name}`} onClick={() => setAsking(entry)}>Delete</Button>
    </div>
  );
  // The table's row: one "⋯" menu (Edit, Delete); the menu hands the focus back to its button.
  const menu = (entry: CatalogItem) => (
    <Menu position="bottom-end" withinPortal returnFocus>
      <Menu.Target>
        <ActionIcon variant="subtle" size="input-sm" aria-label={`Actions for ${entry.name}`}>
          <Icon name="more" />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item component={Link} to={`/catalog/${entry.name}`} leftSection={<Icon name="file" />}>
          Edit
        </Menu.Item>
        <Menu.Item color="failed" leftSection={<Icon name="trash" />} onClick={() => setAsking(entry)}>
          Delete
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
  return (
    <>
      {data === null && <SkeletonRows rows={2} height={120} label="Loading the catalog…" />}
      {data?.file && FILE_LINES[state] && (
        <div className="sp-note" role={state === "unreachable" ? undefined : "note"}>
          {FILE_LINES[state](data.file.path, data.file.detail ?? "")}{" "}
          {state === "unreachable" && <Button variant="default" size="xs" onClick={onReload}>Retry</Button>}
        </div>
      )}
      {why && <p id={WAITS_ID} className="sp-env-hint">Add pipeline: {why.toLowerCase()}</p>}
      {items.length > 0 && view === "table" && (
        <CatalogTable
          label="Catalog"
          items={items}
          storageKey="spectio.catalog.columns.v1"
          toolbarExtra={viewToggle}
          nameCell={(entry) => (
            <span id={headingId(entry.name)} tabIndex={-1}>
              <Link to="/catalog/$name" params={{ name: entry.name }} className="sp-cat-name">{entryLabel(entry)}</Link>
            </span>
          )}
          rowActions={phone ? undefined : menu}
          onRowClick={(entry) => navigate({ to: "/catalog/$name", params: { name: entry.name } })}
        />
      )}
      {items.length > 0 && view === "cards" && (
        <>
          <Toolbar label="Catalog view" filters={viewToggle} caption={`${items.length}`} />
          <div className="sp-envs">
            {items.map((entry) => {
              const extras = [entry.profile && `profile ${entry.profile}`, runsWith(entry), entry.params_file && `parameters from ${entry.params_file}`].filter(Boolean);
              return (
                <article key={`${entry.scope ?? ""}:${entry.name}`} className="sp-card sp-env">
                  <div className="sp-env-top">
                    <h2 id={headingId(entry.name)} tabIndex={-1}>
                      {/* The phone (UX-PRE-FU87-09): the whole card opens the entry; its actions are there. */}
                      {phone ? <Link to="/catalog/$name" params={{ name: entry.name }} className="sp-env-link">{entryLabel(entry)}</Link> : entryLabel(entry)}
                    </h2>
                    {entry.scope && <ScopeBadge scope={entry.scope} alsoShared={entry.alsoShared} />}
                    <span className="sp-chip">
                      <EngineMark engine={entry.engine} size={16} named /> {ENGINES[entry.engine]}
                    </span>
                  </div>
                  {entry.label && <span className="sp-mono">{entry.name}</span>}
                  <p className="sp-mono sp-cat-location">
                    {entry.location}
                    {entry.revision && <span className="sp-muted"> @{entry.revision}</span>}
                  </p>
                  {extras.length > 0 && <p className="sp-env-hint">{extras.join(" · ")}</p>}
                  {!phone && actions(entry)}
                </article>
              );
            })}
          </div>
        </>
      )}
      {data && items.length === 0 && (state === "ok" || state === "missing") && (
        <EmptyState icon="list">Your catalog is empty. Add pipeline saves a path or a repository under a name, to pick at Launch.</EmptyState>
      )}
      {data?.file && <p className="sp-env-hint">Saved in <span className="sp-mono">{data.file.path}</span></p>}
      <DeleteAsk entry={asking} onClose={() => setAsking(null)} onDeleted={() => asking && removed(asking)} onReload={onReload} onClosed={() => asked.current && byLabel(`Actions for ${asked.current}`)?.focus()} />
    </>
  );
}
