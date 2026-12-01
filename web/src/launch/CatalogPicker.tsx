import "../catalog/catalog.css";
import { Button, Drawer, Modal, Skeleton, TextInput } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import type { CatalogItem, CatalogList as List } from "../api";
import { CatalogForm, type Draft, fromItem } from "../catalog/CatalogForm";
import { waitsFor } from "../catalog/CatalogList";
import { CatalogTable } from "../catalog/CatalogTable";
import { ENGINES, SCOPES, type CatalogRow, entryLabel, mergeScopes, searchText, where } from "../catalog/entry";
import { Icon } from "../icons";
import { EngineMark } from "../shell/EngineMark";
import { usePhone } from "../shell/layout";
import { IconChip, Tag } from "../shell/ui";

// The catalog at Launch (FU-P3-87e; ui-spec §4.7.1 "At Launch"): a gallery of the catalog's
// pipelines to pick from, a searchable table of them in a dialog, a last card that opens the path or
// repository field, and Save to catalog in a dialog (a full-height sheet on the phone).
// Choosing an entry only tells the form; Launch fills its fields and Load inspects.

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
  /** The entry the form holds, pressed in the gallery while Change shows it again. */
  chosen: CatalogItem | null;
  /** An entry picked: by its card, or by its row in Browse catalog (`fromDialog`). */
  onPick: (entry: CatalogItem, fromDialog: boolean) => void;
  /** The last card, for a path or a repository typed by hand: it opens that field. */
  pathOpen: boolean;
  onPath: () => void;
  /** Change was pressed: a button gives the chosen pipeline back. */
  onKeep?: () => void;
  /** The pipeline the form holds, as one card: shown in place of the gallery. */
  picked?: ReactNode;
}

/** The gallery shows six cards at most, the path card among them; the rest is in "See all". */
const GALLERY_CARDS = 6;
const cardKey = (e: CatalogRow) => `${e.scope ?? ""}:${e.name}`;

/** Mine and Shared as kit Tags; an entry that is both shows both. */
function ScopeTags({ entry }: { entry: CatalogRow }) {
  if (!entry.scope) return null;
  return (
    <>
      {(entry.scope === "mine" || entry.alsoShared) && <Tag tone="brand" icon="person">{SCOPES.mine}</Tag>}
      {(entry.scope === "shared" || entry.alsoShared) && <Tag tone="info" icon="group">{SCOPES.shared}</Tag>}
    </>
  );
}

/** One pipeline of the catalog as a card: a native button that picks it. */
function PipelineCard({ entry, selected, onPick }: { entry: CatalogRow; selected: boolean; onPick: () => void }) {
  const at = `launch-card-at-${entry.name}`;
  return (
    <button type="button" className="launch-card" aria-pressed={selected} aria-label={`Use ${entryLabel(entry)}`} aria-describedby={at} onClick={onPick}>
      <CardBody entry={entry} at={at} />
    </button>
  );
}

/** The card's face: the engine's own logo, the name, the engine and version, then who owns it. */
export function CardBody({ entry, at }: { entry: CatalogRow; at: string }) {
  return (
    <>
      <span className="launch-card-top">
        <span className="launch-card-mark">
          <EngineMark engine={entry.engine} size={28} named />
        </span>
        <span className="launch-card-text">
          <span className="launch-card-name">{entryLabel(entry)}</span>
          <span className="launch-card-engine">
            {ENGINES[entry.engine]}
            {entry.revision && <span className="sp-mono">{` ${entry.revision}`}</span>}
          </span>
        </span>
      </span>
      {entry.scope && (
        <span className="launch-card-tags">
          <ScopeTags entry={entry} />
        </span>
      )}
      <span id={at} className="sp-sr">{where(entry)}</span>
    </>
  );
}

export function CatalogPicker({ data, failed, onRetry, chosen, onPick, pathOpen, onPath, onKeep, picked }: Props) {
  const [browsing, setBrowsing] = useState(false);
  const [query, setQuery] = useState("");
  const pick = (entry: CatalogItem, fromDialog = false) => {
    setBrowsing(false);
    onPick(entry, fromDialog);
  };
  const pathCard = (
    <button type="button" className="launch-card launch-card-path" aria-expanded={pathOpen} aria-controls="launch-path" onClick={onPath}>
      <span className="launch-card-top">
        <IconChip icon="folder" section="launch" />
        <span className="launch-card-text">
          <span className="launch-card-name">Path or Git repository</span>
          <span className="launch-card-engine">Not in the catalog</span>
        </span>
      </span>
    </button>
  );
  let note: ReactNode = null;
  let rows: CatalogRow[] = [];
  let matches: CatalogRow[] = [];
  const q = query.trim().toLowerCase();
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
    matches = q ? rows.filter((e) => searchText(e).toLowerCase().includes(q)) : rows;
  }
  const shown = matches.slice(0, GALLERY_CARDS - 1);
  return (
    <div className="launch-cat">
      {picked ?? (
        <>
      {rows.length > 0 && (
        <div className="launch-cat-bar">
          <TextInput
            type="search"
            className="sp-grow"
            aria-label="Search your catalog"
            placeholder="Search your catalog"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            leftSection={<Icon name="search" />}
          />
          <Button variant="default" leftSection={<Icon name="table" />} onClick={() => setBrowsing(true)}>Browse catalog</Button>
        </div>
      )}
      {note}
      <div className="launch-gallery" role="group" aria-label="Pipelines in your catalog">
        {shown.map((e) => (
          <PipelineCard key={cardKey(e)} entry={e} selected={e.name === chosen?.name} onPick={() => pick(e)} />
        ))}
        {pathCard}
      </div>
      {matches.length > shown.length && (
        <Button variant="default" className="launch-see-all" onClick={() => setBrowsing(true)}>
          See all {matches.length}
        </Button>
      )}
      {q && matches.length === 0 && <p role="status" className="sp-muted">No pipeline matches {query.trim()}.</p>}
      {onKeep && chosen && <Button variant="subtle" onClick={onKeep}>Keep {entryLabel(chosen)}</Button>}
        </>
      )}
      <Sheet opened={browsing} onClose={() => setBrowsing(false)} title="Browse catalog" focusTitle wide>
        {data && (
          <CatalogTable
            className="launch-browse"
            label="Catalog"
            items={mergeScopes(data.items)}
            storageKey="spectio.launch.browse.columns.v1"
            emptyLabel="Your catalog is empty"
            onRowClick={(e) => pick(e, true)}
            nameCell={(e) => (
              <button type="button" className="sp-cat-open" aria-label={`Pick ${e.name}`} onClick={() => pick(e, true)}>
                {entryLabel(e)}
              </button>
            )}
          />
        )}
      </Sheet>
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
