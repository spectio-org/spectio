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

// --- Inputs (the Inputs tab, board Proposal-Pipeline-H) -----------------------------------------

export type InputKind = "samplesheet" | "file" | "directory" | "path" | "output";

export interface SheetColumn {
  name: string;
  /** The column's format or type; an enum is "one of". */
  type: string;
  required: boolean;
  pattern: string | null;
  description: string | null;
  example: string;
  /** An enum column's choices, as text; absent or null for any other. */
  options?: string[] | null;
}

export interface InputRow {
  name: string;
  group: string;
  kind: InputKind;
  /** `file-path · text/csv`: the schema's format and mimetype, when it gives them. */
  format: string | null;
  required: boolean;
  pattern: string | null;
  description: string | null;
  value: unknown;
  /** A samplesheet's columns; null when its schema could not be read. */
  columns: SheetColumn[] | null;
  /** Where the column schema lives, for a samplesheet. */
  sheet: string | null;
  /** The separator of the sheet's example: a tab when the parameter names a TSV only. */
  separator: "," | "\t";
}

const PATH_FORMATS = new Set(["file-path", "directory-path", "path"]);
const OUTPUT = /^(outdir|output_?dir|results?_?dir)$/i;
/** A value of an inferred Snakemake config that names a file. */
const FILE_LIKE = /\.(csv|tsv|txt|ya?ml|json|fa|fasta|fna|fq|fastq|gz|bed|gtf|gff3?|vcf|bam|cram|sam)$/i;

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Every parameter of a schema with its group title, hidden ones left out. */
function propertiesOf(schema: JSONSchema): { name: string; group: string; prop: Record<string, unknown>; required: boolean }[] {
  const out: { name: string; group: string; prop: Record<string, unknown>; required: boolean }[] = [];
  const add = (group: string, holder: Record<string, unknown>) => {
    const need = new Set(Array.isArray(holder.required) ? holder.required.map(String) : []);
    for (const [name, p] of Object.entries(object(holder.properties))) {
      if (!object(p).hidden) out.push({ name, group, prop: object(p), required: need.has(name) });
    }
  };
  add("Parameters", schema);
  for (const [key, def] of Object.entries({ ...object(schema.definitions), ...object(schema.$defs) })) {
    add(str(object(def).title) ?? key.replace(/_/g, " "), object(def));
  }
  return out;
}

/** What the pipeline takes in: the parameters with a path format, a mimetype or a samplesheet
 * schema; for an inferred Snakemake config, the keys whose default names a file. */
export function inputsOf(read: Pick<Inspected, "schema" | "schema_source" | "samplesheets">): InputRow[] {
  if (!read.schema) return [];
  const sheets = read.samplesheets ?? {};
  const rows: InputRow[] = [];
  for (const { name, group, prop, required } of propertiesOf(read.schema)) {
    const format = str(prop.format);
    const mimetype = str(prop.mimetype);
    const isSheet = name in sheets;
    const inferred = read.schema_source === "inferred" && typeof prop.default === "string" && FILE_LIKE.test(prop.default);
    if (!isSheet && !(format && PATH_FORMATS.has(format)) && !mimetype && !inferred) continue;
    const kind: InputKind = isSheet
      ? "samplesheet"
      : OUTPUT.test(name) && format === "directory-path"
        ? "output"
        : format === "directory-path"
          ? "directory"
          : format === "file-path" || mimetype
            ? "file"
            : "path";
    const pattern = str(prop.pattern);
    const tsv = (mimetype ?? "").includes("tab-separated") || (!!pattern && /tsv/.test(pattern) && !/csv/.test(pattern));
    rows.push({
      name,
      group,
      kind,
      format: [format, mimetype].filter(Boolean).join(" · ") || null,
      required,
      pattern,
      description: str(prop.description),
      value: prop.default,
      columns: isSheet ? sheetColumns(sheets[name]) : null,
      sheet: isSheet ? (str(prop.schema) ?? null) : null,
      separator: tsv ? "\t" : ",",
    });
  }
  // the samplesheets a Snakemake pipeline keeps in workflow/schemas/ without a config key
  for (const [name, sheet] of Object.entries(sheets)) {
    if (rows.some((r) => r.name === name)) continue;
    rows.push({ name, group: "Parameters", kind: "samplesheet", format: null, required: false, pattern: null, description: null, value: undefined, columns: sheetColumns(sheet), sheet: null, separator: "," });
  }
  const order: Record<InputKind, number> = { samplesheet: 0, file: 1, directory: 1, path: 1, output: 2 };
  return rows.sort((a, b) => order[a.kind] - order[b.kind] || Number(b.required) - Number(a.required));
}

