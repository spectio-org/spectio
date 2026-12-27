// Copy to a new launch (P1 Task 32 part two; ui-spec §4.4 run tools note; board LiteLaunch):
// /launch?from=<run> prefills the form from `GET /runs/{id}:launch-template`.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, VERSION, app, fetched, json, run, serve, stubStream, pathField } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const INSPECTED = {
  location: "/shared/demo-lab/pipelines/rnaseq",
  revision: null,
  engine: "nextflow",
  engine_files: ["main.nf"],
  main_scripts: ["main.nf"],
  name: "rnaseq",
  version: "3.27.0",
  engine_version: "26.10.4",
  engine_versions: { nextflow: "26.10.4" },
  schema: {
    type: "object",
    required: ["input"],
    properties: {
      input: { type: "string" },
      outdir: { type: "string", default: "results" },
      depth: { type: "integer", default: 3 },
      skip_qc: { type: "boolean", default: false },
      custom_config_base: { type: "string" },
    },
  },
  schema_source: "nextflow_schema.json",
  profiles: ["docker", "test"],
};
const TEMPLATE = {
  workflow: { location: "/shared/demo-lab/pipelines/rnaseq", revision: null, engine: "nextflow" },
  profiles: ["test"],
  params: { input: "samplesheet.csv", outdir: "/g/out/a", depth: 3, skip_qc: true, custom_config_base: "/g/shared/configs", legacy: "x" },
  non_default: ["input", "outdir", "skip_qc", "custom_config_base", "legacy"],
  code_loading: [
    { field: "workflow.location", value: "/shared/demo-lab/pipelines/rnaseq", writable_by_others: false },
    { field: "params.custom_config_base", value: "/g/shared/configs", writable_by_others: true },
  ],
};

function copy(over: Record<string, unknown> = {}) {
  return serve({
    [`${URL_}:launch-template`]: { ...TEMPLATE, ...over },
    [URL_]: { ...DETAIL, ...run({ state: "failed", name: "wgs-cohort-12" }) },
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
  });
}

const go = async (step: string) => {
  await screen.findByRole("button", { name: `${step === "Review & launch" ? "Open" : "Edit"} ${step}` });
  if (!screen.queryByRole("group", { name: step })) await userEvent.click(screen.getByRole("button", { name: `${step === "Review & launch" ? "Open" : "Edit"} ${step}` }));
};
/** Launch is on the last step. */
const launchOn = async (name = "Launch") => {
  await go("Review & launch");
  return screen.getByRole("button", { name });
};

test("the form opens prefilled, with the banner naming exactly the values that differ", async () => {
  const mock = copy();
  app(`/launch?from=${ID}`);
  expect(
    await screen.findByText(
      "Prefilled from wgs-cohort-12 (7T9V1W): 5 values differ from the pipeline's defaults: input, outdir, skip_qc, custom_config_base, legacy.",
    ),
  ).toBeInTheDocument();
  expect(fetched(mock)).toContain(`${URL_}:launch-template`);
  await go("Parameters"); // a copy lands on Inputs; this pipeline's settings are on Parameters
  expect(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ })).toHaveValue("test");
  expect(screen.getByRole("textbox", { name: "input (required)" })).toHaveValue("samplesheet.csv");
  expect(screen.getByRole("textbox", { name: "depth (optional)" })).toHaveValue("3");
  expect(screen.getByRole("checkbox", { name: "skip_qc (optional)" })).toBeChecked();
  // a key the form does not have is named, not sent silently
  expect(screen.getByText("Not in this pipeline's form, and not sent: legacy.")).toBeInTheDocument();
  await go("Pipeline");
  expect(await pathField()).toHaveValue("/shared/demo-lab/pipelines/rnaseq");
});

test("outdir warns while it is the run's own; a value that loads code says so, and writable by others", async () => {
  copy();
  app(`/launch?from=${ID}`);
  await go("Parameters");
  const outdir = await screen.findByRole("textbox", { name: "outdir (optional)" });
  const warning = "Warning: same as wgs-cohort-12. Change it to keep the two runs' results apart.";
  expect(screen.getByText(warning)).toBeInTheDocument();
  // and in Before Launch, as a warning that does not block (FU-P3-86h), linking outdir
  const before = screen.getByRole("status", { name: "Before Launch" });
  await userEvent.click(within(before).getByRole("button", { name: /warning/ })); // one line with a count, expandable
  const link = within(before).getByRole("link", { name: "Warning, not a blocker: outdir is the same as wgs-cohort-12" });
  expect(before).toHaveTextContent(/^Nothing is missing\./);
  await userEvent.click(link);
  expect(outdir).toHaveFocus();
  expect(screen.getByText("custom_config_base: loads code or configuration · writable by others")).toBeInTheDocument();
  expect(screen.getByText("Pipeline: loads code or configuration")).toBeInTheDocument();
  await userEvent.clear(outdir);
  await userEvent.type(outdir, "/g/out/b");
  expect(screen.queryByText(warning)).toBeNull();
});

