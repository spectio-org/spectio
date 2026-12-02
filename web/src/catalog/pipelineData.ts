import type { CatalogItem, Inspected, JSONSchema, Run } from "../api";
import { sameLocation } from "./entry";

// What a pipeline's page derives from data the API already serves: its runs, its versions and its
// parameters. Nothing here is a request; the page reads the catalog, the runs and `workflows:inspect`.

/** The runs of this entry's pipeline, newest first (a run records its location, not a revision). */
export const runsOfEntry = (entry: CatalogItem, runs: Run[] | null): Run[] =>
  (runs ?? []).filter((r) => sameLocation(r.workflow.location, entry.location)).sort((a, b) => b.created_at.localeCompare(a.created_at));

export interface Stats {
  total: number;
  /** Succeeded of the ended runs that did not end by a cancel; null before one has ended. */
  successRate: number | null;
  /** The outcomes of the last ten ended runs, newest first. */
  outcomes: Run["state"][];
  /** Median seconds from start to end of the runs that have both; null without one. */
  medianSeconds: number | null;
}

export function statsOf(runs: Run[]): Stats {
  const done = runs.filter((r) => r.state === "succeeded" || r.state === "failed");
  const seconds = runs
    .filter((r) => r.started_at && r.ended_at)
    .map((r) => (Date.parse(r.ended_at as string) - Date.parse(r.started_at as string)) / 1000)
    .sort((a, b) => a - b);
  const mid = Math.floor(seconds.length / 2);
  return {
    total: runs.length,
    successRate: done.length ? Math.round((done.filter((r) => r.state === "succeeded").length / done.length) * 100) : null,
    outcomes: runs.filter((r) => r.state === "succeeded" || r.state === "failed" || r.state === "cancelled").slice(0, 10).map((r) => r.state),
    medianSeconds: seconds.length ? (seconds.length % 2 ? seconds[mid] : (seconds[mid - 1] + seconds[mid]) / 2) : null,
  };
}

export interface VersionRow {
  /** null: a directory on this machine, which has no version. */
  revision: string | null;
  /** This page's entry pins it. */
  pinned: boolean;
  /** Other catalog entries of the same pipeline that pin it. */
  others: string[];
  runs: Run[];
}

/** The versions this server knows for the pipeline: the entry's revision, those of the catalog's other
 * entries on the same location, and those its runs report. The repository's own tags and branches come from `workflows:revisions`. */
export function versionsOf(entry: CatalogItem, items: CatalogItem[], runs: Run[]): VersionRow[] {
  const rows = new Map<string | null, VersionRow>();
  const row = (revision: string | null) => {
    const found = rows.get(revision) ?? { revision, pinned: false, others: [], runs: [] };
    rows.set(revision, found);
    return found;
  };
  row(entry.revision).pinned = true;
  for (const e of items) {
    if (e.name !== entry.name && sameLocation(e.location, entry.location) && !row(e.revision).others.includes(e.name)) row(e.revision).others.push(e.name);
  }
  for (const r of runs) {
    const revision = r.workflow.version ?? null;
    // a run of a directory has no version; a run that reports one the entry does not pin is its own row
    if (entry.revision === null && revision !== null && !rows.has(revision)) row(null).runs.push(r);
    else row(revision).runs.push(r);
  }
  return [...rows.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned) || (b.revision ?? "").localeCompare(a.revision ?? "", undefined, { numeric: true }));
}

export interface ParamRow {
  name: string;
  type: string;
  required: boolean;
  description: string | null;
  /** The schema's default, or the effective one `inspect` reports (with where it comes from). */
  value: unknown;
  source: string | null;
}
export interface ParamGroup {
  title: string;
  rows: ParamRow[];
}

const object = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The parameters of a schema, by group: nf-core's `$defs` (or `definitions`) one group each, a plain
 * schema's `properties` as one. Hidden parameters are left out; required ones come first. */
export function paramGroups(schema: JSONSchema | null, defaults: Inspected["defaults"]): ParamGroup[] {
  if (!schema) return [];
  const rowsOf = (properties: unknown, required: unknown): ParamRow[] => {
    const need = new Set(Array.isArray(required) ? required.map(String) : []);
    return Object.entries(object(properties))
      .filter(([, p]) => !object(p).hidden)
      .map(([name, p]) => {
        const prop = object(p);
        const effective = defaults?.[name];
        return {
          name,
          type: typeof prop.type === "string" ? prop.type : Array.isArray(prop.type) ? prop.type.join(" | ") : "—",
          required: need.has(name),
          description: typeof prop.description === "string" ? prop.description : null,
          value: effective ? effective.value : prop.default,
          source: effective ? effective.source : prop.default !== undefined ? "schema" : null,
        };
      })
      .sort((a, b) => Number(b.required) - Number(a.required));
  };
  const groups: ParamGroup[] = [];
  const top = rowsOf(schema.properties, schema.required);
  if (top.length) groups.push({ title: "Parameters", rows: top });
  for (const [key, def] of Object.entries({ ...object(schema.definitions), ...object(schema.$defs) })) {
    const d = object(def);
    const rows = rowsOf(d.properties, d.required);
    if (rows.length) groups.push({ title: typeof d.title === "string" ? d.title : key.replace(/_/g, " "), rows });
  }
  return groups;
}

/** A default as a short line; null and undefined are no default. */
export function valueLine(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text === "" ? '""' : text;
}
