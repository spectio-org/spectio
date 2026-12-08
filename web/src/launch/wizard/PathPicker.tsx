import { Button, Modal, TextInput } from "@mantine/core";
import { type KeyboardEvent, createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { ApiError, type JSONSchema, type ModeChoice, type PathEntry, type PathListing, type RecentFolder, type SheetCheck, type PathTree, checkSheet, listPath, recentFolders, treePath } from "../../api";
import { Icon } from "../../icons";
import { bytes } from "../../runs/resources";
import { usePhone } from "../../shell/layout";
import { type Declared, countFiles, samplesByConvention } from "./inputs";

// Browse for a path parameter (next-wave T4; boards Proposal-LaunchInputs-J and -K): a large modal
// sheet over `GET /paths`, the folders of the runner that will run the launch, in three panes.
// Places: the runner's roots, then the folders of the last launches (`GET /paths:recent`). The
// list: a breadcrumb, a filter, folders first, sortable by name, size or date, the schema's
// mimetype or pattern as a hint (the files it does not match are muted, still choosable), and the
// keyboard: ↑↓ move, Enter opens a folder or chooses a file, Backspace goes up. Details: what the
// highlighted row holds — a file: whether the pattern matches and, for a samplesheet, the server's
// check (`POST /paths:sheet`); a folder: its files by the kinds the pipeline declares (else by
// extension), and the samples a
// catalog descriptor's convention finds (`GET /paths:tree`). On a phone the sheet is full screen,
// Places and Details open from buttons. Mantine's Modal is aria-modal and gives focus back.

export type PathKind = "file" | "dir" | "any";

/** The words of a refusal of `GET /paths`. */
export function pathProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return "The runner could not be asked.";
  if (error.slug === "path-outside") return "Outside the folders the runner lists: your home, the runs root, its allowed locations and /scratch/<you>.";
  if (error.slug === "path-unreadable") return "The runner's user cannot read it.";
  if (error.status === 404) return "Nothing there on the runner.";
  if (error.slug === "path-not-allowed") return "An absolute path, like /home/me/data.";
  if (error.slug === "not-a-sheet") return "Not a sheet: only .csv, .tsv, .yaml, .yml or .json files are read.";
  if (error.slug === "sheet-too-large") return "Over 256 KB: chosen as a path, not checked here. The run's own check still applies.";
  return error.message;
}

/** The pattern of a schema, as a RegExp; null when JavaScript cannot read it. */
function matcher(pattern: string | null | undefined): RegExp | null {
  if (!pattern) return null;
  try {
    return new RegExp(pattern, "u");
  } catch {
    return null;
  }
}

