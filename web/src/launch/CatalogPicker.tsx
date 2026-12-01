import "../catalog/catalog.css";
import { Button, Drawer, Modal, Skeleton } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { CatalogItem, CatalogList as List, Run } from "../api";
import { CatalogForm, type Draft, fromItem } from "../catalog/CatalogForm";
import { waitsFor } from "../catalog/CatalogList";
import { CatalogTable } from "../catalog/CatalogTable";
import { type CatalogRow, entryLabel, mergeScopes } from "../catalog/entry";
import { Icon } from "../icons";
import { usePhone } from "../shell/layout";
import { IconChip, RowActions } from "../shell/ui";

// The catalog at Launch (FU-P3-87e; ui-spec §4.7.1 "At Launch"): the catalog's pipelines as the
// Launchpad's table (search, a row or its Use icon picks), "Path or Git repository" as an entry above
// it that opens the path or repository field, and Save to catalog in a dialog (a full-height sheet on
// the phone). Choosing an entry only tells the form; Launch fills its fields and Load inspects.

const FILE_LINES: Record<string, string> = {
  refused: "Spectio does not read your catalog file: see the catalog",
  invalid: "Your catalog file has a mistake: see the catalog",
  unreachable: "Your catalog cannot be read right now",
};

/** A pipeline's name as an entry name (§4.7.1): lowercase, every other character a `-`, cut to
 * 32, with `-2`, `-3` added on a clash. */
export function uniqueName(name: string, taken: string[]): string {
  const base = name.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/^[^a-z]+/, "").slice(0, 32) || "pipeline";
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? "" : `-${n}`;
    const found = base.slice(0, 32 - suffix.length) + suffix;
    if (!taken.includes(found)) return found;
  }
}

