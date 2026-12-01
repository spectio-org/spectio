import "../runs/runs.css";
import "./compute.css";
import { Button, Drawer, Modal } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { Fragment, type ReactNode, useEffect, useState } from "react";
import { ApiError } from "../api";
import { usePageCrumb } from "../shell/crumb";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { FormError } from "../shell/ui";
import { Icon, type IconName } from "../icons";
import { label } from "../environments/fields";
import { copyName } from "./fields";

// The form pages of Compute and of Profiles (FU-P3-86f, #408; ui-spec §4.8.1; boards
// LiteEnvironmentEdit): the form's page, and the pieces the Compute workspace shares (Delete's
// dialog, the "waits" buttons, the focus after a save). The two differ in their form; `Kind`
// holds the difference.

export interface Item {
  name: string;
  label: string | null;
  builtin: boolean;
  etag: string;
}

/** What differs between the Compute forms and the Profile forms. */
export interface Kind<T extends Item> {
  /** The item pages' base: `<path>/new`, `<path>/<name>`. */
  path: "/compute" | "/compute/profiles";
  /** "compute", "profile": for the sentences. */
  noun: string;
  nounPlural: string;
  /** The page head's tile: the profile's sliders; absent, the section's. */
  headIcon?: IconName;
  newLabel: string;
  sub: string;
  /** In the row labels, so a profile's differ from a compute's: "Edit profile gpu". */
  tag: "" | "profile ";
  /** The id prefix of an item's heading or row in the workspace. */
  idPrefix: "c" | "p";
  /** Under the Delete dialog's first line. */
  deleteNote: string;
  list: (signal?: AbortSignal) => Promise<{ items: T[] }>;
  get: (name: string) => Promise<T>;
  remove: (name: string, etag: string) => Promise<null>;
  /** The compute the workspace selects when it opens again. */
  owner: (item: T) => string;
  /** The form, prefilled from `item` (an edit or a duplicate) or empty. */
  form: (p: {
    item: T | null;
    duplicate: { name: string; clearLabel: boolean } | null;
    etag: string | null;
    readOnly: boolean;
    onSaved: (saved: T) => void;
    onCancel: () => void;
    onReload: () => void;
  }) => ReactNode;
}

/** What the workspace says and focuses when it opens next: after Save, "Saved <name>"; after Cancel,
 * the opener (its label: "Edit <name>", "New compute"), else the element with that id. */
let next: { focus: string | null; say: string; opener?: string } | null = null;
export const takeNext = () => {
  const n = next;
  next = null;
  return n;
};

type View = { view?: "table" | "cards" };
/** `?view=table|cards` (FU-P3-111): the Catalog list's view, the table when absent. */
export const listSearch = (search: Record<string, unknown>): View => (search.view === "table" || search.view === "cards" ? { view: search.view } : {});

/** The new-and-duplicate route's `?from=<name>`. */
export const fromSearch = (search: Record<string, unknown>): { from?: string } =>
  typeof search.from === "string" && /^[a-z][a-z0-9-]{0,31}$/.test(search.from) ? { from: search.from } : {};
/** A new profile's `?compute=<name>` (the selected compute) and its `?from=<name>`. */
export const profileNewSearch = (search: Record<string, unknown>): { from?: string; compute?: string } => ({
  ...fromSearch(search),
  ...(typeof search.compute === "string" && search.compute.length <= 64 ? { compute: search.compute } : {}),
});

/** A built-in stays read only: its Duplicate is "Duplicate to edit". */
export const duplicateWords = (item: Pick<Item, "builtin">) => (item.builtin ? "Duplicate to edit" : "Duplicate");
/** A row's button label, naming the row: "Edit embl-slurm", "Delete profile gpu-h100". */
export const rowLabel = (kind: Pick<Kind<Item>, "tag">, verb: string, name: string) => `${verb} ${kind.tag}${name}`;