const day = (mtime: number | null) => (mtime === null ? "" : new Date(mtime * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" }));

/** The crumbs from the root to `path`: each with its full path. */
function crumbsOf(listing: PathListing): { label: string; path: string }[] {
  const rest = listing.path.slice(listing.root.length).split("/").filter(Boolean);
  const out = [{ label: listing.root, path: listing.root }];
  for (const part of rest) out.push({ label: part, path: `${out[out.length - 1].path.replace(/\/$/, "")}/${part}` });
  return out;
}

/** Where Browse opens when the field holds no absolute path: the pipeline's own folder for a local
 * pipeline (its data and samplesheets are there), else "" (the runner's home). Thomas, 2026-12-08:
 * an empty home was a puzzling first view. */
export const PathBase = createContext("");

/** A folder input's naming convention (a catalog descriptor), for the details pane's preview. */
export interface Convention {
  convention: string;
  mode: ModeChoice | null;
  modes: ModeChoice[];
  checks: { pattern: string; message: string }[];
}

/** What the details pane knows of one parameter: its sheet's schema, its folder convention. */
export interface PickerInfo {
  sheetSchema?: JSONSchema | null;
  convention?: Convention | null;
  /** The file kinds the pipeline declares for this input (`declaredFiles`): a folder's files are
   * counted by them, else by extension. */
  declared?: Declared[];
  /** An output folder (2026-12-08): it need not exist, so the field's own "Nothing there" check
   * is left out; the Output card says whether the runner can write or create it. */
  output?: boolean;
}

/** Each parameter's picker details, by key (inputs K): ParametersStep provides them. */
export const PickerDetails = createContext<(key: string) => PickerInfo>(() => ({}));

type SortBy = "name" | "size" | "date";

function sorted(entries: PathEntry[], by: SortBy, up: boolean): PathEntry[] {
  const sign = up ? 1 : -1;
  const key = (e: PathEntry) => (by === "size" ? (e.size ?? -1) : by === "date" ? (e.mtime ?? 0) : 0);
  return [...entries].sort((a, b) => {
    if (a.type !== b.type) return a.type === "dir" ? -1 : 1; // folders first, always
    const d = by === "name" ? a.name.localeCompare(b.name) : key(a) - key(b);
    return sign * (d || a.name.localeCompare(b.name));
  });
}

const SHEET_FILE = /\.(csv|tsv|ya?ml|json)$/i;

export function PathPicker({
  opened,
  onClose,
  onPick,
  start,
  kind,
  title,
  hint,
  pattern,
  info,
}: {
  opened: boolean;
  onClose: () => void;
  onPick: (path: string) => void;
  /** Where it opens: the field's value, its folder for a file; "" is the runner's home. */
  start: string;
  kind: PathKind;
  title: string;
  /** The schema's mimetype or pattern, in words. */
  hint?: string | null;
  /** The schema's pattern: the files it does not match are muted. */
  pattern?: string | null;
  /** The details pane's sheet schema and folder convention. */
  info?: PickerInfo;
}) {
  const phone = usePhone();
  const [listing, setListing] = useState<PathListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState(0);
  const [sort, setSort] = useState<{ by: SortBy; up: boolean }>({ by: "name", up: true });
  const [recent, setRecent] = useState<RecentFolder[]>([]);
  const [placesOpen, setPlacesOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const re = useMemo(() => matcher(pattern), [pattern]);

  function open(path: string, select?: string) {
    setError(null);
    setPlacesOpen(false);
    listPath(path)
      .then((found) => {
        if (found.type === "file") {
          // a file: its folder, the file selected
          return open(found.parent ?? found.root, found.path.split("/").pop());
        }
        setListing(found);
        setFilter("");
        const order = sorted(found.entries, sort.by, sort.up);
        setActive(Math.max(0, select ? order.findIndex((e) => e.name === select) : 0));
      })
      .catch((e: unknown) => {
        if (path && !listing) return open(""); // a start the runner refuses: its home
        setError(pathProblem(e));
      });
  }

  useEffect(() => {
    if (!opened) {
      setListing(null);
      return;
    }
    open(start);
    const controller = new AbortController();
    recentFolders(controller.signal).then(
      (r) => setRecent(r.items),
      () => setRecent([]),
    );
    return () => controller.abort();
    // `start` is read when the sheet opens only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const shown: PathEntry[] = useMemo(() => {
    const words = filter.trim().toLowerCase();
    const found = (listing?.entries ?? []).filter((e) => !words || e.name.toLowerCase().includes(words));
    return sorted(found, sort.by, sort.up);
  }, [listing, filter, sort]);
  const current = shown[Math.min(active, shown.length - 1)] ?? null;
  const fullPath = (e: PathEntry) => `${listing!.path.replace(/\/$/, "")}/${e.name}`;
  const pickable = (e: PathEntry | null) => !!e && (kind === "any" || e.type === kind);
  const roots = listing?.roots ?? [];
  const within = (path: string) => roots.some((r) => path === r || path.startsWith(`${r.replace(/\/$/, "")}/`));
  const recentShown = recent.filter((r) => within(r.path)).slice(0, 8);

  function choose(path: string) {
    onPick(path);
    onClose();
  }

  function enter(e: PathEntry | null) {
    if (!e) return;
    if (e.type === "dir") open(fullPath(e));
    else if (pickable(e)) choose(fullPath(e));
  }

  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.max(0, Math.min(shown.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
      setActive(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView?.({ block: "nearest" });
    } else if (event.key === "Enter") {
      event.preventDefault();
      enter(current);
    } else if (event.key === "Backspace" && listing?.parent) {
      event.preventDefault();
      open(listing.parent);
    }
  }

  function sortBy(by: SortBy) {
    setSort((old) => ({ by, up: old.by === by ? !old.up : by === "name" }));
  }

  // a folder is chosen by opening it, or by highlighting it when a folder is wanted; a file by
  // selecting it (a path of either kind: the file selected, else the open folder)
  const file = current?.type === "file" && pickable(current) ? fullPath(current) : null;
  const choice = kind === "file" ? file : kind === "dir" ? (listing?.path ?? null) : (file ?? listing?.path ?? null);
  const chooseLabel = choice && choice === listing?.path ? "Choose this folder" : "Choose";
  // the details pane follows the highlighted row; with none, the open folder
  const focus = current ? { path: fullPath(current), type: current.type, size: current.size, name: current.name } : listing ? { path: listing.path, type: "dir" as const, size: null, name: listing.path } : null;
  const sortHead = (by: SortBy, label: string) => (
    <span role="columnheader" aria-sort={sort.by === by ? (sort.up ? "ascending" : "descending") : "none"} className={`launch-picker-sort launch-picker-sort-${by}`}>
      <button type="button" onClick={() => sortBy(by)}>
        {label}
        {sort.by === by && <Icon name={sort.up ? "sortUp" : "sortDown"} size="mark" />}
      </button>
    </span>
  );

  const places = (
    <nav className="launch-picker-places" aria-label="Places" id={`${listId}-places`} data-open={!phone || placesOpen || undefined}>
      <h3>Roots</h3>
      <div className="launch-picker-roots" role="group" aria-label="Start from">
        {roots.map((r) => (
          <button key={r} type="button" className="launch-picker-root" aria-pressed={r === listing?.root} onClick={() => open(r)}>
            <Icon name="server" size="button" />
            <span>{r}</span>
          </button>
        ))}
      </div>
      {recentShown.length > 0 && (
        <>
          <h3>Recent</h3>
          <div className="launch-picker-roots" role="group" aria-label="Recent folders">
            {recentShown.map((r) => (
              <button key={r.path} type="button" className="launch-picker-root launch-picker-recent" onClick={() => open(r.path)} aria-label={`${r.path}, from ${r.pipeline ?? "a launch"}`}>
                <Icon name="clock" size="button" />
                <span>
                  <span className="launch-picker-recent-path">{r.path.replace(/^.*\/(?=[^/]+\/[^/]+$)/, "")}</span>
                  <span className="launch-picker-recent-from">{r.pipeline}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
    </nav>
  );

  return (
    <Modal.Root opened={opened} onClose={onClose} size="80%" centered fullScreen={phone}>
      <Modal.Overlay />
      <Modal.Content className="launch-picker" data-phone={phone || undefined}>
        <Modal.Header>
          {phone && (
            <button type="button" className="launch-picker-key" aria-label="Places" aria-expanded={placesOpen} aria-controls={`${listId}-places`} onClick={() => setPlacesOpen((o) => !o)}>
              <Icon name="server" size="button" />
            </button>
          )}
          <Modal.Title className="sp-sheet-title">{title}</Modal.Title>
          <Modal.CloseButton aria-label="Close" />
        </Modal.Header>
        <Modal.Body className="launch-picker-body">
          <p className="sp-muted launch-picker-about">
            The folders of the machine that runs this launch, as its runner reads them. Choosing a file only fills in its path:
            nothing is copied or uploaded, the run reads it where it is.
          </p>
          <div className="launch-picker-panes">
            {places}
            <div className="launch-picker-main">
              {listing && (
                <nav className="launch-picker-crumbs" aria-label="Folder">
                  {crumbsOf(listing).map((c, i, all) => (
                    <span key={c.path} className="launch-picker-crumb">
                      {i > 0 && <Icon name="chevronRight" size="mark" />}
                      <button type="button" aria-current={i === all.length - 1 ? "location" : undefined} onClick={() => open(c.path)}>
                        {c.label}
                      </button>
                    </span>
                  ))}
                </nav>
              )}
              <div className="launch-picker-tools">
                <TextInput
                  className="launch-picker-filter"
                  aria-label="Filter this folder"
                  placeholder="Filter this folder"
                  leftSection={<Icon name="search" size="button" />}
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.currentTarget.value);
                    setActive(0);
                  }}
                  onKeyDown={(e) => (e.key === "ArrowDown" || e.key === "Enter" ? onKey(e) : undefined)}
                />
                {hint && <span className="launch-picker-hint">{hint}</span>}
              </div>
              {error && (
                <p className="launch-picker-error" role="alert">
                  {error}
                </p>
              )}
              {listing && (
                <>
                  <div className="launch-picker-head" role="row" aria-label="Sort the list">
                    <span aria-hidden="true" />
                    {sortHead("name", "Name")}
                    {sortHead("size", "Size")}
                    {sortHead("date", "Modified")}
                  </div>
                  <ul
                    ref={listRef}
                    className="launch-picker-list"
                    role="listbox"
                    aria-label={`${listing.path}, folders first`}
                    tabIndex={0}
                    aria-activedescendant={current ? `${listId}-${shown.indexOf(current)}` : undefined}
                    onKeyDown={onKey}
                  >
                    {shown.length === 0 && <li className="launch-picker-empty">{filter ? "Nothing matches the filter." : "This folder is empty, or holds nothing you can read."}</li>}
                    {shown.map((e, i) => {
                      const dim = e.type === "file" && ((re && !re.test(e.name)) || kind === "dir");
                      return (
                        <li
                          key={e.name}
                          id={`${listId}-${i}`}
                          role="option"
                          aria-selected={i === active}
                          data-type={e.type}
                          data-dim={dim || undefined}
                          className="launch-picker-entry"
                          onClick={() => (e.type === "dir" ? open(fullPath(e)) : setActive(i))}
                          onDoubleClick={() => e.type === "file" && enter(e)}
                        >
                          <Icon name={e.type === "dir" ? "folder" : "file"} size="button" />
                          <span className="launch-picker-name">
                            {e.name}
                            {e.type === "dir" ? "/" : ""}
                          </span>
                          <span className="launch-picker-size">{e.type === "file" ? bytes(e.size) : ""}</span>
                          <span className="launch-picker-date">{day(e.mtime)}</span>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
            {focus && (
              <Details
                id={`${listId}-details`}
                focus={focus}
                re={re}
                info={info}
                phone={phone}
                open={detailsOpen}
                onToggle={() => setDetailsOpen((o) => !o)}
              />
            )}
          </div>
          <div className="launch-picker-foot">
            <p className="sp-muted">
              {listing ? `${listing.entries.length} ${listing.entries.length === 1 ? "entry" : "entries"}${listing.truncated ? ", the first 1,000 only: open a subfolder" : ""}` : "Asking the runner…"} · ↑↓ move, Enter opens or chooses, Backspace goes up
            </p>
            <Button variant="default" onClick={onClose}>
              Cancel
            </Button>
            <Button disabled={!choice} onClick={() => choice && choose(choice)}>
              {chooseLabel}
            </Button>
          </div>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}

/** The tree of a folder, asked after a short pause (the highlight moves with the arrows). */
function useTree(path: string | null): { tree: PathTree | null; error: string | null } {
  const [found, setFound] = useState<{ path: string; tree: PathTree | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      treePath(path, controller.signal).then(
        (tree) => setFound({ path, tree, error: null }),
        (e: unknown) => controller.signal.aborted || setFound({ path, tree: null, error: pathProblem(e) }),
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [path]);
  return found && found.path === path ? found : { tree: null, error: null };
}

/** The server's check of a sheet file, asked after a short pause. */
export function useSheetCheck(path: string | null, schema: JSONSchema | null | undefined, kind: "sheet" | "pep" = "sheet"): { check: SheetCheck | null; error: string | null; busy: boolean } {
  const [found, setFound] = useState<{ key: string; check: SheetCheck | null; error: string | null } | null>(null);
  const key = path ? JSON.stringify([path, kind, schema ?? null]) : null;
  useEffect(() => {
    if (!path || !key) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      checkSheet(path, schema ?? null, kind, controller.signal).then(
        (check) => setFound({ key, check, error: null }),
        (e: unknown) => controller.signal.aborted || setFound({ key, check: null, error: pathProblem(e) }),
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `key` holds the path, the kind and the schema
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return { check: null, error: null, busy: false };
  return found && found.key === key ? { ...found, busy: false } : { check: null, error: null, busy: true };
}

function Details({
  id,
  focus,
  re,
  info,
  phone,
  open,
  onToggle,
}: {
  id: string;
  focus: { path: string; type: "dir" | "file"; size: number | null; name: string };
  re: RegExp | null;
  info?: PickerInfo;
  phone: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const dir = focus.type === "dir";
  const { tree, error: treeError } = useTree(dir ? focus.path : null);
  const sheet = !dir && info?.sheetSchema !== undefined && SHEET_FILE.test(focus.name);
  const { check, error: sheetError, busy } = useSheetCheck(sheet ? focus.path : null, info?.sheetSchema);
  const counts = tree ? countFiles(tree.entries, info?.declared ?? []) : null;
  const conv = info?.convention;
  const found = tree && conv ? samplesByConvention(tree.entries, conv.convention, conv.mode, conv.modes, conv.checks) : null;
  const ready = found ? found.samples.filter((s) => s.cells > 0) : [];
  const summary = dir
    ? counts
      ? found && ready.length > 0
        ? `${ready.length} samples · ${ready.reduce((n, s) => n + s.cells, 0)} items`
        : [`${counts.files} files`, ...counts.by.slice(0, 2).map((b) => `${b.n} ${b.label}`)].join(" · ")
      : "Counting…"
    : check
      ? `${check.row_count} rows · ${check.errors.length + check.files.length} to fix`
      : bytes(focus.size);
  const body = (
    <>
      <div>
        <h3 className="launch-picker-dname">{dir ? `${focus.name.split("/").pop() || focus.name}/` : focus.name}</h3>
        <span className="sp-muted launch-picker-dmeta">{dir ? "folder" : `file · ${bytes(focus.size)}`}</span>
      </div>
      {!dir && re && (
        <span className="launch-path-check" data-ok={re.test(focus.name) || undefined}>
          <Icon name={re.test(focus.name) ? "check" : "warn"} size="mark" />
          {re.test(focus.name) ? "Fits the pattern" : "Does not fit the pattern"}
        </span>
      )}
      {sheet && <SheetSummary check={check} error={sheetError} busy={busy} />}
      {dir && treeError && <p className="launch-picker-error">{treeError}</p>}
      {dir && counts && (
        <>
          <div className="launch-picker-tiles" aria-label="Files inside, two levels down">
            {[["files", counts.files] as const, ...counts.by.map((b) => [b.label, b.n] as const)].map(([label, n]) => (
              <span key={label} className="launch-picker-tile" data-zero={n === 0 || undefined}>
                <b>{n}</b>
                <span>{label}</span>
              </span>
            ))}
          </div>
          {found && conv && (
            <>
              <p className="launch-picker-sec">{`By the convention${conv.mode ? ` · ${conv.mode.label}` : ""}`}</p>
              {found.samples.length === 0 ? (
                <p className="sp-muted">No sample folder here.</p>
              ) : (
                <ul className="launch-picker-samples">
                  {found.samples.map((s) => (
                    <li key={s.sample}>
                      <span className="sp-mono">{s.sample || "(this folder)"}</span>
                      <span className="sp-muted">{s.cells ? `${s.cells} items` : s.otherMode ? `${s.otherMode} only` : "nothing"}</span>
                    </li>
                  ))}
                </ul>
              )}
              <FolderWarnings samples={found.samples} warnings={found.warnings} />
            </>
          )}
          <p className="sp-muted launch-picker-dnote">{`Counted on the runner, 2 levels down${tree?.truncated ? ", cut at 5,000 entries" : ""}.`}</p>
        </>
      )}
    </>
  );
  if (phone) {
    return (
      <section className="launch-picker-sum" aria-label="Selection">
        <span className="launch-picker-sum-t">{`${focus.name.split("/").pop() || focus.name} · ${summary}`}</span>
        <button type="button" className="launch-picker-sum-b" aria-expanded={open} aria-controls={id} onClick={onToggle}>
          {open ? "Hide details" : "Details"}
        </button>
        {open && (
          <div id={id} className="launch-picker-details">
            {body}
          </div>
        )}
      </section>
    );
  }
  return (
    <aside id={id} className="launch-picker-details" aria-label={`Selection: ${focus.name}`}>
      {body}
    </aside>
  );
}

/** A folder input's warnings: missing indexes, one-mate cells, another mode's folder, names. */
export function FolderWarnings({ samples, warnings }: { samples: ReturnType<typeof samplesByConvention>["samples"]; warnings: string[] }) {
  const lines = [
    ...samples.filter((s) => s.noIndex.length).map((s) => `${s.sample}: ${s.noIndex.length} without index (${s.noIndex.slice(0, 2).join(", ")}${s.noIndex.length > 2 ? ", …" : ""})`),
    ...samples.filter((s) => s.unpaired.length).map((s) => `${s.sample}: ${s.unpaired.length} items with one file of their pair`),
    ...samples.filter((s) => s.otherMode).map((s) => `${s.sample} holds ${s.otherMode} only: switch the mode, or leave it out`),
    ...warnings.slice(0, 5),
  ];
  if (!lines.length) return null;
  return (
    <ul className="launch-warns" aria-label="Warnings">
      {lines.map((w) => (
        <li key={w}>
          <Icon name="warn" size="mark" />
          <span>{w}</span>
        </li>
      ))}
    </ul>
  );
}

/** The server's check of a sheet, in a few lines: rows, the errors, the missing files. */
export function SheetSummary({ check, error, busy }: { check: SheetCheck | null; error: string | null; busy: boolean }) {
  if (busy) return <p className="sp-muted launch-sheet-checking">Checking the sheet…</p>;
  if (error) return <p className="launch-picker-error">{error}</p>;
  if (!check) return null;
  const problems = [
    ...check.errors.map((e) => `${e.row === null ? "the sheet" : `row ${e.row}`}${e.column ? ` · ${e.column}` : ""}: ${e.message}${e.blocking ? "" : " (warning)"}`),
    ...check.files.map((f) => `row ${f.row} · ${f.column}: ${f.state === "outside" ? "outside the runner's folders" : "missing file"}${f.blocking ? "" : " (warning)"}`),
  ];
  return (
    <div className="launch-sheet-check" role="status">
      <p>
        <b>{`${check.row_count} rows`}</b>
        {check.columns.length > 0 && ` · ${check.columns.join(", ")}`}
      </p>
      {problems.length === 0 ? (
        <span className="launch-path-check" data-ok>
          <Icon name="check" size="mark" />
          Every row fits the sheet's schema
        </span>
      ) : (
        <ul className="launch-warns" data-bad>
          {problems.slice(0, 6).map((p) => (
            <li key={p}>
              <Icon name="alert" size="mark" />
              <span>{p}</span>
            </li>
          ))}
          {problems.length > 6 && <li>{`… ${problems.length - 6} more`}</li>}
        </ul>
      )}
    </div>
  );
}

/** The picker details of a parameter, from the provider. */
export const usePickerInfo = (key: string): PickerInfo => useContext(PickerDetails)(key);

/** What the runner says of a typed or pasted path: a readable file with its size, a folder, or why
 * not; checked through `GET /paths`, as Browse lists. */
export function usePathCheck(value: string, kind: PathKind): { word: string; ok: boolean } | null {
  const [found, setFound] = useState<{ word: string; ok: boolean } | null>(null);
  useEffect(() => {
    const path = value.trim();
    if (!path.startsWith("/")) {
      setFound(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      listPath(path, controller.signal)
        .then((l) => {
          if (l.type === "dir") setFound(kind === "file" ? { word: "A folder, not a file", ok: false } : { word: "A folder the runner can read", ok: true });
          else setFound(kind === "dir" ? { word: "A file, not a folder", ok: false } : { word: `A file the runner can read · ${bytes(l.size)}`, ok: true });
        })
        .catch((e: unknown) => controller.signal.aborted || setFound({ word: pathProblem(e), ok: false }));
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [value, kind]);
  return found;
}
