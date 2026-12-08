import type { ModeChoice, PathTree } from "../../api";

// Inputs K (board Proposal-LaunchInputs-K): what a folder holds, read from `GET /paths:tree`, and
// the samples a catalog descriptor's naming convention finds in it. Pure functions: the picker's
// details pane and the "What do you analyse?" card draw them.

type Entry = PathTree["entries"][number];

const FASTQ = /\.(fastq|fq)(\.gz)?$/i;
const BAM = /\.bam$/i;
// the mate token of a FASTQ name: `_R1`, `_1`, `.1.`; the rest of the name pairs them
const MATE = /(_R?[12])(?=[._])|\.([12])(?=\.)/;

const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export interface FolderCounts {
  bam: number;
  bai: number;
  fastq: number;
  pairs: number;
}

/** The BAM, BAI and FASTQ files of a tree, and the FASTQ pairs among them. */
export function countFiles(entries: Entry[]): FolderCounts {
  const files = entries.filter((e) => e.type === "file").map((e) => e.path);
  const fastq = files.filter((f) => FASTQ.test(f));
  const mates = new Map<string, Set<string>>();
  for (const f of fastq) {
    const m = MATE.exec(base(f));
    if (!m) continue;
    const key = f.slice(0, f.length - base(f).length) + base(f).replace(MATE, "_#");
    const which = (m[1] ?? m[2]).slice(-1);
    mates.set(key, (mates.get(key) ?? new Set()).add(which));
  }
  return {
    bam: files.filter((f) => BAM.test(f)).length,
    bai: files.filter((f) => /\.bai$/i.test(f)).length,
    fastq: fastq.length,
    pairs: [...mates.values()].filter((s) => s.size === 2).length,
  };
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