/** A dialog, a full-height sheet on the phone (`aria-modal`, focus returned to its opener). */
function Sheet({ opened, onClose, title, focusTitle, wide, children }: { opened: boolean; onClose: () => void; title: string; focusTitle?: boolean; wide?: boolean; children: ReactNode }) {
  const phone = usePhone();
  const heading = { tabIndex: -1, "data-autofocus": focusTitle || undefined };
  if (phone) {
    return (
      <Drawer.Root opened={opened} onClose={onClose} position="bottom" size="100%">
        <Drawer.Overlay />
        <Drawer.Content className="sp-bottom-sheet">
          <Drawer.Header>
            <Drawer.Title className="sp-sheet-title" {...heading}>{title}</Drawer.Title>
            <Drawer.CloseButton aria-label="Close" />
          </Drawer.Header>
          <Drawer.Body>{children}</Drawer.Body>
        </Drawer.Content>
      </Drawer.Root>
    );
  }
  return (
    <Modal.Root opened={opened} onClose={onClose} size={wide ? "xl" : "lg"} centered>
      <Modal.Overlay />
      <Modal.Content>
        <Modal.Header>
          <Modal.Title className="sp-sheet-title" {...heading}>{title}</Modal.Title>
          <Modal.CloseButton aria-label="Close" />
        </Modal.Header>
        <Modal.Body>{children}</Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}

interface Props {
  /** null while it loads. */
  data: List | null;
  failed: boolean;
  onRetry: () => Promise<unknown>;
  /** The entry the form holds, its row marked while Change shows the table again. */
  chosen: CatalogItem | null;
  /** The server's recent runs, for the table's Last run column; null while they load or when they cannot be read. */
  runs: Run[] | null;
  /** An entry picked: by its row or its Use icon. */
  onPick: (entry: CatalogItem) => void;
  /** The "Path or Git repository" entry above the table: it opens that field. */
  pathOpen: boolean;
  onPath: () => void;
  /** Change was pressed: a button gives the chosen pipeline back. */
  onKeep?: () => void;
  /** The pipeline the form holds, as one card: shown in place of the table. */
  picked?: ReactNode;
}

export function CatalogPicker({ data, failed, onRetry, runs, chosen, onPick, pathOpen, onPath, onKeep, picked }: Props) {
  let note: ReactNode = null;
  let rows: CatalogRow[] = [];
  if (failed) {
    note = (
      <p className="launch-cat-note" role="status">
        <span className="sp-alert">The catalog could not be read.</span>
        <Button variant="default" size="compact-sm" onClick={onRetry}>Retry</Button>
      </p>
    );
  } else if (!data) {
    note = <Skeleton height={64} aria-busy="true" />;
  } else if (data.file && FILE_LINES[data.file.state]) {
    note = (
      <p className="launch-cat-note">
        {FILE_LINES[data.file.state]}
        {data.file.state === "unreachable" && <Button variant="default" size="compact-sm" onClick={onRetry}>Retry</Button>}
      </p>
    );
  } else if (data.items.length === 0) {
    note = (
      <p className="launch-cat-note" role="status">
        Your catalog is empty. <Link to="/catalog/new">Add a pipeline</Link>
      </p>
    );
  } else {
    rows = mergeScopes(data.items);
  }
  return (
    <div className="launch-cat">
      {picked ?? (
        <div className="launch-cat-pick" role="group" aria-label="Pipelines in your catalog">
          <button type="button" className="launch-path-entry" aria-expanded={pathOpen} aria-controls="launch-path" onClick={onPath}>
            <IconChip icon="folder" section="launch" />
            <span className="launch-path-entry-text">
              <span className="launch-path-entry-name">Path or Git repository</span>
              <span className="launch-path-entry-sub">Not in the catalog: a directory on this machine, a GitHub name or a Git URL</span>
            </span>
            <Icon name={pathOpen ? "chevronDown" : "chevronRight"} />
          </button>
          {note}
          {rows.length > 0 && (
            <CatalogTable
              className="launch-pick-table"
              label="Catalog"
              items={rows}
              runs={runs}
              storageKey="spectio.launch.pick.columns.v1"
              isActive={(e) => e.name === chosen?.name}
              nameCell={(e) => (
                <span>
                  {e.name === chosen?.name && <span className="sp-sr">Chosen: </span>}
                  {entryLabel(e)}
                </span>
              )}
              rowActions={(e) => <RowActions name={entryLabel(e)} main={{ label: "Use", icon: "check", onClick: () => onPick(e) }} />}
              onRowClick={onPick}
            />
          )}
          {onKeep && chosen && <Button variant="subtle" onClick={onKeep}>Keep {entryLabel(chosen)}</Button>}
        </div>
      )}
    </div>
  );
}

/** The Loaded card's catalog action (§4.7.1): Save to catalog, or "In your catalog as …" with Edit
 * for a pipeline loaded from an entry; the entry form in a dialog either way. */
export function SaveToCatalog({ data, failed, entry, pipeline, draft, onSaved }: {
  data: List | null;
  failed: boolean;
  /** The entry the pipeline was loaded from, if any. */
  entry: CatalogItem | null;
  /** The loaded pipeline's name, for the new entry's. */
  pipeline: string;
  draft: Omit<Draft, "name" | "label">;
  onSaved: (item: CatalogItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const why = failed ? "Waits until the catalog can be read" : !data ? "Waits until the catalog is read" : waitsFor(data);
  const initial: Draft = entry
    ? fromItem(entry)
    : { ...draft, name: uniqueName(pipeline, data?.items.map((e) => e.name) ?? []), label: "" };
  const saved = (item: CatalogItem) => (setOpen(false), onSaved(item));
  return (
    <span className="launch-cat-save">
      {entry && <span className="sp-muted">In your catalog as {entry.name}</span>}
      <Button
        variant="default"
        onClick={() => !why && setOpen(true)}
        aria-disabled={why ? true : undefined}
        data-disabled={why ? true : undefined}
        aria-describedby={why ? "cat-save-waits" : undefined}
        aria-label={entry ? `Edit ${entry.name}` : undefined}
      >
        {entry ? "Edit" : "Save to catalog"}
      </Button>
      {why && <span id="cat-save-waits" className="sp-sr">{why}</span>}
      <Sheet opened={open} onClose={() => setOpen(false)} title={entry ? `Edit ${entry.name}` : "Save to catalog"}>
        {open && <CatalogForm initial={initial} etag={entry?.etag ?? null} onSaved={saved} onCancel={() => setOpen(false)} onReload={() => setOpen(false)} />}
      </Sheet>
    </span>
  );
}
