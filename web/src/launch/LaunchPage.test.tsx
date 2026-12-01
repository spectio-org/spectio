import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ICONS } from "../icons";
import { LayoutContext } from "../shell/layout";
import { LaunchPage } from "./LaunchPage";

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
  schema: {
    type: "object",
    required: ["input"],
    properties: { input: { type: "string" }, depth: { type: "integer", default: 3 } },
  },
  schema_source: "nextflow_schema.json",
  profiles: ["docker", "test"],
};

function json(status: number, body: unknown): Response {
  const type = status >= 400 ? "application/problem+json" : "application/json";
  return new Response(JSON.stringify(body), { status, headers: { "content-type": type } });
}

const fetchMock = vi.fn<typeof fetch>();
// The Profile row and the catalog picker read their lists on their own (LaunchProfile and
// LaunchCatalog tests): they fail here, so the form sends no execution profile and the calls below are
// the form's own.
// /features too: the Workflow map (graph/features.ts) reads it on its own.
beforeEach(() =>
  vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) =>
    ["/api/v1/execution-profiles", "/api/v1/computes", "/api/v1/catalog", "/api/v1/features"].includes(String(url)) ? Promise.resolve(json(500, { title: "x" })) : fetchMock(url, init),
  ),
);
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

function page(onLaunched = vi.fn(), phone = false) {
  render(
    <MantineProvider>
      <LayoutContext.Provider value={{ phone, titleRow: null }}>
        <LaunchPage onLaunched={onLaunched} />
      </LayoutContext.Provider>
    </MantineProvider>,
  );
  return onLaunched;
}

const pipeline = () => screen.getByRole("textbox", { name: /^Pipeline/ });
/** The Launch beside the form (the aside's, or the phone's pinned bar); the page head has one too. */
const go = async (title: string) => {
  if (!screen.queryByRole("group", { name: title })) await userEvent.click(screen.getByRole("button", { name: `Go to ${title}` }));
};
/** Launch is on the last step: opens it, then gives the button. */
const launch = async () => {
  await go("Review & launch");
  return screen.getByRole("button", { name: "Launch" });
};

/** Loads a pipeline on step 1, then opens `step` (stays on Pipeline without one). */
async function load(inspected: unknown = INSPECTED, location = "/data/rnaseq", step?: string) {
  await go("Pipeline");
  fetchMock.mockResolvedValueOnce(json(200, inspected));
  await userEvent.type(pipeline(), location);
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText(/form from nextflow_schema.json|no parameter schema/);
  if (step) await go(step);
}
const loadP = (inspected: unknown = INSPECTED) => load(inspected, "/data/rnaseq", "Parameters");

test('the page title is "Launch a workflow"', () => {
  page();
  expect(screen.getByRole("heading", { level: 1, name: "Launch a workflow" })).toBeInTheDocument();
});

test("Revision shows only once the Pipeline field reads as a repository (UX-G2-08)", async () => {
  page();
  await userEvent.type(pipeline(), "/data/rnaseq");
  expect(screen.queryByRole("textbox", { name: /Revision/ })).toBeNull();
  await userEvent.clear(pipeline());
  await userEvent.type(pipeline(), "nf-core/rnaseq");
  const revision = screen.getByRole("textbox", { name: /Revision/ });
  expect(revision).toBeRequired();
  expect(screen.getByText("Read as GitHub: https://github.com/nf-core/rnaseq")).toBeInTheDocument();
});

test("Load inspects; the guess is pressed; Launch waits for the required field, then posts", async () => {
  const onLaunched = page();
  expect((await launch())).toHaveAttribute("aria-disabled", "true");
  expect((await launch())).toHaveAccessibleDescription("Load a pipeline first");
  await load();
  const [url] = fetchMock.mock.calls[0];
  expect(url).toBe("/api/v1/workflows:inspect?location=%2Fdata%2Frnaseq");
  expect(screen.getByRole("button", { name: "Nextflow" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText(/Guessed from main.nf/)).toBeInTheDocument();
  expect((await launch())).toHaveAttribute("aria-disabled", "true");
  expect((await launch())).toHaveAccessibleDescription("Fill the required field: input");
  await userEvent.click((await launch())); // aria-disabled: nothing is sent
  expect(fetchMock).toHaveBeenCalledTimes(1);

  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/samples.csv");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ }), "docker");
  expect((await launch())).not.toHaveAttribute("aria-disabled");
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1", name: "rnaseq-x", state: "queued" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  const [postUrl, init] = fetchMock.mock.calls[1];
  expect(postUrl).toBe("/api/v1/runs");
  expect(init?.method).toBe("POST");
  expect(JSON.parse(String(init?.body))).toEqual({
    workflow: { location: "/data/rnaseq", revision: null, engine: "nextflow" },
    profiles: ["docker"],
    params: { input: "/data/samples.csv" }, // depth kept its default: not sent
  });
});

test("an edit of the Pipeline field cancels the inspect in flight", async () => {
  page();
  let signal: AbortSignal | undefined;
  fetchMock.mockImplementationOnce((_url, init) => {
    signal = init?.signal ?? undefined;
    return new Promise((_resolve, reject) =>
      signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
    );
  });
  await userEvent.type(pipeline(), "/data/rnaseq");
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  expect(screen.getByRole("button", { name: /Loading/ })).toHaveAttribute("aria-busy", "true");
  await userEvent.type(pipeline(), "2");
  expect(signal?.aborted).toBe(true);
  expect(screen.getByRole("button", { name: "Load" })).not.toHaveAttribute("aria-busy", "true");
  expect(screen.queryByRole("alert")).toBeNull(); // a cancel is not an error
  await userEvent.clear(pipeline());
  await load();
  await userEvent.type(pipeline(), "2"); // an edit after a load forgets its guess too (CR-P3T19-01)
  for (const name of ["Nextflow", "Snakemake"]) {
    expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "false");
  }
});

test("an integer enum is sent as its integer, not its text (CR-P3T19-02)", async () => {
  const onLaunched = page();
  const schema = { type: "object", properties: { level: { type: "integer", enum: [1, 2] } } };
  await loadP({ ...INSPECTED, schema });
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^level/ }), "2");
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1", name: "rnaseq-x", state: "queued" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).params).toEqual({ level: 2 });
});

