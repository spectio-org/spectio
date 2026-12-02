// The Compute pages' searches. /compute: `?show=profiles` the All profiles view (the computes when
// absent) and `?view=` table or cards. /compute/<name>: `?tab=profiles|settings` (Overview when
// absent), `?view=` for the profiles of that compute, and `?engine=snakemake` on the Engine settings
// and Rules tabs (Nextflow when absent). `?c=` and `?on=` are the old selection links:
// the route redirects them to the compute's page.
export type View = "table" | "cards";
export type ComputeSearch = { view?: View; show?: "profiles"; c?: string; on?: string };
export type Tab = "overview" | "profiles" | "engine" | "rules" | "settings";
export type DetailSearch = { view?: View; tab?: Exclude<Tab, "overview">; engine?: "snakemake" };
const TABS: readonly Tab[] = ["profiles", "engine", "rules", "settings"];

const name64 = (v: unknown) => (typeof v === "string" && v !== "" && v.length <= 64 ? v : undefined);
const viewOf = (v: unknown) => (v === "table" || v === "cards" ? v : undefined);
const keep = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export const computeSearch = (search: Record<string, unknown>): ComputeSearch =>
  keep({ view: viewOf(search.view), show: search.show === "profiles" ? ("profiles" as const) : undefined, c: name64(search.c), on: name64(search.on) });

export const detailSearch = (search: Record<string, unknown>): DetailSearch =>
  keep({
    view: viewOf(search.view),
    tab: TABS.includes(search.tab as Tab) ? (search.tab as Exclude<Tab, "overview">) : undefined,
    engine: search.engine === "snakemake" ? ("snakemake" as const) : undefined,
  });

export const tabOf = (search: DetailSearch): Tab => search.tab ?? "overview";

/** For a Link or a navigate on /compute: the page's search with `patch` applied; undefined removes a key. */
export const withSearch = (patch: ComputeSearch) => (prev: Record<string, unknown>): ComputeSearch => keep({ ...computeSearch(prev), c: undefined, on: undefined, ...patch });

/** The same for a compute's page. */
export const withDetail = (patch: { view?: View; tab?: Tab; engine?: "nextflow" | "snakemake" }) => (prev: Record<string, unknown>): DetailSearch =>
  keep({
    ...detailSearch(prev),
    ...patch,
    tab: patch.tab === "overview" ? undefined : (patch.tab ?? detailSearch(prev).tab),
    engine: "engine" in patch ? (patch.engine === "snakemake" ? "snakemake" : undefined) : detailSearch(prev).engine,
  });

/** A compute's page as a Link's props: `/compute/<name>`, on its tab. */
export const computeTo = (name: string, tab?: Exclude<Tab, "overview">) => ({ to: "/compute/$name" as const, params: { name }, search: tab ? { tab } : {} });
/** A profile's form page, below its compute. */
export const profileTo = (compute: string, profile: string) => ({ to: "/compute/$name/profiles/$profile" as const, params: { name: compute, profile }, search: {} });
/** The form of a new profile on `compute`, prefilled from `from` (Duplicate). */
export const newProfileTo = (compute: string, from?: string) => ({ to: "/compute/$name/profiles/new" as const, params: { name: compute }, search: from ? { from } : {} });
/** The form of a new compute, prefilled from `from` (Duplicate). */
export const newComputeTo = (from?: string) => ({ to: "/compute/new" as const, search: from ? { from } : {} });
