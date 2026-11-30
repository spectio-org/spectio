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