test("a 422 of inspect lands on the Pipeline field", async () => {
  page();
  fetchMock.mockResolvedValueOnce(
    json(422, { status: 422, errors: [{ field: "location", message: "not a directory" }] }),
  );
  await userEvent.type(pipeline(), "/nope");
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  await waitFor(() => expect(pipeline()).toHaveAttribute("aria-invalid", "true"));
  expect(pipeline()).toHaveAccessibleDescription(expect.stringContaining("not a directory"));
});

test("a 422 of the launch maps each error onto its field, with aria-describedby", async () => {
  page();
  await loadP();
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "x");
  fetchMock.mockResolvedValueOnce(
    json(422, {
      status: 422,
      errors: [
        { field: "params.input", message: "is not a file" },
        { field: "workflow.engine", message: "no main.nf in this pipeline" },
        { field: "name", message: "too long" },
      ],
    }),
  );
  await userEvent.click((await launch()));
  // the Run name is on the review; the other two fields are on their own steps (and listed as problems)
  expect(screen.getByRole("textbox", { name: /Run name/ })).toHaveAccessibleDescription(expect.stringContaining("too long"));
  expect(screen.getAllByRole("link").map((a) => a.textContent)).toEqual(expect.arrayContaining(["is not a file", "no main.nf in this pipeline"]));
  await go("Parameters");
  const input = screen.getByRole("textbox", { name: /^input/ });
  await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
  expect(input).toHaveAccessibleDescription(expect.stringContaining("is not a file"));
  await go("Pipeline");
  expect(screen.getByRole("group", { name: "Engine" })).toHaveAccessibleDescription(
    expect.stringContaining("no main.nf in this pipeline"),
  );
});

