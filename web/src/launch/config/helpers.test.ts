import { expect, test } from "vitest";
import { insertResource, previewResource } from "./helpers";

// Golden texts of the resource helper (contract "Resource helper"): one line added or replaced,
// comments and the other lines kept, the same text when written twice.

const RUN_SETTINGS = `// Run settings · rnaseq · default
process {
  time       = 48.h
  maxRetries = 3
  withName:'STAR_ALIGN' { memory = 60.GB }   // the big one
}
`;

test("Nextflow withName: the selector's line is replaced, its comment and the other lines kept", () => {
  const out = insertResource("nextflow", RUN_SETTINGS, { target: "STAR_ALIGN", memory_mb: 92160 });
  expect(out).toBe(`// Run settings · rnaseq · default
process {
  time       = 48.h
  maxRetries = 3
  withName:'STAR_ALIGN' { memory = 90.GB }   // the big one
}
`);
  expect(insertResource("nextflow", out, { target: "STAR_ALIGN", memory_mb: 92160 })).toBe(out);
});

test("Nextflow: time and cpus are added to the same line, in the order given", () => {
  const out = insertResource("nextflow", RUN_SETTINGS, { target: "STAR_ALIGN", time_min: 960, cpus: 12 });
  expect(out.split("\n")[4]).toBe("  withName:'STAR_ALIGN' { memory = 60.GB; time = 16.h; cpus = 12 }   // the big one");
  expect(insertResource("nextflow", out, { target: "STAR_ALIGN", time_min: 960, cpus: 12 })).toBe(out);
});

test("Nextflow: a new process goes inside the text's own process block, before its closing brace", () => {
  const out = insertResource("nextflow", RUN_SETTINGS, { target: "SALMON_QUANT", time_min: 90 });
  expect(out).toBe(`// Run settings · rnaseq · default
process {
  time       = 48.h
  maxRetries = 3
  withName:'STAR_ALIGN' { memory = 60.GB }   // the big one
  withName:'SALMON_QUANT' { time = '90m' }
}
`);
  expect(insertResource("nextflow", out, { target: "SALMON_QUANT", time_min: 90 })).toBe(out);
});

test("Nextflow withLabel on an empty text: one line of its own, written once", () => {
  const out = insertResource("nextflow", "", { target: "process_high", byLabel: true, memory_mb: 65536, partition: "bigmem" });
  expect(out).toBe("process { withLabel:'process_high' { memory = 64.GB; queue = 'bigmem' } }\n");
  expect(insertResource("nextflow", out, { target: "process_high", byLabel: true, memory_mb: 65536, partition: "bigmem" })).toBe(out);
  // a name and a label of the same word are two selectors
  expect(insertResource("nextflow", out, { target: "process_high", memory_mb: 1536 })).toBe(
    "process { withLabel:'process_high' { memory = 64.GB; queue = 'bigmem' } }\nprocess { withName:'process_high' { memory = 1536.MB } }\n",
  );
});

test("Nextflow: a text without a process block gets the line at its end; comments stay", () => {
  const text = "// mine\nexecutor { queueSize = 50 }";
  const out = insertResource("nextflow", text, { target: "FASTQC", cpus: 2 });
  expect(out).toBe("// mine\nexecutor { queueSize = 50 }\nprocess { withName:'FASTQC' { cpus = 2 } }\n");
  expect(insertResource("nextflow", out, { target: "FASTQC", cpus: 2 })).toBe(out);
});

test("Nextflow: the preview is the line written, with its number", () => {
  expect(previewResource("nextflow", RUN_SETTINGS, { target: "STAR_ALIGN", memory_mb: 92160 })).toEqual([
    { line: 5, text: "  withName:'STAR_ALIGN' { memory = 90.GB }   // the big one" },
  ]);
});

