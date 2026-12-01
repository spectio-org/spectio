import "../catalog/catalog.css";
import { Button, Drawer, Modal, Skeleton, TextInput } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";
import type { CatalogItem, CatalogList as List } from "../api";
import { CatalogForm, type Draft, fromItem } from "../catalog/CatalogForm";
import { waitsFor } from "../catalog/CatalogList";
import { CatalogTable } from "../catalog/CatalogTable";
import { ScopeBadge } from "../catalog/ScopeBadge";
import { ENGINES, type CatalogRow, defaultsLine, entryLabel, mergeScopes, searchText, where } from "../catalog/entry";
import { Icon } from "../icons";
import { EngineMark } from "../shell/EngineMark";
import { usePhone } from "../shell/layout";

// The catalog at Launch (FU-P3-87e; ui-spec §4.7.1 "At Launch"): a gallery of the catalog's
// pipelines to pick from, a searchable table of them in a dialog, a last card for a path or a
// repository typed by hand, and Save to catalog in a dialog (a full-height sheet on the phone).
// Choosing an entry only tells the form; Launch fills its fields and Load inspects.

const FILE_LINES: Record<string, string> = {
  refused: "Spectio does not read your catalog file: see the catalog",
  invalid: "Your catalog file has a mistake: see the catalog",
  unreachable: "Your catalog cannot be read right now",
};
/** "From the catalog: rnaseq-test · profile test · parameters from conf/test.yaml" */
const entryLine = (e: CatalogItem) => ["From the catalog: " + e.name, defaultsLine(e)].filter(Boolean).join(" · ");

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
  chosen: CatalogItem | null;
  /** An entry's name, or null for None. */
  onChoose: (name: string | null) => void;
  /** Clear and start empty. */
  onClear: () => void;
  /** Under the entry line: what the params file filled and left out. */
  children?: ReactNode;
}

const focusLocation = () => document.getElementById("launch-location")?.focus();
/** The gallery shows six cards at most, the path card among them; the rest is in "See all". */
const GALLERY_CARDS = 6;
const cardKey = (e: CatalogRow) => `${e.scope ?? ""}:${e.name}`;

/** One pipeline of the catalog as a card: a native button that picks it. */
function PipelineCard({ entry, selected, onPick }: { entry: CatalogRow; selected: boolean; onPick: () => void }) {
  const at = `launch-card-at-${entry.name}`;
  return (
    <button type="button" className="launch-card" aria-pressed={selected} aria-label={`Use ${entryLabel(entry)}`} aria-describedby={at} onClick={onPick}>
      <CardBody entry={entry} at={at} />
    </button>
  );
}

function CardBody({ entry, at }: { entry: CatalogRow; at: string }) {
  return (
    <>
      <span className="launch-card-top">
        <EngineMark engine={entry.engine} size={18} named />
        <span className="launch-card-engine">{ENGINES[entry.engine]}</span>
        {entry.scope && <ScopeBadge scope={entry.scope} alsoShared={entry.alsoShared} className="launch-card-scope" />}
      </span>
      <span className="launch-card-name">{entryLabel(entry)}</span>
      <span id={at} className="sp-mono launch-card-at">{where(entry)}</span>
    </>
  );
}

export function CatalogPicker({ data, failed, onRetry, chosen, onChoose, onClear, children }: Props) {
  const [browsing, setBrowsing] = useState(false);
  const [changing, setChanging] = useState(false);
  const [query, setQuery] = useState("");
  const change = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);
  const pick = (entry: CatalogItem, fromDialog = false) => {
    setChanging(false);
    setBrowsing(false);
    refocus.current = fromDialog;
    if (entry.name !== chosen?.name) onChoose(entry.name);
  };
  // after a pick in the dialog, its opener is gone: the focus goes to the selected card's Change
  useEffect(() => {
    if (!refocus.current || !chosen || changing || browsing) return;
    refocus.current = false;
    const t = setTimeout(() => change.current?.focus(), 250);
    return () => clearTimeout(t);
  }, [chosen, changing, browsing]);
  const edit = <Link to="/catalog" className="launch-cat-edit">Edit the catalog</Link>;
  let body: ReactNode;
  if (failed) {
    body = (
      <div className="launch-env-state">
        <p className="sp-alert">The catalog could not be read.</p>
        <Button variant="default" onClick={onRetry}>Retry</Button>
      </div>
    );
  } else if (!data) {
    body = (
      <div className="launch-env-state" aria-busy="true">
        <p className="sp-muted">Loading the catalog…</p>
        <Skeleton height={58} />
      </div>
    );
  } else if (data.file && FILE_LINES[data.file.state]) {
    body = (
      <div className="launch-cat-row">
        <p className="sp-note">
          {FILE_LINES[data.file.state]}{" "}
          {data.file.state === "unreachable" && <Button variant="default" onClick={onRetry}>Retry</Button>}
        </p>
        {edit}
      </div>
    );
  } else if (data.items.length === 0) {
    body = (
      <p role="status">
        Your catalog is empty. <Link to="/catalog/new">Add a pipeline</Link>
      </p>
    );
  } else {
    const q = query.trim().toLowerCase();
    const rows = mergeScopes(data.items);
    const matches = q ? rows.filter((e) => searchText(e).toLowerCase().includes(q)) : rows;
    const shown = matches.slice(0, GALLERY_CARDS - 1);
    body = chosen && !changing ? (
      <>
        <div className="launch-picked">
          <div className="launch-card" data-selected>
            <CardBody entry={rows.find((r) => r.name === chosen.name) ?? chosen} at="launch-picked-at" />
            <span className="launch-card-check"><Icon name="check" /></span>
          </div>
          <div className="launch-picked-actions">
            <Button variant="default" ref={change} onClick={() => setChanging(true)}>Change</Button>
            <Button variant="subtle" onClick={onClear}>Clear and start empty</Button>
            {edit}
          </div>
        </div>
        <p role="status" className="sp-muted">{entryLine(chosen)}</p>
      </>
    ) : (
      <>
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
          {edit}
        </div>
        <div className="launch-gallery" role="group" aria-label="Pipelines in your catalog">
          {shown.map((e) => (
            <PipelineCard key={cardKey(e)} entry={e} selected={e.name === chosen?.name} onPick={() => pick(e)} />
          ))}
          <button type="button" className="launch-card launch-card-path" onClick={focusLocation}>
            <span className="launch-card-top">
              <Icon name="folder" />
              <span className="launch-card-engine">Not in the catalog</span>
            </span>
            <span className="launch-card-name">Path or Git repository</span>
            <span className="launch-card-at">Type it in Pipeline, below</span>
          </button>
        </div>
        {matches.length > shown.length && (
          <Button variant="default" className="launch-see-all" onClick={() => setBrowsing(true)}>
            See all {matches.length}
          </Button>
        )}
        {q && matches.length === 0 && <p role="status" className="sp-muted">No pipeline matches {query.trim()}.</p>}
        {changing && chosen && <Button variant="subtle" onClick={() => setChanging(false)}>Keep {entryLabel(chosen)}</Button>}
      </>
    );
  }
  return (
    <div className="launch-cat">
      {body}
      {children}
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
