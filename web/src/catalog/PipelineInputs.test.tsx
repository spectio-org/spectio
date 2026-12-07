// The pipeline page's Inputs tab and the Overview's history, outputs and README (board
// Proposal-Pipeline-H).
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { json, run, serve, stubStream, app } from "../testing";
import { Markdown, parseMarkdown } from "./Markdown";
import { exampleSheet, historyOf, inputsOf, sheetColumns } from "./pipelineData";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ENTRY = { name: "rnaseq", label: null, engine: "nextflow", location: "nf-core/rnaseq", revision: "3.14.0", profile: null, params_file: null, etag: '"r-1"' };
const SHEET = {
  type: "array",
  items: {
    type: "object",
    properties: {
      sample: { type: "string", pattern: "^\\S+$", errorMessage: "Sample name must be provided and cannot contain spaces" },
      fastq_1: { type: "string", format: "file-path", pattern: "^\\S+\\.f(ast)?q\\.gz$" },
      fastq_2: { type: "string", format: "file-path", pattern: "^\\S+\\.f(ast)?q\\.gz$" },
      strandedness: { type: "string", enum: ["forward", "reverse", "unstranded", "auto"] },
    },
    required: ["sample", "fastq_1", "strandedness"],
  },
};
const SCHEMA = {
  $defs: {
    input_output_options: {
      title: "Input/output options",
      required: ["input", "outdir"],
      properties: {
        input: { type: "string", format: "file-path", mimetype: "text/csv", schema: "assets/schema_input.json", description: "Path to comma-separated file containing information about the samples." },
        outdir: { type: "string", format: "directory-path", description: "The output directory." },
        email: { type: "string" },
      },
    },
    reference_genome_options: {
      title: "Reference genome options",
      properties: { fasta: { type: "string", format: "file-path", mimetype: "text/plain", pattern: "^\\S+\\.fn?a(sta)?(\\.gz)?$" }, genome: { type: "string" } },
    },
  },
};
const README = [
  '<h1><picture><img src="https://example.org/logo.png" alt="nf-core/rnaseq"></picture></h1>',
  "",
  "[![CI](https://github.com/badge.svg)](https://github.com/nf-core/rnaseq/actions)",
  "",
  "## Introduction",
  "",
  "**nf-core/rnaseq** is a pipeline <script>alert(1)</script> with a [site](https://nf-co.re) and a [bad](javascript:alert(1)) link.",
  "",
  "1. Merge (`cat`)",
  "2. Read QC",
].join("\n");
const INSPECTED = {
  location: "https://github.com/nf-core/rnaseq",
  revision: "3.14.0",
  engine: "nextflow",
  engine_files: ["main.nf"],
  main_scripts: ["main.nf"],
  name: "nf-core/rnaseq",
  version: "3.14.0",
  engine_version: null,
  engine_versions: {},
  schema: SCHEMA,
  schema_source: "nextflow_schema.json",
  profiles: [],
  params_file: null,
  samplesheets: { input: SHEET },
  readme: README,
};
const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const ran = (id: string, hours: number, state = "succeeded", minutes = 60) =>
  run({
    id,
    name: id.replace("run_", "rna-"),
    state,
    created_at: at(hours),
    started_at: at(hours),
    ended_at: new Date(Date.parse(at(hours)) + minutes * 60_000).toISOString(),
    workflow: { engine: "nextflow", engine_version: null, location: "nf-core/rnaseq", name: "nf-core/rnaseq", version: "3.14.0", main_script: null },
  });