test("Clear and start empty drops the prefill", async () => {
  copy();
  const router = app(`/launch?from=${ID}`);
  await userEvent.click(await screen.findByRole("button", { name: "Clear and start empty" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  expect(await pathField()).toHaveValue("");
  expect(screen.queryByText(/Prefilled from/)).toBeNull();
});

test("a template that cannot be read says so, and the form stays empty", async () => {
  serve({
    [`${URL_}:launch-template`]: () => json(404, { title: "Not found", detail: "no such run" }),
    [URL_]: () => json(404, { title: "Not found", detail: "no such run" }),
    "/api/v1/runs?": { items: [], next: null },
  });
  app(`/launch?from=${ID}`);
  expect(await screen.findByRole("alert")).toHaveTextContent("Not prefilled: no such run");
  await go("Pipeline");
  expect(await pathField()).toHaveValue("");
});

test("a from that is not a run ID is ignored", async () => {
  const mock = copy();
  app("/launch?from=..%2Fx");
  await screen.findByRole("heading", { level: 1, name: "Launch a workflow" });
  expect(fetched(mock).some((u) => u.includes("launch-template"))).toBe(false);
});

test("FU-P3-110d: the run's resources and extra config file are prefilled, the file a code_loading item read again at Launch", async () => {
  const path = "/home/amartin/configs/lab-tweaks.config";
  const posted: Record<string, unknown>[] = [];
  serve({
    [`${URL_}:launch-template`]: {
      ...TEMPLATE,
      default_resources: { cpus: 4, mem_mib: 16384, time_min: 90 },
      config_file: path,
      code_loading: [...TEMPLATE.code_loading, { field: "config_file", value: path, writable_by_others: false }],
    },
    [URL_]: { ...DETAIL, ...run({ state: "failed", name: "wgs-cohort-12" }) },
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (posted.push(JSON.parse(String(init?.body))), json(201, { id: "run_2", name: "x", state: "queued" })),
  });
  app(`/launch?from=${ID}`);
  const item = await screen.findByText("Extra config file: loads code or configuration");
  expect(item.closest("li")).toHaveTextContent(path);
  await go("Where & resources");
  const where = screen.getByRole("region", { name: "Where it runs" });
  expect(within(where).getByRole("button", { name: /^Run resources/ })).toHaveTextContent("Defaults: 4 CPUs · 16 GiB · 1 h 30 min per task");
  expect(within(where).getByRole("button", { name: /^Extra config file/ })).toHaveTextContent("lab-tweaks.config");
  await userEvent.click(within(where).getByRole("button", { name: /^Run resources/ }));
  expect(screen.getByRole("textbox", { name: "CPUs per task" })).toHaveValue("4");
  expect(screen.getByRole("textbox", { name: "Memory per task" })).toHaveValue("16");
  expect(screen.getByRole("textbox", { name: "Time per task, hours" })).toHaveValue("1");
  expect(screen.getByRole("textbox", { name: "Time per task, minutes" })).toHaveValue("30");
  await userEvent.click(await launchOn());
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({ default_resources: { cpus: 4, mem_mib: 16384, time_min: 90 }, config_file: path });
});

test("a copy of a Snakemake file-target run opens as a Snakemake step, not a Nextflow module (SEC-161W-04)", async () => {
  const mock = serve({
    "/api/v1/version": { ...VERSION, features: { single_target: true } },
    [`${URL_}:launch-template`]: {
      ...TEMPLATE,
      workflow: { location: "/shared/demo-lab/pipelines/synth-qc", revision: null, engine: "snakemake" },
      profiles: [],
      params: {},
      non_default: [],
      code_loading: [],
      target: { kind: "file", name: "results/x.txt" },
    },
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", name: "synth" }) },
    "/api/v1/workflows:inspect": { ...INSPECTED, location: "/shared/demo-lab/pipelines/synth-qc", engine: "snakemake", engine_files: ["Snakefile"], main_scripts: [], schema: null, schema_source: "none", profiles: [] },
    "/api/v1/targets:inspect": { kind: "rule", rules: ["all", "qc_report"], plan: null },
    "/api/v1/runs?": { items: [], next: null },
  });
  app(`/launch?from=${ID}`);
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/targets:inspect"));
  const inspect = mock.mock.calls.find(([u]) => String(u).endsWith("/targets:inspect"));
  expect(JSON.parse(String(inspect?.[1]?.body))).toMatchObject({ engine: "snakemake" });
  // a file is not a rule: the copy opens with no rule chosen, and says so (ui-spec §4.15)
  expect(await screen.findByRole("link", { name: "Choose a rule" })).toBeInTheDocument();
});

test("a copy of a module run sends no extra config file (api §5.10), and the profile it sends is the one shown", async () => {
  const mock = serve({
    "/api/v1/version": { ...VERSION, features: { single_target: true } },
    [`${URL_}:launch-template`]: {
      ...TEMPLATE,
      workflow: { location: "nf-core/fastqc", revision: null, engine: "nextflow" },
      profiles: ["docker"],
      params: { meta: { id: "a" }, reads: "/data/a.fq.gz" },
      non_default: ["meta", "reads"],
      code_loading: [],
      config_file: "/g/lab/tweaks.config",
      target: { kind: "module", name: "nf-core/fastqc", version: "0.0.0-6d1763b", source: "registry" },
    },
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", name: "fastqc" }) },
    "/api/v1/targets:inspect": {
      kind: "module",
      source: "registry",
      name: "nf-core/fastqc",
      version: "0.0.0-6d1763b",
      description: "Run FastQC",
      inputs: [
        { name: "meta", type: "map", description: "sample" },
        { name: "reads", type: "file", description: "reads" },
      ],
    },
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (init?.method === "POST" ? json(201, { id: "run_new", state: "queued" }) : json(200, { items: [], next: null })),
  });
  app(`/launch?from=${ID}`);
  const summary = await screen.findByRole("region", { name: "Pipeline summary" });
  await waitFor(() => expect(summary).toHaveTextContent("module nf-core/fastqc"));
  // the copied profile is not one a registry module lists, yet Launch sends it: the select shows it (SEC-161W-R2-02)
  await go("Parameters");
  expect(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ })).toHaveDisplayValue("docker (not in this pipeline)");
  await userEvent.click(await launchOn("Launch module"));
  await waitFor(() => expect(mock.mock.calls.some(([u, i]) => String(u).endsWith("/api/v1/runs") && i?.method === "POST")).toBe(true));
  const [, init] = mock.mock.calls.find(([u, i]) => String(u).endsWith("/api/v1/runs") && i?.method === "POST")!;
  const sent = JSON.parse(String(init?.body));
  expect(sent).toMatchObject({ target: { kind: "module", version: "0.0.0-6d1763b" }, profiles: ["docker"] });
  expect(sent).not.toHaveProperty("config_file");
});

test("#351: a copy keeps the run's entry script, and sends it again", async () => {
  const posted: Record<string, unknown>[] = [];
  serve({
    [`${URL_}:launch-template`]: { ...TEMPLATE, workflow: { ...TEMPLATE.workflow, main_script: "main_cellpose.nf" } },
    [URL_]: { ...DETAIL, ...run({ state: "failed", name: "wgs-cohort-12" }) },
    "/api/v1/workflows:inspect": { ...INSPECTED, engine_files: [], main_scripts: ["main_cellpose.nf", "main_other.nf"] },
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (posted.push(JSON.parse(String(init?.body))), json(201, { id: "run_2", name: "x", state: "queued" })),
  });
  app(`/launch?from=${ID}`);
  await go("Pipeline");
  const entry = await screen.findByRole("combobox", { name: /^Entry script/ });
  expect(entry).toHaveValue("main_cellpose.nf");
  await userEvent.click(await launchOn());
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({ workflow: { main_script: "main_cellpose.nf" } });
});

test("#351: a copied entry script the pipeline no longer lists is shown, marked not found", async () => {
  serve({
    [`${URL_}:launch-template`]: { ...TEMPLATE, workflow: { ...TEMPLATE.workflow, main_script: "main_old.nf" } },
    [URL_]: { ...DETAIL, ...run({ state: "failed", name: "wgs-cohort-12" }) },
    "/api/v1/workflows:inspect": { ...INSPECTED, main_scripts: ["main.nf"] },
    "/api/v1/runs?": { items: [], next: null },
  });
  app(`/launch?from=${ID}`);
  await go("Pipeline");
  const entry = await screen.findByRole("combobox", { name: /^Entry script/ });
  expect(entry).toHaveValue("main_old.nf");
  expect(entry).toHaveDisplayValue("main_old.nf (not found)");
});

test("2026-12-08: a copy keeps the run's edited sheet and sends it again", async () => {
  const posted: Record<string, unknown>[] = [];
  const sheet = "sample,fastq_1\nS1,/g/reads/S1_R1.fastq.gz\n";
  serve({
    [`${URL_}:launch-template`]: { ...TEMPLATE, samplesheets: { input: sheet } },
    [URL_]: { ...DETAIL, ...run({ state: "failed", name: "wgs-cohort-12" }) },
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (posted.push(JSON.parse(String(init?.body))), json(201, { id: "run_2", name: "x", state: "queued" })),
  });
  app(`/launch?from=${ID}`);
  await userEvent.click(await launchOn());
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({ params: { input: "samplesheet.csv" }, samplesheets: { input: sheet } });
});
