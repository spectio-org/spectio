// The demo's config:format and config:lint (contract "Format and lint"): two known typos are
// errors at their columns; Nextflow braces and YAML levels are re-indented; unbalanced braces keep
// the text and say why.
import { expect, test } from "vitest";
import { formatText, lintText } from "../../demo/config";

test("the lint flags memroy and slurm_partion at their columns", () => {
  expect(lintText("process {\n  memroy = '8 GB'\n}").diagnostics).toEqual([
    { line: 2, col: 3, end_col: 9, severity: "error", message: "Unrecognized config option 'memroy'" },
  ]);
  expect(lintText("set-resources:\n  star:\n    slurm_partion: gpu").diagnostics[0]).toMatchObject({ line: 3, col: 5, end_col: 18, message: "Unknown SLURM resource 'slurm_partion'" });
  expect(lintText("process.memory = '8 GB'").diagnostics).toEqual([]);
});

test("Nextflow: one statement per line, four spaces per open brace, comments and strings kept", () => {
  const done = formatText("nextflow", "// mine\nprocess {\nwithName:'STAR_ALIGN' { memory = '64 GB'; cpus = 8 }\n\n  queue = 'htc;el8'\n}\n");
  expect(done.text).toBe("// mine\nprocess {\n    withName:'STAR_ALIGN' {\n        memory = '64 GB'\n        cpus = 8\n    }\n\n    queue = 'htc;el8'\n}\n");
  expect(done.diagnostics).toEqual([]);
});

test("Nextflow: an unclosed block keeps the text and is an error", () => {
  const text = "process {\n  memory = '8 GB'\n";
  const done = formatText("nextflow", text);
  expect(done.text).toBe(text);
  expect(done.diagnostics[0]).toMatchObject({ severity: "error", message: "A block is not closed: a '}' is missing" });
});

test("YAML: each deeper indent is one level of two spaces", () => {
  const done = formatText("snakemake", "set-resources:\n    star:\n         mem_mb: 1\n         slurm_partion: x\n    b: 2\njobs: 4");
  expect(done.text).toBe("set-resources:\n  star:\n    mem_mb: 1\n    slurm_partion: x\n  b: 2\njobs: 4\n");
  expect(done.diagnostics).toHaveLength(1);
});
