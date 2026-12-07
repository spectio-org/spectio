import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { PipelineMark, ToolMark, markFor } from "./EngineMark";

// Inbox #91, option (b) (Thomas, 2026-10-31): a pipeline whose manifest name starts with
// "nf-core/" shows the nf-core mark; any other shows its engine's.

test("an nf-core/ name on Nextflow shows the nf-core mark", () => {
  expect(markFor("nextflow", "nf-core/rnaseq")?.name).toBe("nf-core");
});

test("a Snakemake run shows the Snakemake mark", () => {
  expect(markFor("snakemake", "wgs-germline")?.name).toBe("Snakemake");
  expect(markFor("nextflow", null)?.name).toBe("Nextflow");
});

test("an unknown engine shows no mark", () => {
  expect(markFor("cwl", "lab/pipeline")).toBeNull();
  expect(markFor(null, null)).toBeNull();
});

test("a name that only contains nf-core does not change the mark", () => {
  expect(markFor("nextflow", "lab/nf-core-rnaseq")?.name).toBe("Nextflow");
  expect(markFor("nextflow", "my-nf-core/rnaseq")?.name).toBe("Nextflow");
  expect(markFor("nextflow", "NF-CORE/rnaseq")?.name).toBe("Nextflow");
});

test("the pipeline mark's alt text is the mark's name", () => {
  render(<PipelineMark engine="nextflow" name="nf-core/rnaseq" size={18} />);
  const img = screen.getByRole("img", { name: "nf-core" });
  expect(img).toHaveClass("sp-engine-mark");
  expect(img).toHaveAttribute("src", expect.stringContaining("logo-nf-core"));
});

test("MultiQC's mark: the black one for the light theme and the orange one for the dark, both decorative", () => {
  const { container } = render(<ToolMark tool="multiqc" size={20} />);
  const [light, dark] = [...container.querySelectorAll("img")];
  expect(light).toHaveAttribute("data-scheme", "light");
  expect(light).toHaveAttribute("src", expect.stringContaining("logo-multiqc.svg"));
  expect(dark).toHaveAttribute("data-scheme", "dark");
  expect(dark).toHaveAttribute("src", expect.stringContaining("logo-multiqc-dark.svg"));
  expect(light).toHaveAttribute("alt", "");
});

test("a Nextflow report's mark is Nextflow's, one image", () => {
  const { container } = render(<ToolMark tool="nextflow" />);
  expect(container.querySelectorAll("img")).toHaveLength(1);
  expect(container.querySelector("img")).toHaveAttribute("src", expect.stringContaining("logo-nextflow"));
});
