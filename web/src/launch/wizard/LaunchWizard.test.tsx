import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { app, fetched, json, serve, viewport, pathField } from "../../testing";
import { DRAFT_KEY } from "./draft";

// The wizard's own behaviour: the routes `/launch/<step>` and the redirects of today's links, Back and
// Next keeping every value, the stepper, the draft in sessionStorage, and the phone's "Step 3 of 5".
// Five steps since Inputs has its own (Thomas, 2026-12-08); a pipeline whose inspect has no `inputs`
// keeps every parameter on Parameters.

const INSPECTED = {
  location: "/data/rnaseq",
  revision: null,
  engine: "nextflow",
  engine_files: ["main.nf"],
  main_scripts: ["main.nf"],
  name: "rnaseq",
  version: "3.27.0",
  engine_version: "26.10.4",
  engine_versions: { nextflow: "26.10.4", snakemake: "9.27.1" },
  schema: { type: "object", required: ["input"], properties: { input: { type: "string" }, depth: { type: "integer", default: 3 } } },
  schema_source: "nextflow_schema.json",
  profiles: ["docker", "test"],
};
const answers = { "/api/v1/runs": { items: [], next: null }, "/api/v1/workflows:inspect": INSPECTED };

afterEach(() => vi.unstubAllGlobals());

const go = (title: string) => userEvent.click(screen.getByRole("button", { name: `${title === "Review & launch" ? "Open" : "Edit"} ${title}` }));
const stepper = () => within(screen.getByRole("navigation", { name: "Launch steps" }));
const next = () => screen.getByRole("button", { name: /^Next:/ });

test("/launch redirects to the Pipeline step", async () => {
  const router = app("/launch");
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/pipeline"));
  expect(await pathField()).toBeInTheDocument();
});

test("an unknown step falls back to Pipeline", async () => {
  serve(answers);
  const router = app("/launch/bogus");
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/pipeline"));
});

test("/launch?location=<directory> lands on Inputs with the pipeline loaded", async () => {
  const mock = serve(answers);
  const router = app("/launch?location=%2Fdata%2Frnaseq");
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/inputs"));
  expect(router.state.location.search).toMatchObject({ location: "/data/rnaseq" });
  expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText("Inputs")).toBeInTheDocument();
  // no `inputs` from this server: the step says so, and the parameters are one step on
  expect(await screen.findByText(/declares no input this page can read/)).toBeInTheDocument();
  await userEvent.click(next());
  expect(await screen.findByRole("textbox", { name: /^input/ })).toBeInTheDocument();
  expect(fetched(mock)).toContain("/api/v1/workflows:inspect?location=/data/rnaseq");
});

test("/launch?location=<repository> without a revision stays on Pipeline and asks for it", async () => {
  const router = app("/launch?location=nf-core%2Frnaseq");
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/pipeline"));
  expect(await screen.findByRole("textbox", { name: /Revision/ })).toBeInTheDocument();
});

test("/launch/review?location= opens on Review, loading the pipeline (a quick launch link)", async () => {
  const mock = serve(answers);
  const router = app("/launch/review?location=%2Fdata%2Frnaseq");
  expect(router.state.location.pathname).toBe("/launch/review");
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/workflows:inspect?location=/data/rnaseq"));
  const launch = await screen.findByRole("button", { name: "Launch" });
  expect(launch).toHaveAttribute("aria-disabled", "true"); // `input` is still empty
  expect(launch).toHaveAccessibleDescription("Fill the required field: input");
});

test("/launch?from=<run> lands on Inputs", async () => {
  serve({ "/api/v1/runs": { items: [], next: null } });
  const router = app("/launch?from=run_01JBC6Q4ZK7M8N2P3R5S7T9V1W");
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/inputs"));
  expect(router.state.location.search).toMatchObject({ from: "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W" });
});

test("Next waits for the pipeline; then Back and Next keep every value, and Launch posts them", async () => {
  const mock = serve({ ...answers, "/api/v1/runs": (_url: URL, init?: RequestInit) => (init?.method === "POST" ? json(201, { id: "run_1", name: "x", state: "queued" }) : json(200, { items: [], next: null })) });
  const router = app("/launch/pipeline");
  await userEvent.type(await pathField(), "/data/rnaseq");
  expect(next()).toHaveAttribute("aria-disabled", "true");
  expect(next()).toHaveAccessibleDescription("Load a pipeline first");
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText("Loaded");
  expect(stepper().getByRole("button", { name: /^Step 1: Pipeline/ })).toHaveAttribute("aria-current", "step");
  await userEvent.click(next());
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/inputs"));
  expect(stepper().getByRole("button", { name: /^Step 2: Inputs/ })).toHaveAttribute("aria-current", "step");
  await userEvent.click(next());
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/parameters"));

  await userEvent.type(await screen.findByRole("textbox", { name: /^input/ }), "/data/s.csv");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /profile/ }), "docker");
  await userEvent.click(next()); // where it runs
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/where"));
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(await screen.findByRole("textbox", { name: /^input/ })).toHaveValue("/data/s.csv"); // kept
  expect(screen.getByRole("combobox", { name: /profile/ })).toHaveValue("docker");

  await userEvent.click(stepper().getByRole("button", { name: /^Step 5: Review/ }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/review"));
  const table = await screen.findByRole("table", { name: "Changed parameters" });
  expect(within(table).getByText("/data/s.csv")).toBeInTheDocument();
  await userEvent.type(screen.getByRole("textbox", { name: /^Run name/ }), "my-run");
  const launch = screen.getByRole("button", { name: "Launch" });
  expect(launch).not.toHaveAttribute("aria-disabled");
  await userEvent.click(launch);
  await waitFor(() => expect(router.state.location.pathname).toBe("/runs/run_1"));
  const post = mock.mock.calls.find(([, init]) => init?.method === "POST")!;
  expect(JSON.parse(String(post[1]?.body))).toMatchObject({ name: "my-run", profiles: ["docker"], params: { input: "/data/s.csv" } });
  expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull(); // launched: no draft left
});