const RUNS = { items: [ran("run_FAILED", 1, "failed", 10), ran("run_GOOD", 3, "succeeded", 120), ran("run_OLD", 9, "succeeded", 60)], next: null };
const RESULTS = {
  root: "/scratch/rnaseq/results",
  path: "",
  exists: true,
  truncated: false,
  entries: [],
  reports: [{ path: "multiqc/star_salmon/multiqc_report.html", title: "MultiQC report", group: null, size: 4_100_000, mtime: null }],
  summary: {
    files: 1284,
    size: 212 * 1024 ** 3,
    mtime: null,
    partial: false,
    types: [{ type: "bam", files: 96 }, { type: "tsv", files: 312 }],
    folders: [{ name: "star_salmon/", files: 1102, size: 208 * 1024 ** 3, mtime: null, types: [], first: [] }],
  },
};
const ANSWERS = {
  "/api/v1/catalog/rnaseq": ENTRY,
  "/api/v1/catalog": { items: [ENTRY], file: null },
  "/api/v1/runs/run_GOOD/results": RESULTS,
  "/api/v1/runs": RUNS,
  "/api/v1/workflows:inspect": INSPECTED,
};

test("Inputs: the samplesheet first with its columns and an example row, then files, then where results go", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq?tab=inputs");
  const list = await screen.findByRole("list", { name: "Inputs" });
  const items = within(list).getAllByRole("listitem");
  expect(items.map((i) => i.querySelector(".sp-pl-input-name")?.textContent)).toEqual(["input", "fasta", "outdir"]);
  expect(items[0]).toHaveTextContent("Samplesheet");
  expect(items[0]).toHaveTextContent("file-path · text/csv");
  const columns = within(items[0]).getByRole("table", { name: "Columns of input" });
  expect(within(columns).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["sample", "fastq_1", "fastq_2", "strandedness"]);
  const strand = within(columns).getByRole("rowheader", { name: "strandedness" }).closest("tr")!;
  expect(strand).toHaveTextContent("one of forward, reverse, unstranded, auto");
  expect(within(columns).getByRole("rowheader", { name: "sample" }).closest("tr")).toHaveTextContent("Sample name must be provided"); // errorMessage stands in
  expect(within(items[0]).getByLabelText("An example of input").textContent).toBe("sample,fastq_1,fastq_2,strandedness\nSAMPLE_1,fastq_1.fastq.gz,fastq_2.fastq.gz,forward");
  expect(items[1]).toHaveTextContent("File");
  expect(items[1]).toHaveTextContent("^\\S+\\.fn?a(sta)?(\\.gz)?$");
  expect(items[2]).toHaveTextContent("Where results go");
  expect(screen.getByRole("tab", { name: /Inputs/ })).toHaveTextContent("3");
});

test("Inputs: a samplesheet whose column schema could not be read says so", async () => {
  serve({ ...ANSWERS, "/api/v1/workflows:inspect": { ...INSPECTED, samplesheets: { input: null } } });
  app("/catalog/rnaseq?tab=inputs");
  expect(await screen.findByText(/could not be read/)).toHaveTextContent("Its column schema assets/schema_input.json could not be read.");
});

