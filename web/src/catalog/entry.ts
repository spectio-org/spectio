import type { CatalogItem } from "../api";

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
  [e.name, e.label, ENGINES[e.engine], e.location, e.revision, defaultsLine(e), runsWith(e), e.scope && SCOPES[e.scope]].filter(Boolean).join(" ");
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