test("a Next that is blocked says why and moves focus to the field", async () => {
  serve(answers);
  app("/launch/parameters?location=%2Fdata%2Frnaseq");
  await screen.findByRole("textbox", { name: /^input/ });
  const button = screen.getByRole("button", { name: /^Next:/ });
  expect(button).toHaveAttribute("aria-disabled", "true");
  expect(button).toHaveAccessibleDescription("Fill the required field: input");
  await userEvent.click(button);
  expect(screen.getByRole("textbox", { name: /^input/ })).toHaveFocus();
});

test("a reason in Before Launch opens the step of its field", async () => {
  serve(answers);
  const router = app("/launch/review?location=%2Fdata%2Frnaseq");
  await screen.findByRole("button", { name: "Launch" });
  const before = await screen.findByRole("status", { name: "Before Launch" });
  await userEvent.click(within(before).getByRole("link", { name: "Fill the required field: input" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/parameters"));
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^input/ })).toHaveFocus());
});

test("the summary's step buttons open their steps", async () => {
  serve(answers);
  const router = app("/launch/pipeline");
  await screen.findByRole("button", { name: /Path or Git repository/ });
  await go("Where & resources");
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/where"));
});

test("the draft comes back after leaving the wizard: the fields are put back and the pipeline is read again", async () => {
  const mock = serve(answers);
  const router = app("/launch/pipeline");
  await userEvent.type(await pathField(), "/data/rnaseq");
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText("Loaded");
  await userEvent.click(next()); // Inputs
  await userEvent.click(next()); // Parameters
  await userEvent.type(await screen.findByRole("textbox", { name: /^input/ }), "/data/s.csv");
  expect(JSON.parse(window.sessionStorage.getItem(DRAFT_KEY)!)).toMatchObject({ location: "/data/rnaseq", values: { input: "/data/s.csv" } });
  await router.navigate({ to: "/runs" });
  await router.navigate({ to: "/launch/$step", params: { step: "parameters" } });
  expect(await screen.findByRole("textbox", { name: /^input/ })).toHaveValue("/data/s.csv");
  expect(screen.getByText(/Your launch in progress is back/)).toBeInTheDocument();
  expect(fetched(mock).filter((u) => u.startsWith("/api/v1/workflows:inspect"))).toHaveLength(2);
  await userEvent.click(screen.getByRole("button", { name: "Start over" }));
  expect(window.sessionStorage.getItem(DRAFT_KEY)).toBeNull();
});

test("a blocked sessionStorage does not break the wizard", async () => {
  serve(answers);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("blocked");
  });
  app("/launch/pipeline");
  await userEvent.type(await pathField(), "/data/rnaseq");
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  expect(await screen.findByText("Loaded")).toBeInTheDocument();
  vi.restoreAllMocks();
});

test("on the phone the stepper is one line, Step 3 of 5, and the summary comes after the step", async () => {
  viewport(390);
  serve(answers);
  app("/launch/parameters?location=%2Fdata%2Frnaseq");
  const bar = await screen.findByRole("navigation", { name: "Launch steps" });
  expect(within(bar).getByText("Step 3 of 5")).toBeInTheDocument();
  expect(within(bar).queryByRole("button")).toBeNull();
  const input = await screen.findByRole("textbox", { name: /^input/ });
  const summary = screen.getByRole("button", { name: /^Summary · / });
  expect(input.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("on the phone the summary folds to one line, and opens as a sheet that gives the focus back (UX-20)", async () => {
  viewport(390);
  serve(answers);
  const router = app("/launch/parameters?location=%2Fdata%2Frnaseq");
  await screen.findByRole("textbox", { name: /^input/ });
  const fold = screen.getByRole("button", { name: /^Summary · \d+ to fix$/ });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await userEvent.click(fold);
  const sheet = await screen.findByRole("dialog", { name: "Summary" });
  expect(sheet).toHaveAttribute("aria-modal", "true");
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(fold).toHaveFocus());
  await userEvent.click(fold);
  await userEvent.click(within(await screen.findByRole("dialog", { name: "Summary" })).getByRole("button", { name: "Edit Inputs" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/launch/inputs"));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
});

test("a samplesheet parameter shows its expected columns under the field, the table and an example one fold away", async () => {
  const sheet = { type: "array", items: { properties: { sample: { type: "string" }, fastq_1: { type: "string", format: "file-path", pattern: "^\\S+\\.f(ast)?q\\.gz$" }, fastq_2: { type: "string" } }, required: ["sample", "fastq_1"] } };
  serve({ ...answers, "/api/v1/workflows:inspect": { ...INSPECTED, samplesheets: { input: sheet } } });
  app("/launch/parameters?location=%2Fdata%2Frnaseq");
  const input = await screen.findByRole("textbox", { name: /^input/ });
  const hint = await screen.findByText(/^Expected columns:/);
  expect(hint).toHaveTextContent("Expected columns: sample, fastq_1, fastq_2 (optional)");
  expect(input.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // under the field
  const more = screen.getByText("The columns of input, and an example");
  expect(more.tagName).toBe("SUMMARY");
  await userEvent.click(more);
  expect(screen.getByRole("table", { name: "Columns of input" })).toBeVisible();
  expect(screen.getByLabelText("An example of input").textContent).toBe("sample,fastq_1,fastq_2\nSAMPLE_1,fastq_1.fastq.gz,FASTQ_2_1");
});