test("no schema: key/value rows, each labelled with its row", async () => {
  page();
  await loadP({ ...INSPECTED, schema: null, schema_source: "none" });
  await userEvent.click(screen.getByRole("button", { name: "Add a parameter" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Name, row 1" }), "outdir");
  await userEvent.type(screen.getByRole("textbox", { name: "Value, row 1" }), "results");
  expect(screen.getByRole("button", { name: "Remove row 1" })).toBeInTheDocument();
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_2" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).params).toEqual({ outdir: "results" });
});

test("both entry files: no guess, Launch says to choose the engine", async () => {
  page();
  await load({ ...INSPECTED, engine: null, engine_files: ["main.nf", "workflow/Snakefile"] });
  expect(screen.getByRole("button", { name: "Nextflow" })).toHaveAttribute("aria-pressed", "false");
  // every reason, in order (FU-P3-86h)
  expect((await launch())).toHaveAccessibleDescription("Choose the engine Fill the required field: input");
  await userEvent.click(screen.getByRole("link", { name: "Choose the engine" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Nextflow" })).toHaveFocus());
});

// An nf-core schema with two groups (LiteLaunch): one with a required field, one without.
const NF_CORE = {
  ...INSPECTED,
  name: "nf-core/rnaseq",
  schema: {
    type: "object",
    $defs: {
      input_output_options: {
        title: "Input/output options",
        description: "Where the pipeline finds its data.",
        fa_icon: "fas fa-folder-open",
        required: ["input"],
        properties: { input: { type: "string", format: "file-path", description: "The samplesheet." }, outdir: { type: "string" } },
      },
      alignment_options: {
        title: "Alignment options",
        fa_icon: "fas fa-dna",
        properties: { min_mapped_reads: { type: "number", default: 5 }, aligner: { type: "string", enum: ["star", "hisat2"] } },
      },
      other: { title: "Other", fa_icon: "fas fa-unknown-thing", properties: { x: { type: "string" } } },
    },
    allOf: [{ $ref: "#/$defs/input_output_options" }, { $ref: "#/$defs/alignment_options" }, { $ref: "#/$defs/other" }],
  },
};
const group = (name: RegExp) => screen.getByRole("region", { name });
const toggle = (name: RegExp) => screen.getByRole("button", { name });

test("UX-PAR-30: each schema group folds, with its icon, description, counts and status; issues open", async () => {
  page();
  await loadP(NF_CORE);
  // A required field still empty: open, and says so.
  const io = toggle(/^Input\/output options/);
  expect(io).toHaveAttribute("aria-expanded", "true");
  expect(io).toHaveAccessibleName("Input/output options 1 required field empty");
  expect(io).toHaveAccessibleDescription("Where the pipeline finds its data. · 2 parameters · 1 required");
  expect(group(/^Input\/output/).querySelector("path")).toHaveAttribute("d", ICONS.folder);
  // Defaults only: folded, and an unknown fa_icon falls back to the neutral icon.
  const align = toggle(/^Alignment options/);
  expect(align).toHaveAttribute("aria-expanded", "false");
  expect(align).toHaveAccessibleName("Alignment options defaults");
  expect(group(/^Alignment/).querySelector("path")).toHaveAttribute("d", ICONS.dna);
  expect(group(/^Other/).querySelector("path")).toHaveAttribute("d", ICONS.sliders);
  expect(screen.getByText("One section per schema group · 0 values differ from their defaults")).toBeInTheDocument();
  // Filled and changed: the status follows, the field's hint says so.
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  expect(io).toHaveAccessibleName("Input/output options 1 required · filled 1 changed");
  expect(screen.getByRole("textbox", { name: /^input/ })).toHaveAccessibleDescription(
    "The samplesheet. · string · file-path · changed · no default",
  );
  await userEvent.click(align);
  await userEvent.type(screen.getByRole("textbox", { name: /^min_mapped_reads/ }), "10");
  expect(align).toHaveAccessibleName("Alignment options 1 changed");
  expect(screen.getByRole("textbox", { name: /^min_mapped_reads/ })).toHaveAccessibleDescription("number · changed · default 5");
  expect(screen.getByText("One section per schema group · 2 values differ from their defaults")).toBeInTheDocument();
});

// A Snakemake config inferred from config/config.yaml (LiteLaunchSnakemake): a nested map is a
// section of dotted keys.
const SNAKEMAKE = {
  ...INSPECTED,
  name: "rna-seq-star-deseq2",
  version: null,
  engine: "snakemake",
  engine_files: ["workflow/Snakefile"],
  main_scripts: [],
  schema_source: "inferred",
  profiles: ["slurm"],
  schema: {
    type: "object",
    properties: {
      samples: { type: "string", default: "config/samples.tsv" },
      ref: { type: "object", default: { species: "homo_sapiens", release: 113 } },
    },
  },
};

test("UX-PAR-31/32: a Snakemake nested map is a section of dotted keys, rebuilt on submit; the preview is YAML", async () => {
  const onLaunched = page();
  fetchMock.mockResolvedValueOnce(json(200, SNAKEMAKE));
  await userEvent.type(pipeline(), "/data/smk");
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText("Loaded");
  await go("Parameters");
  const ref = await screen.findByRole("region", { name: /^ref/ });
  await userEvent.click(within(ref).getByRole("button", { name: /^ref/ }));
  const release = within(ref).getByRole("textbox", { name: "ref.release (optional)" });
  await userEvent.type(release, "114");
  expect(screen.getByText(/passed as --workflow-profile/)).toBeInTheDocument();
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: /^Config preview, as YAML/ })); // folded by default
  const preview = screen.getByLabelText("Config preview, as YAML", { selector: "pre" });
  expect(preview.textContent).toBe("ref:\n  species: homo_sapiens\n  release: 114\n");
  fetchMock.mockResolvedValueOnce(json(422, { status: 422, errors: [{ field: "params.ref.release", message: "no such release" }] }));
  await userEvent.click((await launch()));
  await go("Parameters");
  const again = await screen.findByRole("textbox", { name: "ref.release (optional)" });
  await waitFor(() => expect(again).toHaveAttribute("aria-invalid", "true"));
  expect(again).toHaveAccessibleDescription(expect.stringContaining("no such release"));
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).params).toEqual({ ref: { species: "homo_sapiens", release: 114 } });
  expect(onLaunched).not.toHaveBeenCalled();
});

test("UX-PAR-32: the params.json preview is exactly the params Launch sends", async () => {
  const onLaunched = page();
  await loadP(NF_CORE);
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  await userEvent.click(toggle(/^Alignment options/));
  await userEvent.type(screen.getByRole("textbox", { name: /^min_mapped_reads/ }), "10");
  expect(screen.getByText(/passed as -profile/)).toBeInTheDocument();
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: /^params.json preview/ })); // folded by default
  const preview = screen.getByLabelText("params.json preview", { selector: "pre" });
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  const sent = JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).params;
  expect(JSON.parse(preview.textContent!)).toEqual(sent);
  expect(sent).toEqual({ input: "/data/s.csv", min_mapped_reads: 10 });
  expect(screen.getByText(/passed with -params-file/)).toBeInTheDocument();
});

