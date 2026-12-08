import { Button, Modal, TextInput } from "@mantine/core";
import { type KeyboardEvent, createContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { ApiError, type PathEntry, type PathListing, listPath } from "../../api";
import { Icon } from "../../icons";
import { bytes } from "../../runs/resources";
import { usePhone } from "../../shell/layout";

// Browse for a path parameter (next-wave T4; board Proposal-LaunchInputs-J): a modal sheet over
// `GET /paths`, the folders of the runner that will run the launch. A breadcrumb from the root, the
// roots as chips, a filter, folders first, the schema's mimetype or pattern as a hint (the files it
// does not match are muted, still choosable), and the keyboard: ↑↓ move, Enter opens a folder or
// chooses a file, Backspace goes up. Mantine's Modal is aria-modal and gives focus back to Browse.

export type PathKind = "file" | "dir" | "any";

/** The words of a refusal of `GET /paths`. */
export function pathProblem(error: unknown): string {
  if (!(error instanceof ApiError)) return "The runner could not be asked.";
  if (error.slug === "path-outside") return "Outside the folders the runner lists: your home, the runs root, its allowed locations and /scratch/<you>.";
  if (error.slug === "path-unreadable") return "The runner's user cannot read it.";
  if (error.status === 404) return "Nothing there on the runner.";
  if (error.slug === "path-not-allowed") return "An absolute path, like /home/me/data.";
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

export function PathPicker({
  opened,
  onClose,
  onPick,
  start,
  kind,
  title,
  hint,
  pattern,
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
}) {
  const phone = usePhone();
  const [listing, setListing] = useState<PathListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const re = useMemo(() => matcher(pattern), [pattern]);

  function open(path: string, select?: string) {
    setError(null);
    listPath(path)
      .then((found) => {
        if (found.type === "file") {
          // a file: its folder, the file selected
          return open(found.parent ?? found.root, found.path.split("/").pop());
        }
        setListing(found);
        setFilter("");
        setActive(Math.max(0, select ? found.entries.findIndex((e) => e.name === select) : 0));
      })
      .catch((e: unknown) => {
        if (path && !listing) return open(""); // a start the runner refuses: its home
        setError(pathProblem(e));
      });
  }

  useEffect(() => {
    if (opened) open(start);
    else setListing(null);
    // `start` is read when the sheet opens only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);

  const shown: PathEntry[] = useMemo(() => {
    const words = filter.trim().toLowerCase();
    return (listing?.entries ?? []).filter((e) => !words || e.name.toLowerCase().includes(words));
  }, [listing, filter]);
  const current = shown[Math.min(active, shown.length - 1)] ?? null;
  const fullPath = (e: PathEntry) => `${listing!.path.replace(/\/$/, "")}/${e.name}`;
  const pickable = (e: PathEntry | null) => !!e && (kind === "any" || e.type === kind);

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

  // a folder is chosen by opening it; a file by selecting it (a path of either kind: the file
  // selected, else the open folder)
  const file = current?.type === "file" && pickable(current) ? fullPath(current) : null;
  const choice = kind === "file" ? file : kind === "dir" ? (listing?.path ?? null) : (file ?? listing?.path ?? null);
  const chooseLabel = choice && choice === listing?.path ? "Choose this folder" : "Choose";

  return (
    <Modal.Root opened={opened} onClose={onClose} size="lg" centered fullScreen={phone}>
      <Modal.Overlay />
      <Modal.Content className="launch-picker">
        <Modal.Header>
          <Modal.Title className="sp-sheet-title">{title}</Modal.Title>
          <Modal.CloseButton aria-label="Close" />
        </Modal.Header>
        <Modal.Body>
          <p className="sp-muted launch-picker-about">
            The folders of the machine that runs this launch, as its runner reads them. Choosing a file only fills in its path:
            nothing is copied or uploaded, the run reads it where it is.
          </p>
          {listing && listing.roots.length > 1 && (
            <div className="launch-picker-roots" role="group" aria-label="Start from">
              {listing.roots.map((r) => (
                <button key={r} type="button" className="launch-picker-root" aria-pressed={r === listing.root} onClick={() => open(r)}>
                  {r}
                </button>
              ))}
            </div>
          )}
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
          )}
          <div className="launch-picker-foot">
            <p className="sp-muted">
              {listing ? `${listing.entries.length} entries${listing.truncated ? ", the first 1,000 only: open a subfolder" : ""}` : "Asking the runner…"} · ↑↓ move, Enter opens or chooses, Backspace goes up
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