/** The columns of a samplesheet schema: nf-core's `{type: array, items: {properties}}`, or one
 * row's `{properties}` as snakemake-workflows writes it. */
export function sheetColumns(sheet: JSONSchema | null | undefined): SheetColumn[] | null {
  if (!sheet) return null;
  const row = sheet.type === "array" || sheet.items ? object(sheet.items) : sheet;
  const need = new Set(Array.isArray(row.required) ? row.required.map(String) : []);
  return Object.entries(object(row.properties)).map(([name, p]) => {
    const prop = object(p);
    const options = Array.isArray(prop.enum) ? prop.enum.map(String) : null;
    const type = options ? `one of ${options.join(", ")}` : str(prop.format) ?? (Array.isArray(prop.type) ? prop.type.join(" | ") : str(prop.type) ?? "—");
    return { name, type, required: need.has(name), pattern: str(prop.pattern), description: str(prop.description) ?? str(prop.errorMessage), example: exampleValue(name, prop), options };
  });
}

/** A plausible value for a column: the schema's example, default or first option, else one made
 * from its type, format and pattern. */
function exampleValue(name: string, prop: Record<string, unknown>): string {
  const given = Array.isArray(prop.examples) && prop.examples.length ? prop.examples[0] : prop.default ?? (Array.isArray(prop.enum) ? prop.enum[0] : undefined);
  if (given !== undefined && given !== null) return String(given);
  const type = Array.isArray(prop.type) ? prop.type[0] : prop.type;
  if (type === "integer" || type === "number") return String(typeof prop.minimum === "number" ? prop.minimum : 1);
  if (type === "boolean") return "false";
  const pattern = str(prop.pattern) ?? "";
  if (str(prop.format)?.endsWith("path") || /\\\./.test(pattern)) return `${name}.${extensionOf(pattern)}`;
  return `${name.toUpperCase()}_1`;
}

function extensionOf(pattern: string): string {
  if (/f\(ast\)\?q|fastq|fq/.test(pattern)) return "fastq.gz";
  for (const ext of ["bam", "cram", "vcf", "bed", "csv", "tsv", "json", "txt"]) if (pattern.includes(ext)) return ext;
  return "txt";
}

/** The sheet's header and one example row, a value with the separator or a quote quoted. */
export function exampleSheet(columns: SheetColumn[], separator: "," | "\t"): string {
  const cell = (v: string) => (v.includes(separator) || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v);
  return [columns.map((c) => c.name).join(separator), columns.map((c) => cell(c.example)).join(separator)].join("\n");
}

// --- The run history chart ------------------------------------------------------------------------

export interface HistoryBar {
  run: Run;
  /** Seconds from start to end; null while it runs or before it starts. */
  seconds: number | null;
  /** Height as a share of the longest, 0 to 100. */
  height: number;
}

/** The last `n` runs, oldest first, each bar's height its duration over the longest. */
export function historyOf(runs: Run[], n = 20): { bars: HistoryBar[]; longest: number | null } {
  const recent = runs.slice(0, n).reverse();
  const seconds = recent.map((r) => (r.started_at && r.ended_at ? (Date.parse(r.ended_at) - Date.parse(r.started_at)) / 1000 : null));
  const known = seconds.filter((s): s is number => s !== null);
  const longest = known.length ? Math.max(...known) : null;
  return {
    bars: recent.map((run, i) => ({ run, seconds: seconds[i], height: seconds[i] !== null && longest ? Math.max(4, Math.round(((seconds[i] as number) / longest) * 100)) : 4 })),
    longest,
  };
}