test("UX-PAR-33: the Loaded card's status, and Where it runs names the engine and the tasks", async () => {
  page();
  await load(NF_CORE);
  const card = screen.getByText("nf-core/rnaseq 3.27.0", { selector: "[data-loaded] *" }).closest("[data-loaded]")!;
  expect(within(card as HTMLElement).getByText("Loaded")).toBeInTheDocument();
  // inbox #91 (b): a manifest name starting "nf-core/" shows the nf-core mark
  expect(within(card as HTMLElement).getByRole("img", { name: "nf-core" })).toBeInTheDocument();
  // "Where it runs" is a section of the main column (ui-spec §4.6, FU-P3-86e3)
  await go("Where & resources");
  const where = screen.getByRole("region", { name: "Where it runs" });
  expect(within(where).getByText("Tasks")).toBeInTheDocument();
  expect(within(where).getByText(/fixed for this server/)).toBeInTheDocument();
});

test("UX-PAR-34: on the phone the pinned bar says why Launch waits, then what it launches", async () => {
  page(vi.fn(), true);
  expect((await launch())).toHaveAccessibleDescription("Load a pipeline first");
  await load({ ...NF_CORE, profiles: ["docker"] }, "/data/rnaseq", "Parameters");
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ }), "docker");
  expect((await launch())).not.toHaveAttribute("aria-disabled");
  expect((await launch())).toHaveAccessibleDescription("Nothing is missing.");
});

test("SEC-P3PARB-01: a schema key Launch refuses is named, not dropped silently", async () => {
  page();
  const schema = JSON.parse('{"type":"object","properties":{"__proto__":{"type":"string"},"depth":{"type":"integer"}}}');
  await loadP({ ...INSPECTED, schema });
  expect(screen.getByRole("textbox", { name: /^depth/ })).toBeInTheDocument();
  expect(screen.getByText(/Not in the form: __proto__/)).toBeInTheDocument();
});

