import { describe, expect, it } from "vitest";
import type { ModeChoice } from "../../api";
import { countFiles, globParts, samplesByConvention } from "./inputs";

const f = (path: string) => ({ path, type: "file" as const, size: 1 });
const d = (path: string) => ({ path, type: "dir" as const, size: null });

const BAM: ModeChoice = { value: false, label: "BAM, aligned", folder: "bam", suffix: ".sort.mdup.bam", index: ".bai", pairs: false };
const FASTQ: ModeChoice = { value: true, label: "FASTQ pairs", folder: "fastq", suffix: ".fastq.gz", index: null, pairs: true };

const PLATE = [
  d("A"),
  d("A/bam"),
  f("A/bam/c1.sort.mdup.bam"),
  f("A/bam/c1.sort.mdup.bam.bai"),
  f("A/bam/c2.sort.mdup.bam"),
  d("B"),
  d("B/fastq"),
  f("B/fastq/c1.1.fastq.gz"),
  f("B/fastq/c1.2.fastq.gz"),
  f("B/fastq/c2.1.fastq.gz"),
  f("B/fastq/x_y_z_w_c3.1.fastq.gz"),
];

describe("a folder's files", () => {
  it("counts BAM, BAI, FASTQ and pairs", () => {
    expect(countFiles(PLATE)).toEqual({ bam: 2, bai: 1, fastq: 4, pairs: 1 });
    expect(countFiles([f("r/S1_R1.fq.gz"), f("r/S1_R2.fq.gz"), f("r/S2_1.fastq")]).pairs).toBe(1);
  });
});

describe("a descriptor's convention", () => {
  it("finds the samples of the chosen mode, the missing index and the other mode", () => {
    const found = samplesByConvention(PLATE, "{sample}/{mode}/{cell}.*", BAM, [BAM, FASTQ]);
    expect(found.samples).toEqual([
      { sample: "A", cells: 2, noIndex: ["c2.sort.mdup.bam"], unpaired: [], otherMode: null },
      { sample: "B", cells: 0, noIndex: [], unpaired: [], otherMode: "FASTQ pairs" },
    ]);
  });
  it("pairs FASTQ mates by cell and runs the name checks", () => {
    const checks = [{ pattern: "^([^_]*_){4}", message: "four _" }];
    const found = samplesByConvention(PLATE, "{sample}/{mode}/{cell}.*", FASTQ, [BAM, FASTQ], checks);
    const b = found.samples.find((s) => s.sample === "B")!;
    expect([b.cells, b.unpaired]).toEqual([3, ["c2", "x_y_z_w_c3"]]);
    expect(found.warnings).toEqual(["x_y_z_w_c3.1.fastq.gz: four _"]);
  });
});

describe("a glob", () => {
  it("splits at its first wildcard and matches the paths under it", () => {
    const g = globParts("/data/reads/*_{1,2}.fq.gz")!;
    expect(g.folder).toBe("/data/reads");
    expect(["S1_1.fq.gz", "S1_2.fq.gz", "S1_3.fq.gz", "sub/S1_1.fq.gz"].filter((p) => g.re.test(p))).toEqual(["S1_1.fq.gz", "S1_2.fq.gz"]);
    expect(globParts("/data/**/x.bam")!.re.test("a/b/x.bam")).toBe(true);
    expect(globParts("relative/*.fq")).toBeNull();
  });
});