const PROFILE = `# MosaiCatcher · run settings
executor: slurm
jobs: 100
set-resources:
  # alignment needs more
  bwa_strandseq_to_reference_alignment:
    mem_mb: 16000
    runtime: 240
  mosaicatcher: {mem_mb: 8000}
set-threads:
  bwa_strandseq_to_reference_alignment: 8
`;

test("Snakemake set-resources: a rule's block keeps its other keys and the comments", () => {
  const out = insertResource("snakemake", PROFILE, { target: "bwa_strandseq_to_reference_alignment", memory_mb: 61440, partition: "bigmem" });
  expect(out).toBe(`# MosaiCatcher · run settings
executor: slurm
jobs: 100
set-resources:
  # alignment needs more
  bwa_strandseq_to_reference_alignment:
    mem_mb: 61440
    runtime: 240
    slurm_partition: bigmem
  mosaicatcher: {mem_mb: 8000}
set-threads:
  bwa_strandseq_to_reference_alignment: 8
`);
  expect(insertResource("snakemake", out, { target: "bwa_strandseq_to_reference_alignment", memory_mb: 61440, partition: "bigmem" })).toBe(out);
});

test("Snakemake: a rule written as a flow mapping is merged on its line; runtime in minutes", () => {
  const out = insertResource("snakemake", PROFILE, { target: "mosaicatcher", time_min: 600 });
  expect(out.split("\n")[8]).toBe("  mosaicatcher: {mem_mb: 8000, runtime: 600}");
  expect(insertResource("snakemake", out, { target: "mosaicatcher", time_min: 600 })).toBe(out);
});

test("Snakemake set-threads: the rule's count is replaced; a new rule is added to the section", () => {
  const out = insertResource("snakemake", PROFILE, { target: "bwa_strandseq_to_reference_alignment", cpus: 16 });
  expect(out.split("\n")[10]).toBe("  bwa_strandseq_to_reference_alignment: 16");
  const more = insertResource("snakemake", out, { target: "mosaicatcher", cpus: 4 });
  expect(more.split("\n").slice(9)).toEqual(["set-threads:", "  bwa_strandseq_to_reference_alignment: 16", "  mosaicatcher: 4", ""]);
  expect(insertResource("snakemake", more, { target: "mosaicatcher", cpus: 4 })).toBe(more);
});

test("Snakemake on an empty text: the sections are added, set-resources then set-threads", () => {
  const change = { target: "star_align", memory_mb: 61440, time_min: 960, cpus: 8, partition: "standard" };
  const out = insertResource("snakemake", "", change);
  expect(out).toBe("set-resources:\n  star_align: {mem_mb: 61440, runtime: 960, slurm_partition: standard}\nset-threads:\n  star_align: 8\n");
  expect(insertResource("snakemake", out, change)).toBe(out);
});

test("Snakemake: a section written as one flow mapping, or as a list, keeps its form", () => {
  const flow = "set-resources: {star_align: {mem_mb: 1000}}  # short\n";
  expect(insertResource("snakemake", flow, { target: "star_align", memory_mb: 61440 })).toBe("set-resources: {star_align: {mem_mb: 61440}}  # short\n");
  const list = "set-resources:\n  - star_align:mem_mb=1000\n  - other:mem_mb=10\nset-threads:\n  - star_align=2\n";
  const out = insertResource("snakemake", list, { target: "star_align", memory_mb: 2000, time_min: 30, cpus: 4 });
  expect(out).toBe("set-resources:\n  - star_align:mem_mb=2000\n  - other:mem_mb=10\n  - star_align:runtime=30\nset-threads:\n  - star_align=4\n");
  expect(insertResource("snakemake", out, { target: "star_align", memory_mb: 2000, time_min: 30, cpus: 4 })).toBe(out);
});

test("Snakemake: the preview lists the lines written", () => {
  expect(previewResource("snakemake", PROFILE, { target: "mosaicatcher", memory_mb: 9000 })).toEqual([{ line: 9, text: "  mosaicatcher: {mem_mb: 9000}" }]);
});
