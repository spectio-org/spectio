// The Compute page's search: `?c=<name>` the selected compute, `?view=` and `?pview=` table or cards for
// the computes and the profiles, `?on=<name>` the profiles shown only on that compute.
export type ComputeSearch = { c?: string; view?: "table" | "cards"; pview?: "table" | "cards"; on?: string };

const name64 = (v: unknown) => (typeof v === "string" && v !== "" && v.length <= 64 ? v : undefined);
const viewOf = (v: unknown) => (v === "table" || v === "cards" ? v : undefined);

export const computeSearch = (search: Record<string, unknown>): ComputeSearch =>
  Object.fromEntries(Object.entries({ c: name64(search.c), view: viewOf(search.view), pview: viewOf(search.pview), on: name64(search.on) }).filter(([, v]) => v !== undefined));

/** For a Link or a navigate: the page's search with `patch` applied; undefined removes a key. */
export const withSearch = (patch: ComputeSearch) => (prev: Record<string, unknown>): ComputeSearch =>
  Object.fromEntries(Object.entries({ ...computeSearch(prev), ...patch }).filter(([, v]) => v !== undefined));