export const FILE_LINES: Record<string, (noun: string, path: string, detail: string) => string> = {
  refused: (_n, p, d) => `Spectio does not read ${p}: ${d}. Fix it with the command shown; Spectio will not change it.`,
  invalid: (n, p, d) => `${p} has a mistake: ${d}. Only the built-in ${n} are listed until it is fixed.`,
  unreachable: (n) => `Spectio cannot read the cluster's files right now. Only the built-in ${n} are listed.`,
};
export const WAITS: Record<string, string> = {
  refused: "Waits until the file can be read",
  invalid: "Waits until the mistake in the file is fixed",
  unreachable: "Waits until the cluster's files can be read",
};
/** An error as the page shows it: the known 412s in words, else the message. */
const problem = (e: Error, noun: string) => {
  if (!(e instanceof ApiError)) return e.message;
  if (e.status === 412) return `This ${noun} changed in another tab.`;
  return e.slug?.endsWith("-file-changed") ? "The file changed on disk since this page read it." : e.message;
};
export const itemId = (kind: Pick<Kind<Item>, "idPrefix">, name: string) => `env-${kind.idPrefix}-${name}`;
const byLabel = (label: string) =>
  [...document.querySelectorAll<HTMLElement>("a, button")].find((el) => (el.getAttribute("aria-label") ?? el.textContent) === label);
export const focusAfter = (id: string | null, opener?: string) =>
  requestAnimationFrame(() => ((opener && byLabel(opener)) || document.getElementById(id ?? "") || document.querySelector("h1"))?.focus());

/** A link or, while the file is not usable, a button described by why it waits (§4.6 pattern). */
export function Waiting({ why, to, children, primary, icon, ...rest }: { why: string | null; to: string; children: string; primary?: boolean; icon?: IconName; "aria-label"?: string; id?: string }) {
  const look = { variant: primary ? "filled" : "default", leftSection: icon && <Icon name={icon} /> };
  if (!why) return <Button component={Link} to={to} {...look} {...rest}>{children}</Button>;
  return <Button {...look} aria-disabled data-disabled aria-describedby="env-waits" {...rest}>{children}</Button>;
}
export const waits = (why: string | null) => (why ? { "aria-disabled": true, "data-disabled": true, "aria-describedby": "env-waits" } : {});

/** Delete asks first: a dialog, a bottom sheet on the phone; a 412 or a file change in place, with Reload. */
export function DeleteAsk({ item, kind, onClose, onDeleted, onReload }: { item: Item | null; kind: Pick<Kind<Item>, "noun" | "remove" | "deleteNote">; onClose: () => void; onDeleted: () => void; onReload: () => void }) {
  const phone = usePhone();
  const [error, setError] = useState<string | null>(null);
  const close = () => (setError(null), onClose());
  const body = item && (
    <>
      <p>Runs that used it keep their settings. {kind.deleteNote}</p>
      {error && <FormError>{error}</FormError>}
      <div className="sp-actions">
        <Button variant="default" data-autofocus onClick={close}>Cancel</Button>
        {error ? (
          <Button variant="default" onClick={() => (close(), onReload())}>Reload</Button>
        ) : (
          <Button color="failed" leftSection={<Icon name="trash" />} onClick={() => kind.remove(item.name, item.etag).then(onDeleted, (e: Error) => setError(problem(e, kind.noun)))}>
            Delete {item.name}
          </Button>
        )}
      </div>
    </>
  );
  const props = { opened: !!item, onClose: close, title: item && `Delete ${item.name}?`, returnFocus: true };
  return phone ? (
    <Drawer {...props} position="bottom" classNames={{ content: "sp-bottom-sheet", title: "sp-sheet-title" }}>{body}</Drawer>
  ) : (
    <Modal {...props} centered>{body}</Modal>
  );
}