test("P3-parC: one parameter per line: the name with its type, default and state, the input, the help under it", async () => {
  page();
  await loadP(NF_CORE);
  const io = group(/^Input\/output/);
  expect(io.querySelector(".mantine-SimpleGrid-root")).toBeNull();
  const rows = io.querySelectorAll(".launch-param");
  expect(rows).toHaveLength(2);
  const input = screen.getByRole("textbox", { name: /^input/ });
  const row = input.closest(".launch-param")!;
  expect(row).toBe(rows[0]);
  expect(row.querySelectorAll("input, select, textarea")).toHaveLength(1);
  expect(row.querySelector(".launch-param-meta")).toHaveTextContent("string · file-path");
  const help = row.querySelector(".launch-param-help")!;
  expect(help).toHaveTextContent("The samplesheet.");
  expect(input.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // the accessible description is unchanged: help, then type, format and state
  expect(input).toHaveAccessibleDescription("The samplesheet. · string · file-path");
  await userEvent.type(input, "/data/s.csv");
  expect(row.querySelector(".launch-param-meta")).toHaveTextContent("string · file-path · changed · no default");
});

test("P3-parC: one parameter per line in a form of one section too", async () => {
  page();
  await loadP();
  const params = screen.getByRole("region", { name: "Parameters" });
  expect(params.querySelector(".mantine-SimpleGrid-root")).toBeNull();
  expect(params.querySelectorAll(".launch-param")).toHaveLength(2);
});

test("P3-parC: Pipeline, Parameters, Where it runs and the preview are sections that fold, each with its icon tile", async () => {
  page();
  await load(NF_CORE);
  const icon = (name: string) => screen.getByRole("region", { name }).querySelector(".sp-fold-tile path");
  expect(icon("Pipeline")).toHaveAttribute("d", ICONS.route);
  await go("Parameters");
  expect(icon("Parameters")).toHaveAttribute("d", ICONS.sliders);
  await go("Where & resources");
  expect(icon("Where it runs")).toHaveAttribute("d", ICONS.server);
  const fold = screen.getByRole("button", { name: /^Where it runs/ });
  expect(fold).toHaveAttribute("aria-expanded", "true");
  await userEvent.click(fold);
  expect(fold).toHaveAttribute("aria-expanded", "false");
  await go("Review & launch");
  expect(icon("params.json preview")).toHaveAttribute("d", ICONS.fileCode);
  expect(screen.getByRole("region", { name: "params.json preview" })).toHaveClass("launch-preview-card");
});

test("UI-13: Launch is the last step's only button, with its reason; the steps before have Next (ui-spec §12.4)", async () => {
  const onLaunched = page();
  expect(screen.queryByRole("button", { name: "Launch" })).toBeNull();
  const next = screen.getByRole("button", { name: /^Next:/ });
  expect(next).toHaveAttribute("aria-disabled", "true");
  expect(next).toHaveAccessibleDescription("Load a pipeline first");
  await loadP();
  await go("Review & launch");
  expect(screen.getAllByRole("button", { name: "Launch" })).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Launch" })).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("button", { name: "Launch" })).toHaveAccessibleDescription("Fill the required field: input");
  await go("Parameters");
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  const head = await launch();
  expect(head).not.toHaveAttribute("aria-disabled");
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1" }));
  await userEvent.click(head);
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
});

test("P3-parC: on the phone Next is the pinned bar's button, Launch is on the last step", () => {
  page(vi.fn(), true);
  expect(screen.queryByRole("button", { name: "Launch" })).toBeNull();
  expect(screen.getByRole("button", { name: /^Next:/ }).closest(".launch-bar")).not.toBeNull();
});

test("P3-parC: the engine buttons show the Nextflow and Snakemake marks", () => {
  page();
  for (const name of ["Nextflow", "Snakemake"]) {
    const img = screen.getByRole("button", { name }).querySelector("img.sp-engine-mark");
    expect(img).toHaveAttribute("src", expect.stringContaining(`logo-${name.toLowerCase()}`));
    expect(img).toHaveAttribute("alt", ""); // the button's text names the engine
  }
});

test("P3-parC: a pipeline not named nf-core/ shows its engine's mark on the Loaded card", async () => {
  page();
  await load();
  const card = screen.getByText("rnaseq 3.27.0", { selector: "[data-loaded] *" }).closest("[data-loaded]") as HTMLElement;
  expect(within(card).getByRole("img", { name: "Nextflow" })).toBeInTheDocument();
});

test("CR-P3PARC-01: a boolean is a row too: the name with its type, default and state, the help under it", async () => {
  page();
  const schema = {
    type: "object",
    properties: { skip_qc: { type: "boolean", default: false, description: "Skip the QC steps." } },
  };
  await loadP({ ...INSPECTED, schema });
  const box = screen.getByRole("checkbox", { name: /^skip_qc/ });
  const row = box.closest(".launch-param")!;
  expect(row.querySelector(".launch-param-meta")).toHaveTextContent("boolean · default false");
  expect(row.querySelector(".launch-param-help")).toHaveTextContent("Skip the QC steps.");
  expect(box).toHaveAccessibleDescription("Skip the QC steps. · boolean · default false");
  await userEvent.click(box);
  expect(row.querySelector(".launch-param-meta")).toHaveTextContent("boolean · changed · default false");
  expect(box).toHaveAccessibleDescription("Skip the QC steps. · boolean · changed · default false");
});

// The client check (Thomas, 2026-10-31, todo.md UI; P1 Task 32): each value against its schema type
// before Launch; the error on its field, tied by aria-describedby; Launch stays disabled with the
// reason as text; the server still checks.
const CHECKED = {
  ...INSPECTED,
  schema: {
    type: "object",
    required: ["input"],
    properties: {
      input: { type: "string", pattern: "\\.csv$" },
      depth: { type: "integer", minimum: 1, maximum: 9, default: 3 },
      ratio: { type: "number" },
      flag: { type: "boolean" },
    },
  },
};

test("each row says required or optional, as text in its accessible name", async () => {
  page();
  await loadP(CHECKED);
  expect(screen.getByRole("textbox", { name: "input (required)" })).toBeRequired();
  // the word replaces Mantine's asterisk (CR-P3T32-01)
  expect(document.querySelector(".mantine-InputWrapper-required")).toBeNull();
  expect(screen.getByRole("textbox", { name: "depth (optional)" })).not.toBeRequired();
  expect(screen.getByRole("checkbox", { name: "flag (optional)" })).toBeInTheDocument();
});

test("a value of the wrong type shows its error on the field and keeps Launch disabled, with the reason", async () => {
  page();
  await loadP(CHECKED);
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  expect(await launch()).not.toHaveAttribute("aria-disabled");
  await go("Parameters");
  const depth = () => screen.getByRole("textbox", { name: /^depth/ });
  expect(depth()).toHaveAttribute("inputmode", "numeric");
  expect(depth()).not.toHaveAttribute("type", "number"); // a checked text input
  await userEvent.type(depth(), "12");
  expect(depth()).toHaveAttribute("aria-invalid", "true");
  expect(depth()).toHaveAccessibleDescription(expect.stringContaining("Must be at most 9."));
  expect(await launch()).toHaveAttribute("aria-disabled", "true");
  expect(await launch()).toHaveAccessibleDescription("Fix depth: Must be at most 9.");
  await userEvent.click(await launch()); // nothing is sent; the form opens the field
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await userEvent.clear(await screen.findByRole("textbox", { name: /^depth/ }));
  await userEvent.type(depth(), "4");
  expect(depth()).toHaveAttribute("aria-invalid", "false");
  expect(await launch()).not.toHaveAttribute("aria-disabled");
  await go("Parameters");
  const ratio = screen.getByRole("textbox", { name: /^ratio/ });
  expect(ratio).toHaveAttribute("inputmode", "decimal");
  await userEvent.type(ratio, "1,5");
  expect(ratio).toHaveAccessibleDescription(expect.stringContaining("Must be a number, such as 0.5."));
});

test("an empty required field says so on the field once Launch is pressed; a wrong value says what is wrong", async () => {
  page();
  await loadP(CHECKED);
  const input = screen.getByRole("textbox", { name: /^input/ });
  expect(input).toHaveAttribute("aria-invalid", "false"); // not before anyone touched it
  await userEvent.click((await launch())); // blocked: the form opens the field
  const again = await screen.findByRole("textbox", { name: /^input/ });
  expect(again).toHaveAttribute("aria-invalid", "true");
  expect(again).toHaveAccessibleDescription(expect.stringContaining("Required: give a value."));
  await userEvent.type(again, "/data/s.tsv");
  expect(again).toHaveAccessibleDescription(expect.stringContaining("Must match the pattern \\.csv$."));
});

test("the server still checks: a refusal of a value the client let through shows on its field", async () => {
  page();
  await loadP(CHECKED);
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  fetchMock.mockResolvedValueOnce(json(422, { status: 422, errors: [{ field: "params.input", message: "is not a file" }] }));
  await userEvent.click((await launch()));
  await go("Parameters");
  const input = screen.getByRole("textbox", { name: /^input/ });
  await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
  expect(input).toHaveAccessibleDescription(expect.stringContaining("is not a file"));
});

// The aside (ui-spec §4.6 layout note, FU-P3-86h; boards LiteLaunch and MLiteLaunch): the summary,
// "Before Launch" as the list of every reason, the preview folded, both Launch described by the list.
const before = () => screen.getByRole("status", { name: "Before Launch" });

test("FU-P3-86h: Before Launch lists every reason, each a link that moves focus to its field", async () => {
  page();
  await loadP(CHECKED);
  await userEvent.type(screen.getByRole("textbox", { name: /^depth/ }), "12");
  const links = within(before()).getAllByRole("link");
  expect(links.map((a) => a.textContent)).toEqual(["Fill the required field: input", "Fix depth: Must be at most 9."]);
  await userEvent.click(links[1]);
  expect(screen.getByRole("textbox", { name: /^depth/ })).toHaveFocus();
  await userEvent.click(links[0]);
  expect(screen.getByRole("textbox", { name: /^input/ })).toHaveFocus();
  // Launch is described by the whole list, and the reasons are the one link style (ui-spec §12.10)
  for (const a of links) expect(a).toHaveClass("mantine-Anchor-root");
  const button = await launch();
  expect(button).toHaveAttribute("aria-describedby", before().id);
  expect(button).toHaveAccessibleDescription("Fill the required field: input Fix depth: Must be at most 9.");
});

test("FU-P3-86h: a reason's link opens the folded section of its field", async () => {
  page();
  await loadP(CHECKED);
  await userEvent.click(screen.getByRole("button", { name: /^Parameters/ }));
  expect(screen.queryByRole("textbox", { name: /^input/ })).toBeNull();
  await userEvent.click(within(before()).getByRole("link", { name: "Fill the required field: input" }));
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^input/ })).toHaveFocus());
});