test("Overview: the run history chart with the success rate, the last success's outputs and the README", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq");
  const chart = await screen.findByRole("img", { name: /^Durations of the last 3 runs, oldest first: 2 succeeded, 1 failed; longest 2 h/ });
  const bars = chart.querySelectorAll(".sp-pl-chart-bar");
  expect([...bars].map((b) => b.getAttribute("data-tone"))).toEqual(["succeeded", "succeeded", "failed"]); // oldest first
  expect((bars[1] as HTMLElement).style.blockSize).toBe("100%"); // the longest
  expect(chart.parentElement).toHaveTextContent("67%of the ended runs succeeded");

  const outputs = screen.getByRole("region", { name: "What it produces" });
  expect(within(outputs).getByRole("link", { name: "rna-GOOD" })).toHaveAttribute("href", "/runs/run_GOOD"); // the last success, not the newer failed run
  expect(within(outputs).getByRole("link", { name: "Open its results" })).toHaveAttribute("href", "/runs/run_GOOD?tab=results");
  await waitFor(() => expect(outputs).toHaveTextContent("1,284"));
  expect(outputs).toHaveTextContent("212.0 GB");
  expect(within(outputs).getByRole("link", { name: "MultiQC report" })).toHaveAttribute("href", "/runs/run_GOOD/report?path=multiqc%2Fstar_salmon%2Fmultiqc_report.html");
  expect(within(outputs).getByRole("link", { name: "star_salmon/" })).toHaveAttribute("href", "/runs/run_GOOD/results?path=star_salmon");
  expect(within(within(outputs).getByRole("list", { name: "File types" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["bam 96", "tsv 312"]);

  const readme = screen.getByRole("region", { name: "README" });
  expect(within(readme).getByRole("heading", { level: 4, name: "Introduction" })).toBeInTheDocument();
  expect(readme.querySelector("img, script, picture")).toBeNull();
  expect(readme).not.toHaveTextContent("CI"); // a row of badges is left out
  expect(within(readme).getByRole("link", { name: "site" })).toHaveAttribute("href", "https://nf-co.re");
  expect(within(readme).queryByRole("link", { name: "bad" })).toBeNull();
  expect(within(readme).getByText("cat").tagName).toBe("CODE");
});

test("Overview: no succeeded run yet says when outputs will show", async () => {
  serve({ ...ANSWERS, "/api/v1/runs": { items: [ran("run_FAILED", 1, "failed", 10)], next: null } });
  app("/catalog/rnaseq");
  expect(await screen.findByText(/No run of this pipeline has succeeded yet/)).toBeInTheDocument();
});

test("Overview: results that cannot be read are said, the rest of the page works", async () => {
  serve({ ...ANSWERS, "/api/v1/runs/run_GOOD/results": () => json(404, { title: "Not found" }) });
  app("/catalog/rnaseq");
  expect(await screen.findByText("The results of rna-GOOD could not be read.")).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Recent runs" })).toBeInTheDocument();
});

test("pipelineData: Snakemake sheets and an inferred config key that names a file", () => {
  const smk = inputsOf({
    schema: { type: "object", properties: { samples: { type: "string", default: "config/samples.tsv" }, threads: { type: "integer", default: 4 } } },
    schema_source: "inferred",
    samplesheets: { samples: { properties: { sample_name: { type: "string" }, condition: { type: "string" } }, required: ["sample_name"] }, units: null },
  });
  expect(smk.map((r) => [r.name, r.kind])).toEqual([
    ["samples", "samplesheet"],
    ["units", "samplesheet"],
  ]);
  expect(smk[0].columns?.map((c) => [c.name, c.required])).toEqual([
    ["sample_name", true],
    ["condition", false],
  ]);
  expect(inputsOf({ schema: { properties: { reads: { type: "string", default: "data/reads.fq.gz" } } }, schema_source: "inferred" })[0]).toMatchObject({ name: "reads", kind: "path" });
  expect(inputsOf({ schema: null, schema_source: "none" })).toEqual([]);
  const tsv = sheetColumns({ properties: { a: { type: "integer", minimum: 2 }, b: { type: "string", examples: ["x,y"] } } })!;
  expect(exampleSheet(tsv, ",")).toBe('a,b\n2,"x,y"');
  expect(sheetColumns(null)).toBeNull();
  expect(historyOf([]).bars).toEqual([]);
});

test("Markdown: blocks, tables and code, and no HTML", () => {
  const blocks = parseMarkdown("# T\n\n<div align=center>\n\n| a | b |\n|---|---|\n| `x` | y |\n\n```\n<b>raw</b>\n```\n\n- one\n- two\n\n> quoted\n");
  expect(blocks.map((b) => b.kind)).toEqual(["heading", "table", "code", "list", "quote"]);
  const { container } = render(<Markdown blocks={blocks} />);
  expect(container.querySelector("b, div[align]")).toBeNull();
  expect(container.querySelector("pre code")?.textContent).toBe("<b>raw</b>");
  expect(container.querySelector("td code")?.textContent).toBe("x");
});
