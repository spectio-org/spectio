import type { SheetColumn } from "../../catalog/pipelineData";

// A samplesheet edited as a table (next-wave T4; board Proposal-LaunchInputs-J): the rows as text
// cells, checked against the schema's columns, read from pasted CSV, written back as CSV, and the
// rows a folder of FASTQ pairs proposes. Pure functions: SheetEditor draws them.

/** The value a samplesheet parameter takes once its table is used: the server writes the sheet
 * into the run's launch directory under this name (runs_write `_sheets`). */
export const SHEET_VALUE = "samplesheet.csv";

export type SheetRow = string[];

/** A row with every cell empty: left out of the CSV. */
const blank = (row: SheetRow) => row.every((v) => v.trim() === "");

/** The schema's pattern as a RegExp, or null when it has none or JavaScript cannot read it. */
function patternOf(column: SheetColumn): RegExp | null {
  if (!column.pattern) return null;
  try {
    return new RegExp(column.pattern, "u");
  } catch {
    return null;
  }
}

/** What is wrong with one cell, in words; null when nothing. An empty optional cell is fine. */
export function cellError(column: SheetColumn, value: string): string | null {
  const v = value.trim();
  if (!v) return column.required ? `${column.name} is required` : null;
  if (column.options && !column.options.includes(v)) return `${column.name}: one of ${column.options.join(", ")}`;
  const re = patternOf(column);
  if (re && !re.test(v)) return column.description ? `${column.name}: ${column.description}` : `${column.name}: does not match ${column.pattern}`;
  return null;
}

/** Each cell's error by "row:column", the blank rows left out. */
export function sheetErrors(columns: SheetColumn[], rows: SheetRow[]): Map<string, string> {
  const found = new Map<string, string>();
  rows.forEach((row, r) => {
    if (blank(row)) return;
    columns.forEach((c, i) => {
      const e = cellError(c, row[i] ?? "");
      if (e) found.set(`${r}:${i}`, e);
    });
  });
  return found;
}

/** RFC 4180 CSV (quotes, doubled quotes, CRLF), or TSV when the first line has a tab and no comma. */
export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const sep = first.includes("\t") && !first.includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => !blank(r));
}

/** Pasted CSV as rows of these columns: a header row maps by name (the unknown columns named back),
 * else the cells are taken in order. */
export function rowsFromCsv(columns: SheetColumn[], text: string): { rows: SheetRow[]; unknown: string[] } {
  const parsed = parseCsv(text);
  if (!parsed.length) return { rows: [], unknown: [] };
  const names = columns.map((c) => c.name);
  const header = parsed[0].map((h) => h.trim());
  if (!header.some((h) => names.includes(h))) {
    return { rows: parsed.map((r) => names.map((_, i) => r[i] ?? "")), unknown: [] };
  }
  const at = names.map((n) => header.indexOf(n));
  return {
    rows: parsed.slice(1).map((r) => at.map((i) => (i < 0 ? "" : (r[i] ?? "")))),
    unknown: header.filter((h) => h && !names.includes(h)),
  };
}

/** The sheet as CSV: the header, then each row that is not blank; a cell with a comma, a quote or
 * a line break quoted. */
export function toCsv(columns: SheetColumn[], rows: SheetRow[]): string {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [columns.map((c) => cell(c.name)), ...rows.filter((r) => !blank(r)).map((r) => columns.map((_, i) => cell((r[i] ?? "").trim())))];
  return `${lines.map((l) => l.join(",")).join("\n")}\n`;
}

/** A FASTQ file's sample and mate (only when the sheet's columns take FASTQ files): `S1_R1.fastq.gz`, `S1_R2_001.fq.gz`, `S1_1.fastq.gz`; null for
 * any other name. */
const MATE = /^(.+?)_R?([12])(?:_\d{3})?\.f(?:ast)?q(?:\.gz)?$/;

export interface Pair {
  sample: string;
  r1: string;
  r2: string | null;
}

