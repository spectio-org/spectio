/// <reference types="node" />
import { readFileSync } from "node:fs";
// One syntax highlighting for every code text (Thomas, 2026-12-07: "code avec syntax highlight
// correct"): the stream modes, Nextflow's and Snakemake's words, one set of token classes.
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { CodeBlock } from "./CodeBlock";
import { type CodeLang, highlightLines, langFor } from "./highlight";
import { painted } from "./Painted";

/** Each highlighted token of `text` with its class, as "text:class". */
const tokens = (text: string, lang: CodeLang) => {
  const lines = text.split("\n");
  return highlightLines(text, lang).flatMap((spans, i) => spans.map((s) => `${lines[i].slice(s.from, s.to)}:${s.cls}`));
};

const NF = `process FASTQC {
    tag "$meta.id" // one per sample
    cpus 4

    input:
    tuple val(meta), path(reads)

    script:
    """
    fastqc --threads $task.cpus \${reads}
    """
}`;

test("a Nextflow process: its keywords, directives, strings and comments get their classes", () => {
  const found = tokens(NF, "nextflow");
  expect(found).toContain("process:sp-tok-keyword");
  expect(found).toContain("input::sp-tok-keyword");
  expect(found).toContain("tuple:sp-tok-keyword");
  expect(found).toContain("tag:sp-tok-builtin");
  expect(found).toContain("// one per sample:sp-tok-comment");
  expect(found).toContain('""":sp-tok-string'); // the script's triple quotes
  expect(found.some((t) => t.startsWith("fastqc --threads") && t.endsWith(":sp-tok-string"))).toBe(true);
  expect(found).toContain("4:sp-tok-number");
  expect(found.filter((t) => t === "cpus:sp-tok-builtin")).toHaveLength(1); // the directive, not task.cpus
});

test("a YAML profile: its keys are properties, its values typed, its comments comments", () => {
  const found = tokens("# SLURM profile\nexecutor: slurm\njobs: 100\nuse-conda: true\ndefault-resources:\n  - mem_mb=4000", "yaml");
  expect(found).toEqual(expect.arrayContaining(["# SLURM profile:sp-tok-comment", "executor:sp-tok-property", "jobs:sp-tok-property", "100:sp-tok-number", "use-conda:sp-tok-property", "true:sp-tok-keyword"]));
});

test("a Snakemake rule: rule a keyword, its directives builtins, the shell command a string", () => {
  const found = tokens('rule align:\n    input: "a.fq"\n    threads: 8\n    shell: "bwa mem {input}"  # aligned', "snakemake");
  expect(found).toEqual(expect.arrayContaining(["rule:sp-tok-keyword", "input:sp-tok-builtin", "threads:sp-tok-builtin", '"bwa mem {input}":sp-tok-string', "# aligned:sp-tok-comment"]));
  // a plain Python file keeps input a builtin call, not a directive keyword
  expect(tokens("rule = 1", "python")).not.toContain("rule:sp-tok-keyword");
});

test("JSON keys, shell and CSV headers", () => {
  expect(tokens('{"outdir": "results", "depth": 3}', "json")).toEqual(['"outdir":sp-tok-property', '"results":sp-tok-string', '"depth":sp-tok-property', "3:sp-tok-number"]);
  expect(tokens('echo "hi" # c', "shell")).toEqual(expect.arrayContaining(["echo:sp-tok-builtin", '"hi":sp-tok-string', "# c:sp-tok-comment"]));
  expect(tokens("sample,reads\nS01,1200", "csv")).toEqual(["sample:sp-tok-property", ",:sp-tok-meta", "reads:sp-tok-property", ",:sp-tok-meta", "1200:sp-tok-number"]);
});

test("langFor: by the file's name, else by the engine", () => {
  expect(["main.nf", "nextflow.config", "Snakefile", "rules/qc.smk", "x.py", ".command.sh", "profile.yaml", "params.json", "s.csv", "s.tsv", "notes.txt"].map((f) => langFor(f))).toEqual(["nextflow", "nextflow", "snakemake", "snakemake", "python", "shell", "yaml", "json", "csv", "tsv", null]);
  expect(langFor(null, "snakemake")).toBe("snakemake");
  expect(langFor(null, "cwl")).toBeNull();
});

test("painted: token spans inside a search mark, the current one flagged", () => {
  const { container } = render(<p>{painted('tag "x"', [{ from: 0, to: 3, cls: "sp-tok-builtin" }, { from: 4, to: 7, cls: "sp-tok-string" }], { hits: [2], size: 3, current: 0 })}</p>);
  const mark = container.querySelector("mark")!;
  expect(mark).toHaveTextContent('g "');
  expect(mark).toHaveAttribute("data-current", "true");
  expect([...mark.querySelectorAll("span")].map((s) => s.className)).toEqual(["sp-tok-builtin", "sp-tok-string"]);
  expect(container.querySelector("p")).toHaveTextContent('tag "x"');
});

test("CodeBlock: read-only, highlighted, no editor; a problem's line button shows its line", async () => {
  render(<CodeBlock text={"process {\n  cpus 4\n}\n"} lang="nextflow" label="base.config, read-only" notes={[{ line: 2, severity: "error", message: "Unknown directive" }]} />);
  const pre = screen.getByLabelText("base.config, read-only");
  expect(pre.tagName).toBe("PRE");
  expect(document.querySelector(".cm-editor")).toBeNull();
  expect(pre.querySelector(".sp-tok-keyword")).toHaveTextContent("process");
  expect(pre.querySelector('[data-line="2"]')).toHaveAttribute("data-severity", "error");
  await userEvent.click(screen.getByRole("button", { name: "Line 2" }));
  expect(pre.querySelector('[data-line="2"]')).toHaveAttribute("data-current", "true");
  expect(pre).toHaveFocus();
});

test("the read-only code view's styles are its own: .sp-code alone is the runs' log tails", () => {
  expect(readFileSync("src/shell/code/code.css", "utf8")).not.toMatch(/\.sp-code[\s,:{]/);
});
