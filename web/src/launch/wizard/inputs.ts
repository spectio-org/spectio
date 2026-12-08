import type { Inputs, ModeChoice, OwnTest, PathTree } from "../../api";
import type { SheetColumn } from "../../catalog/pipelineData";

// Inputs K (board Proposal-LaunchInputs-K): what a folder holds, read from `GET /paths:tree`, and
// the samples a catalog descriptor's naming convention finds in it. Pure functions: the picker's
// details pane and the Inputs step's Data card draw them. Nothing here names a field of science
// (Thomas, 2026-12-08): files are counted by what the pipeline declares, else by their extension.

type Entry = PathTree["entries"][number];

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** A kind of file the pipeline declares: its label (a column, a suffix) and its name pattern. */
export interface Declared {
  label: string;
  re: RegExp;
}

/** The file kinds the pipeline declares for an input: its own `pattern`, its samplesheet's file
 * columns' patterns, the descriptor's mode suffix and index. Patterns that do not compile in the
 * browser are left out. */
export function declaredFiles(pattern: string | null, columns: SheetColumn[] | null, mode: ModeChoice | null): Declared[] {
  const found: Declared[] = [];
  const add = (label: string, source: string) => {
    try {
      found.push({ label, re: new RegExp(source) });
    } catch {
      // a pattern in a dialect the browser does not read: not counted
    }
  };
  for (const c of columns ?? []) if (c.pattern && /\\\./.test(c.pattern)) add(c.name, c.pattern);
  if (pattern && !columns?.length) add("matching the pattern", pattern);
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (mode?.suffix) add(mode.suffix, `${esc(mode.suffix)}$`);
  if (mode?.index) add(mode.index, `${esc(mode.index)}$`);
  return found;
}

/** A file's extension, `.gz` and the like kept with the one before: `.fastq.gz`, `.tar.gz`. */
function extension(name: string): string {
  const parts = name.split(".").slice(1);
  if (!parts.length) return "(no extension)";
  const last = parts.length > 1 && /^(gz|bz2|xz|zst|zip)$/i.test(parts[parts.length - 1]) ? parts.slice(-2) : parts.slice(-1);
  return `.${last.join(".").toLowerCase()}`;
}

export interface FolderCounts {
  files: number;
  /** One count per declared kind; with none declared, the four commonest extensions. */
  by: { label: string; n: number }[];
}

/** The files of a tree, counted by the kinds the pipeline declares, else by extension. */
export function countFiles(entries: Entry[], declared: Declared[] = []): FolderCounts {
  const names = entries.filter((e) => e.type === "file").map((e) => base(e.path));
  if (declared.length) return { files: names.length, by: declared.map((d) => ({ label: d.label, n: names.filter((n) => d.re.test(n)).length })) };
  const tally = new Map<string, number>();
  for (const n of names) tally.set(extension(n), (tally.get(extension(n)) ?? 0) + 1);
  const by = [...tally.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([label, n]) => ({ label, n }));
  return { files: names.length, by };
}

/** The keys the Inputs step's cards show: Parameters leaves them out (Thomas, 2026-12-08). */
export function cardKeys(inputs: Inputs): Set<string> {
  const keys = new Set<string>(inputs.main.map((m) => m.key));
  for (const b of inputs.alternatives) for (const k of b) keys.add(k);
  if (inputs.genome) keys.add(inputs.genome.key);
  for (const k of inputs.references) keys.add(k);
  if (inputs.outdir) keys.add(inputs.outdir);
  if (inputs.mode) keys.add(inputs.mode.key);
  if (inputs.samples_key) keys.add(inputs.samples_key);
  return keys;
}

/** No pipeline test: the pipeline's root, its own Snakefile and config (api §5.6). */
export const NO_TEST: OwnTest = { workdir: null, params_file: null, main_script: null, workflow_profile: null, targets: [] };

/** Whether two tests send the same fields. */
export function sameTest(a: OwnTest, b: OwnTest): boolean {
  const keys = ["workdir", "params_file", "main_script", "workflow_profile"] as const;
  return keys.every((k) => (a[k] || null) === (b[k] || null)) && a.targets.join("\n") === b.targets.join("\n");
}

/** Whether a profile's software deploys one of the methods a pipeline declares
 * (`apptainer+conda` needs both). */
export function softwareFits(software: readonly string[], declared: readonly string[]): boolean {
  return declared.some((m) => m.split("+").every((tool) => software.includes(tool)));
}

