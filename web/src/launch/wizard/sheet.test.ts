import { expect, test } from "vitest";
import type { SheetColumn } from "../../catalog/pipelineData";
import { cellError, fastqPairs, parseCsv, rowsFromCsv, rowsFromPairs, sheetErrors, toCsv } from "./sheet";

// nf-core/rnaseq's assets/schema_input.json, as `sheetColumns` reads it
const col = (name: string, over: Partial<SheetColumn> = {}): SheetColumn => ({ name, type: "string", required: false, pattern: null, description: null, example: "", ...over });
const COLUMNS = [
  col("sample", { required: true, pattern: "^\\S+$", description: "Sample name must be provided and cannot contain spaces" }),
  col("fastq_1", { required: true, pattern: "^\\S+\\.f(ast)?q\\.gz$" }),
  col("fastq_2", { pattern: "^\\S+\\.f(ast)?q\\.gz$" }),
  col("strandedness", { required: true, options: ["forward", "reverse", "unstranded", "auto"] }),
];

test("a cell is checked live: required, one of the options, the pattern; an empty optional cell is fine", () => {
  expect(cellError(COLUMNS[0], "")).toBe("sample is required");
  expect(cellError(COLUMNS[0], "LIVER S03")).toBe("sample: Sample name must be provided and cannot contain spaces");
  expect(cellError(COLUMNS[1], "/d/S1_R1.fq")).toBe("fastq_1: does not match ^\\S+\\.f(ast)?q\\.gz$");
  expect(cellError(COLUMNS[1], "/d/S1_R1.fastq.gz")).toBeNull();
  expect(cellError(COLUMNS[2], "")).toBeNull();
  expect(cellError(COLUMNS[3], "both")).toBe("strandedness: one of forward, reverse, unstranded, auto");
  // a blank row is not checked: the editor's last empty row never blocks
  const errors = sheetErrors(COLUMNS, [["S1", "/d/S1_R1.fastq.gz", "", "auto"], ["", "", "", ""], ["S 2", "", "", "auto"]]);
  expect([...errors.keys()]).toEqual(["2:0", "2:1"]);
});

test("pasted CSV maps its header by name, quoted cells kept, unknown columns named back; TSV too", () => {
  const text = 'fastq_1,sample,extra\r\n"/d/a,b_R1.fastq.gz",S1,x\n/d/S2_R1.fastq.gz,"S""2",y\n';
  const found = rowsFromCsv(COLUMNS, text);
  expect(found.rows).toEqual([
    ["S1", "/d/a,b_R1.fastq.gz", "", ""],
    ['S"2', "/d/S2_R1.fastq.gz", "", ""],
  ]);
  expect(found.unknown).toEqual(["extra"]);
  expect(parseCsv("sample\tfastq_1\nS1\t/d/x\n")).toEqual([
    ["sample", "fastq_1"],
    ["S1", "/d/x"],
  ]);
  // no header: the cells in the columns' order
  expect(rowsFromCsv(COLUMNS, "S9,/d/S9_R1.fastq.gz\n").rows).toEqual([["S9", "/d/S9_R1.fastq.gz", "", ""]]);
});

test("the sheet as CSV: the header, the rows that are not blank, a comma or a quote quoted", () => {
  const csv = toCsv(COLUMNS, [["S1", "/d/a,b.fastq.gz", "", "auto"], ["", "", "", ""]]);
  expect(csv).toBe('sample,fastq_1,fastq_2,strandedness\nS1,"/d/a,b.fastq.gz",,auto\n');
  expect(rowsFromCsv(COLUMNS, csv).rows).toEqual([["S1", "/d/a,b.fastq.gz", "", "auto"]]);
});

test("a folder's FASTQ files pair as _R1/_R2 and _1/_2; a lone R1 is single end, a lone R2 left out", () => {
  const names = ["S2_R2_001.fastq.gz", "S2_R1_001.fastq.gz", "S1_1.fq.gz", "S1_2.fq.gz", "S3_R1.fastq.gz", "S4_R2.fastq.gz", "notes.txt"];
  const pairs = fastqPairs(names);
  expect(pairs).toEqual([
    { sample: "S1", r1: "S1_1.fq.gz", r2: "S1_2.fq.gz" },
    { sample: "S2", r1: "S2_R1_001.fastq.gz", r2: "S2_R2_001.fastq.gz" },
    { sample: "S3", r1: "S3_R1.fastq.gz", r2: null },
  ]);
  expect(rowsFromPairs(COLUMNS, "/scratch/me/fastq/", pairs.slice(0, 1))).toEqual([["S1", "/scratch/me/fastq/S1_1.fq.gz", "/scratch/me/fastq/S1_2.fq.gz", ""]]);
});
