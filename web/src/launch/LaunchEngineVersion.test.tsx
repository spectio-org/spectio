// The Snakemake version Launch proposes when the installed one does not parse the pipeline
// (api §5.14): preselected with one line, overridable, never one the compute does not run.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, json, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const versions = { snakemake: ["9.16.1", "9.17.0"], snakemake_cmds: { "9.16.1": "/v/bin/snakemake" } };

function launch(proposed: string | null) {
  const posted: Record<string, unknown>[] = [];
  serve({
    "/api/v1/workflows:inspect": {
      location: "/data/smk", revision: null, engine: "snakemake", engine_files: ["Snakefile"], main_scripts: [],
      name: "smk", version: null, engine_version: "9.27.1", engine_versions: { snakemake: "9.27.1" },
      engine_proposal: { needs: "9.16.1 or older", computes: { local: proposed } },
      schema: null, schema_source: "none", profiles: [], params_file: null,
    },
    "/api/v1/computes": { items: [{ name: "local", label: null, executor: "local", builtin: true, usable: true, software: [], local: null, apptainer_args: "", engine_versions: versions }] },
    "/api/v1/execution-profiles": { items: [{ name: "local", label: null, compute: "local", builtin: true, software: [], engine_profiles: { nextflow: null, snakemake: null }, resources: {} }], default: "local" },
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (posted.push(JSON.parse(String(init?.body))), json(201, { id: "run_1", name: "x", state: "queued" })),
  });
  app("/launch?location=%2Fdata%2Fsmk");
  return posted;
}
const where = async () => userEvent.click(await screen.findByRole("button", { name: "Edit Where & resources" }));

test("the proposed version is preselected, said in one line, and can be overridden", async () => {
  launch("9.16.1");
  await where();
  const select = await screen.findByRole("combobox", { name: "Snakemake version" });
  await waitFor(() => expect(select).toHaveValue("9.16.1"));
  expect(screen.getByText("Proposed: this pipeline parses on Snakemake 9.16.1 or older only.")).toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "9.17.0" })).not.toBeInTheDocument(); // listed with no command
  await userEvent.selectOptions(select, "9.27.1");
  expect(screen.getByText("This pipeline needs Snakemake 9.16.1 or older, not 9.27.1.")).toBeInTheDocument();
});

test("a compute that runs no parsing version says which one is missing", async () => {
  launch(null);
  await where();
  expect(await screen.findByText("This pipeline needs Snakemake 9.16.1 or older, which this compute does not offer.")).toBeInTheDocument();
});
