import type { CatalogItem, Run } from "../api";

// How a catalog entry is named and written, in the list, the table and the picker.

export const ENGINES = { nextflow: "Nextflow", snakemake: "Snakemake" } as const;
export const SCOPES = { mine: "Mine", shared: "Shared" } as const;
export const entryLabel = (e: CatalogItem) => e.label ?? e.name;
/** "nf-core/rnaseq@3.27.0": where the pipeline is, and the revision when it has one. */
export const where = (e: CatalogItem) => `${e.location}${e.revision ? `@${e.revision}` : ""}`;

/** The profile and params file an entry fills in: "profile test · parameters from conf/test.yaml". */
export const defaultsLine = (e: CatalogItem) =>
  [e.profile && `profile ${e.profile}`, e.params_file && `parameters from ${e.params_file}`].filter(Boolean).join(" · ");
/** Everything an entry can be found by, for the search boxes. */
export const searchText = (e: CatalogItem) =>
  [e.name, e.label, ENGINES[e.engine], e.location, e.revision, defaultsLine(e), runsWith(e), e.scope && SCOPES[e.scope], SOURCES[sourceOf(e.location).kind]].filter(Boolean).join(" ");
/** "runs with gpu, local (default gpu)": the execution profiles the entry offers, if it limits them. */
export const runsWith = (e: CatalogItem) =>
  e.profiles?.length ? `runs with ${e.profiles.join(", ")}${e.default_profile ? ` (default ${e.default_profile})` : ""}` : null;

/** A list row: the entry, plus whether the caller's own entry is also shared (central mode). */
export type CatalogRow = CatalogItem & { alsoShared?: boolean };
/** One row per name: when the caller's own entry (Mine) has a shared copy, the row is the own entry
 * marked `alsoShared`; a shared-only entry stays Shared. */
export function mergeScopes(items: CatalogItem[]): CatalogRow[] {
  const has = (name: string, scope: "mine" | "shared") => items.some((e) => e.name === name && e.scope === scope);
  return items.flatMap((e): CatalogRow[] => {
    if (e.scope === "shared" && has(e.name, "mine")) return [];
    return e.scope === "mine" && has(e.name, "shared") ? [{ ...e, alsoShared: true }] : [e];
  });
}
/** The entry of this name: the caller's own when there is a Mine and a Shared one. */
export const findEntry = (items: CatalogItem[], name: string | null) =>
  items.find((e) => e.name === name && e.scope !== "shared") ?? items.find((e) => e.name === name);

export type SourceKind = "nf-core" | "github" | "git" | "path";
export const SOURCES: Record<SourceKind, string> = { "nf-core": "nf-core", github: "GitHub", git: "Git remote", path: "Local path" };

const NF_CORE = /^nf-core\/[A-Za-z0-9_.-]+$/;
const SHORT_REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const GITHUB_URL = /^https?:\/\/github\.com\//;
const bare = (location: string) => location.trim().replace(GITHUB_URL, "").replace(/\/$/, "").replace(/\.git$/, "");

/** Where a pipeline lives, read from how its location is written, and the short form to show:
 * `nf-core/rnaseq`, `owner/repo`, `git.lab.org/group/repo`, `…/pipelines/qc` for a path. */
export function sourceOf(location: string): { kind: SourceKind; short: string } {
  const l = location.trim();
  if (l.startsWith("/")) {
    const parts = l.split("/").filter(Boolean);
    return { kind: "path", short: parts.length > 2 ? `…/${parts.slice(-2).join("/")}` : l };
  }
  const repo = bare(l);
  if (NF_CORE.test(repo)) return { kind: "nf-core", short: repo };
  if (SHORT_REPO.test(l) || GITHUB_URL.test(l)) return { kind: "github", short: repo };
  return { kind: "git", short: l.replace(/^[a-z+]+:\/\//, "").replace(/^[^@/]+@/, "").replace(/\.git$/, "") };
}

/** A run's location and a catalog entry's are one pipeline when they name the same repository or path. */
export const sameLocation = (a: string, b: string) => bare(a) === bare(b);

/** The newest of `runs` that ran this entry's pipeline, or undefined. A run records no revision, so
 * the match is by location only. */
export const lastRunOf = (entry: CatalogItem, runs: Run[] | null): Run | undefined =>
  runs?.filter((r) => sameLocation(r.workflow.location, entry.location)).reduce<Run | undefined>((a, r) => (!a || r.created_at > a.created_at ? r : a), undefined);