test("CR-P3FU86H-01: a reason's link opens a folded group that already has a server error", async () => {
  page();
  await loadP(NF_CORE);
  const input = screen.getByRole("textbox", { name: /^input/ });
  await userEvent.type(input, "/data/s.csv");
  fetchMock.mockResolvedValueOnce(json(422, { status: 422, errors: [{ field: "params.outdir", message: "is not writable" }] }));
  await userEvent.click((await launch()));
  await go("Parameters");
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^outdir/ })).toHaveAttribute("aria-invalid", "true"));
  await userEvent.clear(await screen.findByRole("textbox", { name: /^input/ }));
  const io = toggle(/^Input\/output options/);
  await userEvent.click(io);
  expect(io).toHaveAttribute("aria-expanded", "false");
  await userEvent.click(within(before()).getByRole("link", { name: "Fill the required field: input" }));
  await waitFor(() => expect(screen.getByRole("textbox", { name: /^input/ })).toHaveFocus());
});

test("FU-P3-86h: Load a pipeline first links the Pipeline field; nothing missing says so", async () => {
  page();
  await userEvent.click(within(before()).getByRole("link", { name: "Load a pipeline first" }));
  expect(pipeline()).toHaveFocus();
  await loadP();
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  expect(before()).toHaveTextContent("Nothing is missing.");
  expect(within(before()).queryByRole("link")).toBeNull();
  expect((await launch())).toHaveAccessibleDescription("Nothing is missing.");
});

test("FU-P3-86h: the aside has the summary, then Before Launch, the preview folded (Launch is in the head, UI-13)", async () => {
  page();
  await loadP();
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ }), "docker");
  const aside = screen.getByRole("complementary", { name: "Launch" });
  const summary = within(aside).getByRole("region", { name: "Summary" });
  const facts = [...summary.querySelectorAll("dt")].map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
  expect(facts).toEqual([
    ["Pipeline", "rnaseq 3.27.0"],
    ["Engine", "Nextflow 26.10.4"],
    ["Config profile", "docker"],
    ["Parameters", "the pipeline's defaults"],
    ["Profile", "the server's default"],
    ["Run resources", "from the execution profile"], // FU-P3-110d, ui-spec §4.6
    ["Extra config", "none"],
    ["Engine head", "…"],
    ["Tasks", "by Nextflow, in the server's default profile"],
    ["Run directory", "…"],
  ]);
  expect(within(aside).queryByRole("button", { name: "Launch" })).toBeNull();
  // every section is a card, the summary's title a card title (ui-spec §12.7)
  expect(screen.getByRole("region", { name: "Parameters" })).toHaveClass("sp-card");
  expect(within(summary).getByRole("heading", { name: "Summary" }).tagName).toBe("H3");
  const order = [summary, before()];
  for (let i = 1; i < order.length; i++) {
    expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
});

