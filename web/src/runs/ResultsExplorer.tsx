import { useEffect, useState } from "react";
import { type ApiError, type Results, listResults } from "../api";
import { SkeletonRows } from "../shell/States";
import { CopyButton } from "./CopyMenu";
import { OFFLINE, type Sort, join } from "./explorer";
import { Crumbs, Listing } from "./ResultsBrowser";

// "Browse all results", the Results tab's explorer (board Proposal-Results-H, part 4): the results
// browser's listing in place, one folder at a time under a breadcrumb of buttons, with Copy path.
// A folder card or a crumb opens a folder here; a file still opens its preview page, an HTML file
// the report viewer. `target` is the folder asked from outside (a folder card); each new `n`
// opens it, even when it is the folder already shown.

export interface ExplorerTarget {
  path: string;
  n: number;
}

export function ResultsExplorer({ id, root, target }: { id: string; root: Results; target: ExplorerTarget }) {
  const [path, setPath] = useState(target.path);
  const [listing, setListing] = useState<Results | null>(target.path === "" ? root : null);
  const [error, setError] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("name");
  useEffect(() => setPath(target.path), [target.n]);
  useEffect(() => {
    setError(null);
    if (path === "") {
      setListing(root);
      return;
    }
    setListing(null);
    const controller = new AbortController();
    listResults(id, path, controller.signal)
      .then(setListing)
      .catch((e: ApiError) => {
        if (controller.signal.aborted) return;
        setError(e.status === 404 ? "No such folder in this run's results." : e.status === 503 ? OFFLINE : e.message);
      });
    return () => controller.abort();
  }, [id, path, root]);

  // the breadcrumb shows the folder the server answered for, never a path of its own (SEC-P3T32B-02)
  const shown = listing?.path ?? path;
  const parts = shown ? shown.split("/") : [];
  const where = join(root.root, shown);
  return (
    <div className="sp-results-explorer">
      <div className="sp-pathbar">
        <Crumbs id={id} parts={parts} onFolder={setPath} />
        <span className="sp-copy-line">
          <span className="sp-mono">{where}</span>
          <CopyButton text={where} label="Copy path" name="Copy the folder's path" />
        </span>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : listing ? (
        <Listing key={path} id={id} folder={path} results={listing} sort={sort} onSort={setSort} onFolder={setPath} bare />
      ) : (
        <SkeletonRows label="Loading the folder…" />
      )}
    </div>
  );
}