/** The FASTQ pairs of a folder's file names, by sample, sorted; a mate-1 file with no mate 2 is
 * a single-end row, and a lone mate 2 is left out. */
export function fastqPairs(names: string[]): Pair[] {
  const bySample = new Map<string, { r1?: string; r2?: string }>();
  for (const name of names) {
    const m = MATE.exec(name);
    if (!m) continue;
    const found = bySample.get(m[1]) ?? {};
    if (m[2] === "1") found.r1 ??= name;
    else found.r2 ??= name;
    bySample.set(m[1], found);
  }
  return [...bySample.entries()]
    .filter(([, f]) => f.r1)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([sample, f]) => ({ sample, r1: f.r1!, r2: f.r2 ?? null }));
}

// "From a folder" (Thomas, 2026-12-08: no field of science by default): the rows come from the
// sheet schema's own file columns and their patterns; files pair as `_R1`/`_R2` only when two of
// those columns' patterns take FASTQ names.
const FASTQ_NAMES = ["/d/S_R1.fastq.gz", "/d/S_1.fq.gz", "/d/S_R1.fastq"];

/** A column that holds a file: its pattern names a file extension, or its type is a path. */
const isFile = (c: SheetColumn) => (!!c.pattern && /\\\./.test(c.pattern) && patternOf(c) !== null) || /path/.test(c.type);

/** Where a folder's files go: the sample column (`sample`, an `id` or `name`, else the first
 * that is no file), the file columns, and whether they take FASTQ pairs; -1 when the schema has
 * no file column. */
export function pairColumns(columns: SheetColumn[]): { sample: number; r1: number; r2: number; paired: boolean } {
  const files = columns.flatMap((c, i) => (isFile(c) ? [i] : []));
  const fastq = files.filter((i) => FASTQ_NAMES.some((n) => patternOf(columns[i])?.test(n)));
  const named = columns.findIndex((c, i) => !files.includes(i) && /^sample(_?id|_?name)?$|(^|_)(id|name)$/i.test(c.name));
  const plain = columns.findIndex((_, i) => !files.includes(i));
  const sample = named >= 0 ? named : plain >= 0 ? plain : 0;
  if (fastq.length >= 2) return { sample, r1: fastq[0], r2: fastq[1], paired: true };
  return { sample, r1: files[0] ?? -1, r2: -1, paired: false };
}

/** The rows a folder's file names propose: FASTQ pairs when the columns take them, else one row
 * per file the first file column's pattern accepts (any file without a pattern), its sample the
 * name before the first `.`. */
export function folderFiles(columns: SheetColumn[], names: string[]): Pair[] {
  const at = pairColumns(columns);
  if (at.r1 < 0) return [];
  if (at.paired) return fastqPairs(names);
  const re = patternOf(columns[at.r1]);
  return names
    .filter((n) => !re || re.test(n) || re.test(`/d/${n}`))
    .sort((a, b) => a.localeCompare(b))
    .map((n) => ({ sample: n.split(".")[0] || n, r1: n, r2: null }));
}

/** What the file columns take, in words, for the folder picker's hint. */
export function folderHint(columns: SheetColumn[]): string {
  const at = pairColumns(columns);
  if (at.paired) return "*_R1 + *_R2, *_1 + *_2: one row per pair";
  const c = at.r1 >= 0 ? columns[at.r1] : null;
  return c ? `one row per file${c.pattern ? ` matching ${c.pattern}` : ""}, in ${c.name}` : "";
}

/** One row per pair, its paths absolute under `folder`; the other cells empty. */
export function rowsFromPairs(columns: SheetColumn[], folder: string, pairs: Pair[]): SheetRow[] {
  const at = pairColumns(columns);
  const path = (name: string) => `${folder.replace(/\/$/, "")}/${name}`;
  return pairs.map((p) => {
    const row = columns.map(() => "");
    row[at.sample] = p.sample;
    if (at.r1 >= 0) row[at.r1] = path(p.r1);
    if (at.r2 >= 0 && p.r2) row[at.r2] = path(p.r2);
    return row;
  });
}