/** `<path>/new` (`?from=<name>` to duplicate) and `<path>/<name>`. */
export function ManagedItem<T extends Item>({ kind, name, from, back }: { kind: Kind<T>; name: string | null; from?: string; back?: string }) {
  const navigate = useNavigate();
  const phone = usePhone();
  const [item, setItem] = useState<T | null>(null);
  const [taken, setTaken] = useState<string[]>([]);
  const [failed, setFailed] = useState<{ missing: boolean; text: string } | null>(null);
  const [round, setRound] = useState(0);
  const [asking, setAsking] = useState(false);
  const wanted = name ?? from ?? null;
  usePageCrumb(name ?? kind.newLabel);
  // New, Edit and Duplicate open with focus on the page's heading (§4.8.1, inbox #146 item 10)
  const ready = !wanted || !!item || !!failed;
  useEffect(() => {
    if (ready) document.querySelector<HTMLElement>("h1")?.focus();
  }, [ready]);
  useEffect(() => {
    // A duplicate reads the list too, for a name nothing has (FU-P3-111); without it, `<name>-copy`.
    if (!wanted) return;
    const names = name ? Promise.resolve([]) : kind.list().then((l) => l.items.map((i) => i.name), () => []);
    Promise.all([kind.get(wanted), names]).then(([found, all]) => (setTaken(all), setItem(found)), (e: Error) =>
      setFailed(e instanceof ApiError && e.status === 404 ? { missing: true, text: `No ${kind.noun} named ${wanted}` } : { missing: false, text: e.message }),
    );
  }, [kind, name, wanted, round]);
  const reload = () => setRound((r) => r + 1);
  /** Back to the workspace, on `select` (a compute's name) when there is one. */
  const toList = (say: string, focus: string | null, select?: string, opener?: string) => (
    (next = { focus, say, opener }), navigate({ to: "/compute", search: select ? { c: select } : {} })
  );
  const owner = (i: T | null) => (i ? kind.owner(i) : back);
  const opener = name ? rowLabel(kind, "Edit", name) : from ? rowLabel(kind, duplicateWords({ builtin: !!item?.builtin }), from) : kind.newLabel;
  if (failed?.missing) {
    return (
      <div className="sp-page">
        <h1 className="sp-page-title" tabIndex={-1}>{failed.text}</h1>
        <p>It may have been deleted in another tab. <Link to="/compute">All computes</Link></p>
      </div>
    );
  }
  if (failed) {
    return (
      <div className="sp-page">
        <PageHead section="environments" title={name ?? kind.newLabel} />
        <ErrorPanel onRetry={() => (setFailed(null), reload())}>{wanted} could not be read. {failed.text}</ErrorPanel>
      </div>
    );
  }
  if (wanted && !item) return <SkeletonRows label={`Loading ${kind.nounPlural}…`} />;
  const builtin = !!(name && item?.builtin);
  // A duplicate gets a new name, `<name>-copy` (FU-P3-111); a built-in's label ("SLURM (from spectio init)") is not copied.
  const duplicate = item && !name ? { name: copyName(item.name, taken), clearLabel: item.builtin } : null;
  const duplicateLink = name && `${kind.path}/new?from=${encodeURIComponent(name)}`;
  // Duplicate here does not wait while the file is not usable (§4.8.1, inbox #141): this page does
  // not read the file's state; the create form's Save then gets 409 `...-file-unusable`.
  const more = phone && name && item && (
    <div role="group" aria-labelledby="env-more" className="sp-env-more">
      <h2 id="env-more">More for this {kind.noun}</h2>
      <Button component={Link} to={duplicateLink as string} variant="default" fullWidth>{duplicateWords(item)} {kind.tag}{name}</Button>
      {!item.builtin && <Button variant="default" fullWidth onClick={() => setAsking(true)}>Delete {kind.tag}{name}</Button>}
      <DeleteAsk item={asking ? item : null} kind={kind} onClose={() => setAsking(false)} onDeleted={() => toList(`Deleted ${name}`, null, kind.idPrefix === "p" ? owner(item) : undefined)} onReload={reload} />
    </div>
  );
  return (
    <div className="sp-page">
      <PageHead
        section="environments"
        title={name ? label(item!) : kind.newLabel}
        icon={kind.headIcon}
        sub={kind.sub}
        secondary={builtin && !phone ? [<Button component={Link} to={duplicateLink as string} variant="default" aria-label={rowLabel(kind, "Duplicate to edit", name as string)}>Duplicate to edit</Button>] : undefined}
      />
      <Fragment key={`${round}:${item?.etag ?? ""}`}>
      {kind.form({
        item,
        duplicate,
        etag: name ? (item?.etag ?? null) : null,
        readOnly: builtin,
        onSaved: (saved) => toList(`Saved ${saved.name}`, itemId(kind, saved.name), kind.owner(saved)),
        onCancel: () => toList("", itemId(kind, wanted ?? ""), owner(item), opener),
        onReload: reload,
      })}
      </Fragment>
      {more}
    </div>
  );
}