test("FU-P3-86h: on the phone the summary comes after Parameters", async () => {
  page(vi.fn(), true);
  await loadP();
  const params = screen.getByRole("region", { name: "Parameters" });
  const summary = screen.getByRole("region", { name: "Summary" });
  expect(params.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("FU-P3-108b: a link to a field in a folded group moves focus to it once open, and scrolls it into view", async () => {
  const scroll = vi.fn();
  Element.prototype.scrollIntoView = scroll;
  try {
    page();
    await loadP(NF_CORE);
    const io = toggle(/^Input\/output options/);
    await userEvent.click(io);
    expect(io).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(within(before()).getByRole("link", { name: "Fill the required field: input" }));
    const input = await screen.findByRole("textbox", { name: /^input/ });
    await waitFor(() => expect(input).toHaveFocus());
    expect(scroll.mock.contexts).toContain(input);
  } finally {
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  }
});

test("FU-P3-108b: the Engine head reads the same in Where it runs and in the summary", async () => {
  page();
  await go("Where & resources");
  const heads = [...document.querySelectorAll("dt")].filter((dt) => dt.textContent === "Engine head");
  expect(heads.map((dt) => dt.nextElementSibling?.textContent)).toEqual(["Not chosen yet", "Not chosen yet"]);
});

test("CR-P3UI13-03: a launch error shows on the review, and no pinned bar is drawn on the desktop", async () => {
  page();
  await loadP();
  await userEvent.type(screen.getByRole("textbox", { name: /^input/ }), "/data/s.csv");
  fetchMock.mockResolvedValueOnce(json(500, { status: 500, title: "Server error" }));
  await userEvent.click((await launch()));
  const alert = await screen.findByText(/^Not launched: /);
  expect(alert).toBeInTheDocument();
  expect(document.querySelector(".launch-bar")).toBeNull();
});

// --- Effective parameters (api §5.12): each field shows its effective default as its value with
// the source under it; another profile asks inspect again; only the values the user changed are
// sent; a required field no source fills blocks only when the sources are complete, and a launch
// whose answer carries warnings shows them. ---------------------------------------------

const EFFECTIVE = {
  ...INSPECTED,
  defaults: { depth: { value: 7, source: "config" } },
  defaults_complete: true,
};

test("§5.12: each field shows its effective default as its value, with the source under it", async () => {
  page();
  await loadP(EFFECTIVE);
  const depth = screen.getByRole("textbox", { name: /^depth/ });
  expect(depth).toHaveValue("7");
  expect(depth.closest(".launch-param")).toHaveTextContent("from the pipeline's config");
  // a required field no source fills still blocks Launch (sources complete)
  expect(screen.getByRole("textbox", { name: /^input/ })).toHaveValue("");
  expect((await launch())).toHaveAttribute("aria-disabled", "true");
  expect((await launch())).toHaveAccessibleDescription("Fill the required field: input");
});

test("§5.12: choosing another profile asks inspect again, and its defaults fill the form", async () => {
  const onLaunched = page();
  await loadP(EFFECTIVE);
  fetchMock.mockResolvedValueOnce(
    json(200, {
      ...INSPECTED,
      defaults: {
        input: { value: "/data/samples.csv", source: "profile" },
        depth: { value: 7, source: "config" },
      },
      defaults_complete: true,
    }),
  );
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ }), "docker");
  const input = await screen.findByRole("textbox", { name: /^input/ });
  await waitFor(() => expect(input).toHaveValue("/data/samples.csv"));
  expect(fetchMock.mock.calls[1][0]).toBe("/api/v1/workflows:inspect?location=%2Fdata%2Frnaseq&profiles=docker");
  expect(input.closest(".launch-param")).toHaveTextContent("from profile docker");
  expect((await launch())).not.toHaveAttribute("aria-disabled"); // the profile's default fills the required field
  // the prefilled defaults are not sent: only what the user changes (§5.12)
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1", name: "rnaseq-x", state: "queued" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).params).toEqual({});
});

test("§5.12: a failed re-ask after a profile change says so; the form keeps the previous values", async () => {
  page();
  await loadP(EFFECTIVE);
  fetchMock.mockResolvedValueOnce(json(500, { title: "x" })); // the re-ask fails
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ }), "docker");
  // the re-ask names the chosen profile (CR-07)
  expect(fetchMock.mock.calls[1][0]).toBe("/api/v1/workflows:inspect?location=%2Fdata%2Frnaseq&profiles=docker");
  expect(
    await screen.findByText("Could not read the profile's values: the form shows the previous ones"),
  ).toBeInTheDocument();
  const depth = screen.getByRole("textbox", { name: /^depth/ }); // the previous values stay
  expect(depth).toHaveValue("7");
  expect(depth.closest(".launch-param")).toHaveTextContent("from the pipeline's config");
  // a later answer clears the note (CR-06)
  fetchMock.mockResolvedValueOnce(json(200, EFFECTIVE));
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ }), "test");
  await waitFor(() =>
    expect(screen.queryByText("Could not read the profile's values: the form shows the previous ones")).toBeNull(),
  );
});

