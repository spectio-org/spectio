// The parameters a run used (`params_resolved`, ui-spec §4.4), read the same way by the Parameters
// tab, its label, the Summary's aside and Copy.
import type { RunDetail } from "../api";

/** What the server puts in place of a secret value. */
export const MASKED = "***";
/** What nf-spectio puts in place of a value too large to record. */
export const TOO_LARGE = "(not recorded: too large)";

export const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Every value of nested maps with its path; an empty map is a value. */
export function leaves(map: Record<string, unknown>, path: string[] = []): [string[], unknown][] {
  return Object.entries(map).flatMap(([key, v]) => (isMap(v) && Object.keys(v).length ? leaves(v, [...path, key]) : [[[...path, key], v] as [string[], unknown]]));
}

/** The value at `path`; a masked map above it masks it too. */
export function valueAt(params: Record<string, unknown>, path: string[]): unknown {
  let at: unknown = params;
  for (const part of path) {
    if (at === MASKED) return MASKED;
    at = isMap(at) && Object.hasOwn(at, part) ? at[part] : undefined;
  }
  return at;
}

export const usedValues = (run: RunDetail) => run.params_resolved?.values ?? run.params;

/** "40 used · 2 changed at launch"; with nothing recorded, "2 set at launch". */
export function paramCount(run: RunDetail): string {
  if (!run.params_resolved) return `${Object.keys(run.params).length} set at launch`;
  return `${leaves(run.params_resolved.values).length} used · ${leaves(run.params).length} changed at launch`;
}