export interface SampleRow {
  sample: string;
  cells: number;
  /** Data files with no `<file><index>` beside them. */
  noIndex: string[];
  /** Cells with one mate only (pairs mode). */
  unpaired: string[];
  /** Another mode's folder holds files: the label of that mode. */
  otherMode: string | null;
}

export interface ConventionFound {
  samples: SampleRow[];
  /** A name check of the descriptor: `name: message`. */
  warnings: string[];
}

const escape = (s: string) => s.replace(/[.+^$()|[\]\\]/g, "\\$&");

/** The file part of a convention (`{cell}.*`) as a RegExp whose first group is the cell. */
function filePart(part: string): RegExp {
  const re = escape(part).replace("{cell}", "([^.]+)").replaceAll("*", ".*").replaceAll("?", ".");
  return new RegExp(`^${re}$`);
}

/** The samples a convention like `{sample}/{mode}/{cell}.*` finds in a tree, the chosen mode's
 * folder in place of `{mode}`, a data file being one that ends with the mode's suffix. */
export function samplesByConvention(
  entries: Entry[],
  convention: string,
  mode: ModeChoice | null,
  modes: ModeChoice[] = [],
  checks: { pattern: string; message: string }[] = [],
): ConventionFound {
  const parts = convention.split("/");
  const sampleAt = parts.indexOf("{sample}");
  const fileRe = filePart(parts[parts.length - 1]);
  const dirs = parts.slice(0, -1).map((p) => (p === "{mode}" ? (mode?.folder ?? "") : p));
  const files = new Set(entries.filter((e) => e.type === "file").map((e) => e.path));
  type Row = { cells: Map<string, number>; noIndex: string[] };
  const rows = new Map<string, Row>();
  if (sampleAt === 0) {
    for (const e of entries) if (e.type === "dir" && !e.path.includes("/")) rows.set(e.path, { cells: new Map(), noIndex: [] });
  }
  const warnings: string[] = [];
  const named = checks.flatMap((c) => {
    try {
      return [{ re: new RegExp(c.pattern), message: c.message }];
    } catch {
      return [];
    }
  });
  for (const path of files) {
    const steps = path.split("/");
    if (steps.length !== parts.length) continue;
    if (!dirs.every((d, i) => d === "{sample}" || d === steps[i])) continue;
    const name = steps[steps.length - 1];
    const cell = fileRe.exec(name)?.[1];
    if (cell === undefined || (mode?.suffix && !name.endsWith(mode.suffix))) continue;
    const sample = sampleAt >= 0 ? steps[sampleAt] : "";
    const row: Row = rows.get(sample) ?? { cells: new Map(), noIndex: [] };
    rows.set(sample, row);
    row.cells.set(cell, (row.cells.get(cell) ?? 0) + 1);
    if (mode?.index && !files.has(path + mode.index)) row.noIndex.push(name);
    for (const n of named) if (n.re.test(name)) warnings.push(`${name}: ${n.message}`);
  }
  const samples = [...rows.entries()].map(([sample, row]) => {
    const other = modes.find((m) => m !== mode && m.folder && [...files].some((f) => f.startsWith(`${sample}/${m.folder}/`)));
    return {
      sample,
      cells: row.cells.size,
      noIndex: row.noIndex,
      unpaired: mode?.pairs ? [...row.cells].filter(([, n]) => n < 2).map(([c]) => c) : [],
      otherMode: row.cells.size === 0 && other ? other.label : null,
    };
  });
  return { samples: samples.sort((a, b) => a.sample.localeCompare(b.sample)), warnings };
}

/** A glob's folder (the part before the first wildcard) and its pattern as a RegExp on the paths
 * under that folder: `*` and `?` within a name, `{a,b}` alternatives, `**` across folders. */
export function globParts(glob: string): { folder: string; re: RegExp } | null {
  const at = glob.search(/[*?{[]/);
  if (!glob.startsWith("/") || at < 0) return null;
  const folder = glob.slice(0, glob.lastIndexOf("/", at)) || "/";
  const rest = glob.slice(folder.length + 1);
  let re = "";
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i];
    if (c === "*" && rest[i + 1] === "*") {
      re += ".*";
      i++;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = rest.indexOf("}", i);
      if (end < 0) return null;
      re += `(${rest.slice(i + 1, end).split(",").map(escape).join("|")})`;
      i = end;
    } else re += escape(c);
  }
  return { folder, re: new RegExp(`^${re}$`) };
}