test("§5.12: the form sends only the values the user changed, not the prefilled defaults", async () => {
  const onLaunched = page();
  await loadP({
    ...EFFECTIVE,
    defaults: {
      input: { value: "/data/samples.csv", source: "config" },
      depth: { value: 7, source: "config" },
    },
  });
  const depth = screen.getByRole("textbox", { name: /^depth/ });
  await userEvent.clear(depth);
  await userEvent.type(depth, "9");
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).params).toEqual({ depth: 9 });
});

test("§5.12: sources not complete: a required field no source fills is a warning, and Launch stays enabled", async () => {
  const onLaunched = page();
  await loadP({ ...EFFECTIVE, defaults_complete: false });
  expect(screen.getByRole("textbox", { name: /^input/ })).toHaveValue("");
  expect((await launch())).not.toHaveAttribute("aria-disabled");
  expect(
    within(before()).getByRole("link", {
      name: "Warning, not a blocker: the required field input has no value; the engine's own check has the last word",
    }),
  ).toBeInTheDocument();
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  await go("Parameters");
  expect(screen.getByRole("textbox", { name: /^input/ })).toHaveAttribute("aria-invalid", "false");
});

test("§5.12: a 201 with warnings shows them, one line each, after Launch", async () => {
  const onLaunched = page();
  await load({
    ...EFFECTIVE,
    defaults: {
      input: { value: "/data/samples.csv", source: "config" },
      depth: { value: 7, source: "config" },
    },
  });
  fetchMock.mockResolvedValueOnce(
    json(201, {
      id: "run_1",
      name: "rnaseq-x",
      state: "queued",
      warnings: [
        { field: "params.input", message: "'input' is a required property" },
        { field: "params.depth", message: "'depth' is a required property" },
      ],
    }),
  );
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  const banner = screen.getByRole("status", { name: "Launched with warnings" });
  expect(within(banner).getAllByRole("listitem")).toHaveLength(2);
  expect(within(banner).getByText("params.input: 'input' is a required property")).toBeInTheDocument();
  expect(within(banner).getByText("params.depth: 'depth' is a required property")).toBeInTheDocument();
});

// #351: a Nextflow pipeline whose entry script is not main.nf (inbox #161 finding 17)
const MULTI = {
  ...INSPECTED,
  engine_files: [],
  main_scripts: ["main_cellpose.nf", "main_eubibridge_single.nf"],
  schema: null,
  schema_source: "none",
};

test("with no main.nf, the Entry script is required and sent as workflow.main_script", async () => {
  const onLaunched = page();
  await load(MULTI);
  expect(screen.getByRole("button", { name: "Nextflow" })).toHaveAttribute("aria-pressed", "true");
  const entry = screen.getByRole("combobox", { name: /^Entry script/ });
  expect(entry).toBeRequired();
  expect(entry).toHaveValue("");
  expect((await launch())).toHaveAttribute("aria-disabled", "true");
  expect((await launch())).toHaveAccessibleDescription("Choose the entry script");
  const before = screen.getByRole("status", { name: "Before Launch" });
  await userEvent.click(within(before).getByRole("link", { name: "Choose the entry script" }));
  await waitFor(() => expect(screen.getByRole("combobox", { name: /^Entry script/ })).toHaveFocus());
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^Entry script/ }), "main_eubibridge_single.nf");
  expect((await launch())).not.toHaveAttribute("aria-disabled");
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1", name: "x", state: "queued" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  const [, init] = fetchMock.mock.calls[1];
  expect(JSON.parse(String(init?.body)).workflow).toEqual({
    location: "/data/rnaseq",
    revision: null,
    engine: "nextflow",
    main_script: "main_eubibridge_single.nf",
  });
});

test("with main.nf among several, Entry script defaults to it and sends nothing for it", async () => {
  const onLaunched = page();
  await load({ ...MULTI, engine_files: ["main.nf"], main_scripts: ["main.nf", "main_cellpose.nf"] });
  const entry = screen.getByRole("combobox", { name: /^Entry script/ });
  expect(entry).toHaveValue("main.nf");
  expect(entry).not.toBeRequired();
  fetchMock.mockResolvedValueOnce(json(201, { id: "run_1", name: "x", state: "queued" }));
  await userEvent.click((await launch()));
  await waitFor(() => expect(onLaunched).toHaveBeenCalledWith("run_1"));
  const [, init] = fetchMock.mock.calls[1];
  expect(JSON.parse(String(init?.body)).workflow).not.toHaveProperty("main_script");
});

test("main.nf alone shows no Entry script field", async () => {
  page();
  await load({ ...INSPECTED, main_scripts: ["main.nf"] });
  expect(screen.queryByRole("combobox", { name: /^Entry script/ })).toBeNull();
});
