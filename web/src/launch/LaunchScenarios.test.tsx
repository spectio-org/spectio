// A Snakemake pipeline's own tests, read from its CI (api §5.6): the Inputs step offers them as a
// select, choosing one fills the five fields, Review names them and Launch sends them; an Advanced
// fold types them by hand; and the profile is preselected for the software the pipeline supports.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, json, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const TESTS = [
  { name: "Test workflow", workdir: ".test", params_file: null, main_script: null, workflow_profile: null, targets: [], source: ".github/workflows/main.yml:31" },
  {
    name: "Test giab",
    workdir: ".test",
    params_file: ".test/config-giab/config.yaml",
    main_script: null,
    workflow_profile: ".test/profile",
    targets: ["results/report.html", "results/qc.txt"],
    source: ".github/workflows/main.yml:44",
  },
];
const INSPECTED = {
  location: "/data/smk",
  revision: null,
  engine: "snakemake",
  engine_files: ["workflow/Snakefile"],
  main_scripts: ["workflow/Snakefile"],
  name: "smk",
  version: null,
  engine_version: "9.27.1",
  engine_versions: { nextflow: "26.10.4", snakemake: "9.27.1" },
  schema: null,
  schema_source: "none",
  profiles: [],
  tests: TESTS,
  software: ["conda"],
};
const FILE = { path: "/home/amartin/.spectio/x.toml", state: "ok", detail: null };
const NOTHING = { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: null };
const profile = (name: string, software: string[]) => ({
  ...{ name, label: null, compute: "local", resources: NOTHING, software },
  ...{ engine_profiles: { nextflow: null, snakemake: null }, builtin: false, etag: `"${name}"` },
});
const COMPUTES = {
  items: [{ name: "local", label: "Login node", executor: "local", slurm: null, local: { cpus: 2, mem_mib: 8192 }, software: ["conda"], apptainer_args: "", builtin: true, usable: true, unusable_reason: null, etag: '"c"' }],
  file: FILE,
};

function launch() {
  const posted: Record<string, unknown>[] = [];
  serve({
    "/api/v1/execution-profiles": { items: [profile("local-noconda", []), profile("local-conda", ["conda"])], default: "local-noconda", file: FILE },
    "/api/v1/computes": COMPUTES,
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (posted.push(JSON.parse(String(init?.body))), json(201, { id: "run_1", name: "x", state: "queued" })),
  });
  app("/launch?location=%2Fdata%2Fsmk");
  return posted;
}
const go = async (title: string) => {
  if (!screen.queryByRole("group", { name: title })) await userEvent.click(screen.getByRole("button", { name: `${title === "Review & launch" ? "Open" : "Edit"} ${title}` }));
};

test("the pipeline's tests are a select on Inputs; one fills the fields, Review names it, and Launch sends it", async () => {
  const posted = launch();
  const tests = await screen.findByRole("radio", { name: /Run one of the pipeline's tests/ });
  expect(tests).toHaveAccessibleName(/2 tests, from its CI and test folder/);
  expect(screen.getByRole("radio", { name: /The pipeline's own config/ })).toBeChecked();
  await userEvent.click(tests);
  const select = screen.getByRole("combobox", { name: "Test" });
  expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Test workflow", "Test giab"]);
  await userEvent.selectOptions(select, "Test giab");
  const kv = screen.getByLabelText("What the test sets");
  expect(kv).toHaveTextContent(".test/config-giab/config.yaml");
  expect(kv).toHaveTextContent(".test/profile");
  expect(kv).toHaveTextContent("results/report.html results/qc.txt");
  expect(kv).toHaveTextContent(".github/workflows/main.yml:44");
  expect(screen.getByRole("region", { name: "Inputs summary" })).toHaveTextContent("Test: Test giab");
  await go("Review & launch");
  const details = screen.getByRole("button", { name: "Details" });
  if (details.getAttribute("aria-expanded") !== "true") await userEvent.click(details);
  const row = screen.getByText("Pipeline test").nextElementSibling!;
  expect(row).toHaveTextContent("Test giab (.github/workflows/main.yml:44)");
  expect(row).toHaveTextContent("directory .test · config .test/config-giab/config.yaml · profile .test/profile · targets results/report.html results/qc.txt");
  await userEvent.click(screen.getByRole("button", { name: "Launch" }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].workflow).toMatchObject({
    location: "/data/smk",
    engine: "snakemake",
    workdir: ".test",
    params_file: ".test/config-giab/config.yaml",
    workflow_profile: ".test/profile",
    targets: ["results/report.html", "results/qc.txt"],
  });
  expect(posted[0].workflow).not.toHaveProperty("main_script");
});

test("Advanced types the fields by hand; Enter in Targets makes a new line", async () => {
  const posted = launch();
  await userEvent.click(await screen.findByRole("radio", { name: /Run one of the pipeline's tests/ }));
  const fold = screen.getByRole("button", { name: "Advanced: type the fields" });
  expect(fold).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(fold);
  expect(fold).toHaveAttribute("aria-expanded", "true");
  await userEvent.type(screen.getByRole("textbox", { name: /Config file/ }), ".test/other.yaml");
  // a typed field is no longer the chosen test
  expect(screen.getByRole("combobox", { name: "Test" })).toHaveDisplayValue("(typed by hand, below)");
  await userEvent.type(screen.getByRole("textbox", { name: /^Targets/ }), "a.txt{Enter}b.txt");
  expect(screen.getByLabelText("What the test sets")).toHaveTextContent("a.txt b.txt");
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: "Launch" }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].workflow).toMatchObject({ workdir: ".test", params_file: ".test/other.yaml", targets: ["a.txt", "b.txt"] });
});

test("the profile that deploys the software the pipeline supports is preselected, and the page says why", async () => {
  const posted = launch();
  await screen.findByRole("radio", { name: /Run one of the pipeline's tests/ });
  await go("Where & resources");
  expect(await screen.findByText(/Chosen because it deploys with conda, which the pipeline supports \(conda, from its \.snakemake-workflow-catalog\.yml\)/)).toBeInTheDocument();
  expect(within(screen.getByRole("group", { name: "Profile" })).getByRole("radio", { name: /local-conda/ })).toBeChecked();
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: "Launch" }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({ execution_profile: "local-conda" });
  expect(posted[0].workflow).not.toHaveProperty("workdir"); // no test chosen: nothing of one is sent
});
