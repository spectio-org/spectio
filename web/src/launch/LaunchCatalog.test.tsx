// The catalog at Launch (FU-P3-87e; ui-spec §4.7.1 "At Launch"): the gallery and its search, the
// Browse catalog table, fill on choose and Load to inspect, the engine as the user's choice, the
// profile and params prefill, the reset rules, Save to catalog in a dialog, and Try leaving out
// saved locations.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, fetched, json, run, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/catalog";
const PATH = "/home/amartin/.spectio/catalog.toml";
const SLURM = { ...VERSION, executor: "slurm" };
const entry = (name: string, over: Record<string, unknown> = {}) => ({
  ...{ name, label: null, engine: "nextflow", location: "nf-core/rnaseq", revision: "3.27.0" },
  ...{ profile: "test", params_file: "conf/test.yaml", etag: `"${name}-1"` },
  ...over,
});
const list = (items: unknown[], state = "ok", detail: string | null = null) => ({ items, file: { path: PATH, state, detail } });
const RNASEQ = entry("rnaseq-test");
const LIVER = entry("liver-qc", { label: "Liver QC", engine: "snakemake", location: "/g/demo-lab/pipelines/liver", revision: null, profile: null, params_file: null });
const INSPECTED = {
  location: "https://github.com/nf-core/rnaseq",
  revision: "3.27.0",
  engine: null,
  engine_files: ["main.nf", "Snakefile"], // no guess: the engine is the entry's
  main_scripts: ["main.nf"],
  name: "nf-core/rnaseq",
  version: "3.27.0",
  engine_version: null,
  engine_versions: { nextflow: "26.10.4", snakemake: "9.27.1" },
  schema: { type: "object", properties: { depth: { type: "integer", default: 3 }, input: { type: "string" }, custom_config_base: { type: "string" } } },
  schema_source: "nextflow_schema.json",
  profiles: ["docker", "test"],
  params_file: {
    path: "conf/test.yaml",
    values: { depth: 5, input: "s3://x/samples.csv", custom_config_base: "/g/lab/conf", foo: 1, bar: "b" },
    code_loading: [
      { field: "params.custom_config_base", value: "/g/lab/conf", writable_by_others: false },
      { field: "params_file", value: "/data/rnaseq/conf/test.yaml", writable_by_others: true },
    ],
    error: null,
  },
};

/** Launch with this catalog; returns the fetch mock and the POST /runs bodies. */
function launchWith(catalog: unknown, more: Record<string, unknown> = {}) {
  const posted: unknown[] = [];
  const mock = serve({
    "/api/v1/version": SLURM,
    "/api/v1/execution-profiles": () => json(500, { title: "x" }),
    [API]: catalog,
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (posted.push(JSON.parse(String(init?.body))), json(201, { id: "run_1", name: "x", state: "queued" })),
    ...more,
  });
  app("/launch/pipeline");
  return { mock, posted };
}
const go = async (step: string) => {
  await screen.findByRole("button", { name: `Go to ${step}` });
  if (!screen.queryByRole("group", { name: step })) await userEvent.click(screen.getByRole("button", { name: `Go to ${step}` }));
};
const gallery = () => screen.findByRole("group", { name: "Pipelines in your catalog" });
/** A catalog card of the gallery, by its entry's label. */
const card = async (label: string) => within(await gallery()).getByRole("button", { name: `Use ${label}` });
const pick = async (label: string) => userEvent.click(await card(label));
const pipeline = () => screen.getByRole("textbox", { name: /^Pipeline/ });
const loadButton = () => screen.getByRole("button", { name: "Load" });
const section = () => screen.getByRole("region", { name: "Pipeline" });
const before = () => screen.getByRole("status", { name: "Before Launch" });
const inspects = (mock: ReturnType<typeof serve>) => fetched(mock).filter((u) => u.startsWith("/api/v1/workflows:inspect"));

test("choosing an entry fills the form and inspects it at once with its params file; Launch sends what the form holds", async () => {
  const { mock, posted } = launchWith(list([LIVER, RNASEQ]));
  const cards = within(await gallery()).getAllByRole("button");
  expect(cards.map((c) => c.getAttribute("aria-label") ?? c.textContent)).toEqual(["Use Liver QC", "Use rnaseq-test", expect.stringContaining("Path or Git repository")]);
  expect(await card("rnaseq-test")).toHaveAccessibleDescription("nf-core/rnaseq@3.27.0");
  await pick("rnaseq-test");
  expect(pipeline()).toHaveValue("nf-core/rnaseq");
  expect(screen.getByRole("textbox", { name: /Revision/ })).toHaveValue("3.27.0");
  expect(screen.queryByRole("group", { name: "Pipelines in your catalog" })).toBeNull(); // the chosen entry is one selected card
  expect(section()).toHaveTextContent("rnaseq-test");
  expect(within(section()).getByRole("button", { name: "Change" })).toBeInTheDocument();
  expect(within(section()).getByRole("link", { name: "Edit the catalog" })).toHaveAttribute("href", "/catalog");
  expect(screen.queryByRole("button", { name: "Manage catalog" })).toBeNull();
  expect(screen.getByRole("button", { name: "Nextflow" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("Nextflow, from the catalog entry")).toBeInTheDocument();
  expect(screen.getByText("From the catalog: rnaseq-test · profile test · parameters from conf/test.yaml")).toHaveAttribute("role", "status");
  expect(await screen.findByText("Loaded")).toBeInTheDocument(); // the choice inspects at once
  expect(inspects(mock)).toEqual(["/api/v1/workflows:inspect?location=nf-core/rnaseq&revision=3.27.0&params_file=conf/test.yaml"]);
  // the engine stays the entry's, though the files allow both
  expect(screen.getByRole("button", { name: "Nextflow" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByText("3 values of conf/test.yaml fill the form and read changed. 2 values of conf/test.yaml have no field in this form, and are not sent: foo, bar")).toBeInTheDocument();
  await go("Parameters");
  expect(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ })).toHaveValue("test");
  expect(screen.getByRole("textbox", { name: /^depth/ })).toHaveValue("5");;
  expect(within(before()).getByText("Warning, not a blocker: conf/test.yaml sets custom_config_base: /g/lab/conf")).toBeInTheDocument();
  expect(within(before()).getByText("Warning, not a blocker: conf/test.yaml loads code or configuration · writable by others")).toBeInTheDocument();
  expect(within(screen.getByRole("region", { name: "Summary" })).getByText(/from the catalog entry rnaseq-test/)).toBeInTheDocument();
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: "Launch" }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({
    workflow: { location: "https://github.com/nf-core/rnaseq", revision: "3.27.0", engine: "nextflow" },
    profiles: ["test"],
    params: { depth: 5, input: "s3://x/samples.csv", custom_config_base: "/g/lab/conf" },
  });
});

test("a code_loading warning names what Launch sends: none for a hidden field or a changed value (SEC-P3FU87E-02)", async () => {
  const hidden = { ...INSPECTED.schema, properties: { ...INSPECTED.schema.properties, custom_config_base: { type: "string", hidden: true } } };
  launchWith(list([RNASEQ]), { "/api/v1/workflows:inspect": { ...INSPECTED, schema: hidden } });
  await pick("rnaseq-test");
  await screen.findByText("Loaded");
  expect(screen.getByText(/have no field in this form, and are not sent: custom_config_base, foo, bar/)).toBeInTheDocument();
  expect(within(before()).queryByText(/sets custom_config_base/)).toBeNull();
  expect(within(before()).getByText("Warning, not a blocker: conf/test.yaml loads code or configuration · writable by others")).toBeInTheDocument();
});

test("a code_loading warning goes when the value is changed in the form (SEC-P3FU87E-02)", async () => {
  launchWith(list([RNASEQ]));
  await pick("rnaseq-test");
  await screen.findByText("Loaded");
  expect(within(before()).getByText("Warning, not a blocker: conf/test.yaml sets custom_config_base: /g/lab/conf")).toBeInTheDocument();
  await go("Parameters");
  await userEvent.clear(screen.getByRole("textbox", { name: /^custom_config_base/ }));
  expect(within(before()).queryByText(/sets custom_config_base/)).toBeNull();
});

test("the params file itself not writable by others is still named before Launch (SEC-P3FU87E-01)", async () => {
  const file = { ...INSPECTED.params_file, code_loading: [{ field: "params_file", value: "/data/rnaseq/conf/test.yaml", writable_by_others: false }] };
  launchWith(list([RNASEQ]), { "/api/v1/workflows:inspect": { ...INSPECTED, params_file: file } });
  await pick("rnaseq-test");
  await screen.findByText("Loaded");
  expect(within(before()).getByText("Warning, not a blocker: conf/test.yaml loads code or configuration")).toBeInTheDocument();
});

test("Change shows the gallery again with the entry selected, and keeps the form and the params file's report", async () => {
  launchWith(list([RNASEQ, LIVER]));
  await pick("rnaseq-test");
  await screen.findByText("Loaded");
  await userEvent.click(screen.getByRole("button", { name: "Change" }));
  expect(await card("rnaseq-test")).toHaveAttribute("aria-pressed", "true");
  expect(await card("Liver QC")).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText(/2 values of conf\/test.yaml have no field in this form, and are not sent: foo, bar/)).toBeInTheDocument();
  expect(within(before()).getByText("Warning, not a blocker: conf/test.yaml sets custom_config_base: /g/lab/conf")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Keep rnaseq-test" }));
  expect(screen.queryByRole("group", { name: "Pipelines in your catalog" })).toBeNull();
  expect(screen.getByText(/^From the catalog: rnaseq-test/)).toBeInTheDocument();
  await go("Parameters");
  expect(screen.getByRole("textbox", { name: /^depth/ })).toHaveValue("5");
});

test("an entry edited from the Loaded card: its Edit opens the new values and sends the new etag (CR-P3FU87E-01)", async () => {
  let item = RNASEQ;
  const puts: RequestInit[] = [];
  launchWith(() => json(200, list([item])), {
    [`${API}/rnaseq-test`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, item);
      puts.push(init);
      item = { ...JSON.parse(String(init.body)), etag: `"rnaseq-test-${puts.length + 1}"` };
      return json(200, item);
    },
  });
  await pick("rnaseq-test");
  await screen.findByText("Loaded");
  await userEvent.click(screen.getByRole("button", { name: "Edit rnaseq-test" }));
  const first = await screen.findByRole("dialog", { name: "Edit rnaseq-test" });
  await userEvent.type(within(first).getByLabelText("Label (optional)"), "RNA-seq test");
  await userEvent.click(within(first).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await userEvent.click(screen.getByRole("button", { name: "Edit rnaseq-test" }));
  const dialog = await screen.findByRole("dialog", { name: "Edit rnaseq-test" });
  expect(within(dialog).getByLabelText("Label (optional)")).toHaveValue("RNA-seq test");
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(puts).toHaveLength(2));
  expect(new Headers(puts[0].headers).get("if-match")).toBe('"rnaseq-test-1"');
  expect(new Headers(puts[1].headers).get("if-match")).toBe('"rnaseq-test-2"');
});

test("a params file that cannot be read is a line, and the pipeline loads with its defaults", async () => {
  launchWith(list([RNASEQ]), { "/api/v1/workflows:inspect": { ...INSPECTED, params_file: { path: "conf/test.yaml", values: null, code_loading: [], error: "not found" } } });
  await pick("rnaseq-test");
  expect(await screen.findByText("conf/test.yaml could not be read: not found")).toBeInTheDocument();
  await go("Parameters");
  expect(screen.getByRole("textbox", { name: /^depth/ })).toHaveValue("");
});

test("the entry's profile not in the pipeline: its line, and the execution profile's rule", async () => {
  launchWith(list([entry("rnaseq-test", { profile: "embl" })]));
  await pick("rnaseq-test");
  await screen.findByText("Loaded");
  await go("Parameters");
  expect(await screen.findByText("The catalog's profile embl is not in this pipeline: none selected")).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ })).toHaveValue("");
});

test("the entry's profile not in the pipeline, the execution profile's is: the line says it was selected instead (CR-P3FU87E-05)", async () => {
  const none = { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: null };
  const p = { name: "slurm", label: null, compute: "slurm", resources: none, software: ["conda"], engine_profiles: { nextflow: "docker", snakemake: null }, builtin: true, etag: '"slurm"' };
  const c = { name: "slurm", label: null, executor: "slurm", slurm: { account: null }, local: null, software: ["conda"], apptainer_args: "", builtin: true, usable: true, unusable_reason: null, etag: '"c"' };
  const file = { path: "/home/amartin/.spectio/x.toml", state: "ok", detail: null };
  launchWith(list([entry("rnaseq-test", { profile: "embl" })]), {
    "/api/v1/execution-profiles": { items: [p], default: "slurm", file },
    "/api/v1/computes": { items: [c], file },
  });
  await pick("rnaseq-test");
  await screen.findByText("Loaded");
  await go("Parameters");
  expect(await screen.findByText("The catalog's profile embl is not in this pipeline: the execution profile's default docker is selected")).toBeInTheDocument();
  expect(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ })).toHaveValue("docker");
});

test("an entry whose pipeline is gone: the error names the entry, and the picker keeps it", async () => {
  launchWith(list([LIVER]), {
    "/api/v1/workflows:inspect": () =>
      json(422, { title: "Validation failed", errors: [{ field: "location", message: "/g/demo-lab/pipelines/liver is not a directory this account can read." }] }),
  });
  await pick("Liver QC");
  expect(await screen.findByText("/g/demo-lab/pipelines/liver is not a directory this account can read. From your catalog entry liver-qc: edit it in the catalog.")).toBeInTheDocument();
  expect(screen.getByText("From the catalog: liver-qc")).toBeInTheDocument(); // the entry stays chosen
});

test("reset rules: editing Pipeline unchooses the entry; another entry replaces the form; Clear and start empty empties it", async () => {
  launchWith(list([LIVER, RNASEQ]));
  await pick("Liver QC");
  await userEvent.type(pipeline(), "-v2");
  expect(screen.queryByText(/^From the catalog:/)).toBeNull();
  expect(await card("Liver QC")).toHaveAttribute("aria-pressed", "false"); // the gallery is back, nothing selected
  await pick("rnaseq-test");
  await userEvent.click(screen.getByRole("button", { name: "Change" }));
  await pick("Liver QC"); // another entry replaces the form
  expect(pipeline()).toHaveValue("/g/demo-lab/pipelines/liver");
  expect(screen.getByRole("button", { name: "Snakemake" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Clear and start empty" }));
  expect(pipeline()).toHaveValue("");
  expect(await gallery()).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Snakemake" })).toHaveAttribute("aria-pressed", "false");
});

test("the gallery: a search filters the cards, the last card focuses Pipeline, a scope shows as a badge", async () => {
  launchWith(list([LIVER, { ...RNASEQ, scope: "shared" }, entry("mine-one", { label: "Mine one", scope: "mine" })]));
  const names = async () => within(await gallery()).getAllByRole("button").map((b) => b.getAttribute("aria-label"));
  expect(await names()).toEqual(["Use Liver QC", "Use rnaseq-test", "Use Mine one", null]);
  expect(await card("rnaseq-test")).toHaveTextContent("Shared");
  expect(await card("Mine one")).toHaveTextContent("Mine");
  expect(await card("Liver QC")).not.toHaveTextContent(/Mine|Shared/);
  await userEvent.type(screen.getByRole("searchbox", { name: "Search your catalog" }), "snake");
  expect(await names()).toEqual(["Use Liver QC", null]); // by engine
  await userEvent.clear(screen.getByRole("searchbox", { name: "Search your catalog" }));
  await userEvent.type(screen.getByRole("searchbox", { name: "Search your catalog" }), "zzz");
  expect(await names()).toEqual([null]);
  expect(screen.getByText("No pipeline matches zzz.")).toHaveAttribute("role", "status");
  await userEvent.click(within(await gallery()).getByRole("button", { name: /Path or Git repository/ }));
  expect(pipeline()).toHaveFocus();
});

test("the gallery shows six cards at most, the path card among them; See all N opens Browse catalog; a search still filters everything", async () => {
  const many = Array.from({ length: 9 }, (_, i) => entry(`pipe-${i}`, { label: `Pipe ${i}`, engine: i === 8 ? "snakemake" : "nextflow" }));
  launchWith(list(many));
  const cards = async () => within(await gallery()).getAllByRole("button");
  expect(await cards()).toHaveLength(6);
  expect(screen.getByRole("button", { name: "See all 9" })).toBeInTheDocument();
  await userEvent.type(screen.getByRole("searchbox", { name: "Search your catalog" }), "nextflow");
  expect(await cards()).toHaveLength(6); // search results are capped too
  expect(screen.getByRole("button", { name: "See all 8" })).toBeInTheDocument();
  await userEvent.clear(screen.getByRole("searchbox", { name: "Search your catalog" }));
  await userEvent.type(screen.getByRole("searchbox", { name: "Search your catalog" }), "snake");
  expect(await cards()).toHaveLength(2); // a pipeline beyond the first six is still found
  expect(screen.queryByRole("button", { name: /^See all/ })).toBeNull();
  await userEvent.clear(screen.getByRole("searchbox", { name: "Search your catalog" }));
  await userEvent.click(screen.getByRole("button", { name: "See all 9" }));
  const dialog = await screen.findByRole("dialog", { name: "Browse catalog" });
  expect(within(dialog).getAllByRole("button", { name: /^Pick pipe-/ })).toHaveLength(9);
});

test("Browse catalog: a searchable, sortable table in a dialog; a row picks the entry as a card does; focus goes on", async () => {
  const { mock } = launchWith(list([LIVER, RNASEQ, entry("strand-qc", { label: "Strand QC", engine: "snakemake", location: "/g/strand", revision: null })]));
  await gallery();
  const browse = screen.getByRole("button", { name: "Browse catalog" });
  await userEvent.click(browse);
  const dialog = await screen.findByRole("dialog", { name: "Browse catalog" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  await waitFor(() => expect(within(dialog).getByRole("heading", { name: "Browse catalog" })).toHaveFocus());
  const table = within(dialog).getByRole("table", { name: "Catalog" });
  const names = () => within(table).getAllByRole("rowheader").map((h) => h.querySelector("button")?.textContent);
  expect(names()).toEqual(["Liver QC", "rnaseq-test", "Strand QC"]);
  await userEvent.click(within(table).getByRole("button", { name: /Engine/ }));
  expect(names()).toEqual(["rnaseq-test", "Liver QC", "Strand QC"]); // Nextflow first
  await userEvent.type(within(dialog).getByRole("textbox", { name: "Search pipelines" }), "strand");
  await waitFor(() => expect(names()).toEqual(["Strand QC"]));
  await userEvent.clear(within(dialog).getByRole("textbox", { name: "Search pipelines" }));
  await waitFor(() => expect(names()).toHaveLength(3));
  // a row's cell, not its button: the row is the target
  await userEvent.click(within(table).getByText("nf-core/rnaseq@3.27.0"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(pipeline()).toHaveValue("nf-core/rnaseq");
  expect(screen.getByRole("textbox", { name: /Revision/ })).toHaveValue("3.27.0");
  expect(screen.getByText(/^From the catalog: rnaseq-test/)).toBeInTheDocument();
  expect(inspects(mock)).toHaveLength(1); // a row picks the entry and inspects it at once
  await waitFor(() => expect(screen.getByRole("button", { name: "Change" })).toHaveFocus());
});

test("Browse catalog: the name button picks too, and Escape returns focus to the opener", async () => {
  launchWith(list([LIVER, RNASEQ]));
  await gallery();
  const browse = screen.getByRole("button", { name: "Browse catalog" });
  await userEvent.click(browse);
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(browse).toHaveFocus());
  await userEvent.click(browse);
  await userEvent.click(await screen.findByRole("button", { name: "Pick liver-qc" }));
  expect(pipeline()).toHaveValue("/g/demo-lab/pipelines/liver");
  expect(screen.getByRole("button", { name: "Snakemake" })).toHaveAttribute("aria-pressed", "true");
});

test("states: loading, a read error with Retry, an empty catalog", async () => {
  let answer: (r: Response) => void = () => {};
  let calls = 0;
  launchWith(() => (++calls === 1 ? new Promise<Response>((r) => (answer = r)) : json(200, list([]))));
  expect(await screen.findByText("Loading the catalog…")).toBeInTheDocument();
  answer(json(500, { title: "boom", detail: "boom" }));
  expect(await screen.findByText("The catalog could not be read.")).toBeInTheDocument();
  await userEvent.click(within(section()).getByRole("button", { name: "Retry" }));
  const add = await within(section()).findByRole("link", { name: "Add a pipeline" });
  expect(add).toHaveAttribute("href", "/catalog/new");
  expect(add.closest("p")).toHaveAttribute("role", "status");
  expect(add.closest("p")).toHaveTextContent("Your catalog is empty.");
  expect(screen.queryByRole("group", { name: "Pipelines in your catalog" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Browse catalog" })).toBeNull();
  expect(pipeline()).toBeEnabled(); // the free field works in every state
});

test.each([
  ["refused", "Spectio does not read your catalog file: see the catalog", false],
  ["invalid", "Your catalog file has a mistake: see the catalog", false],
  ["unreachable", "Your catalog cannot be read right now", true],
])("the file %s: its line (UX-P3FU87C-06)", async (state, line, retry) => {
  launchWith(list([], state, "group-writable"));
  expect(await screen.findByText(line)).toBeInTheDocument();
  expect(!!within(section()).queryByRole("button", { name: "Retry" })).toBe(retry);
  expect(within(section()).getByRole("link", { name: "Edit the catalog" })).toHaveAttribute("href", "/catalog");
});

test("Save to catalog: a dialog prefilled with a unique name; on Save the entry is chosen and the card says so", async () => {
  const saved = entry("nf-core-rnaseq-2", { profile: null, params_file: null });
  let items: unknown[] = [entry("nf-core-rnaseq", { location: "/elsewhere", revision: null })];
  const posts: unknown[] = [];
  launchWith(() => json(200, list(items)), {
    "/api/v1/workflows:inspect": { ...INSPECTED, params_file: null },
    [API]: (_url: URL, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, list(items));
      posts.push(JSON.parse(String(init.body)));
      items = [...items, saved];
      return json(201, saved);
    },
  });
  await gallery();
  await userEvent.type(pipeline(), "nf-core/rnaseq");
  await userEvent.type(screen.getByRole("textbox", { name: /Revision/ }), "3.27.0");
  await userEvent.click(loadButton());
  await screen.findByText("Loaded");
  await userEvent.click(screen.getByRole("button", { name: "Nextflow" }));
  const save = screen.getByRole("button", { name: "Save to catalog" });
  await userEvent.click(save);
  const dialog = await screen.findByRole("dialog", { name: "Save to catalog" });
  const name = within(dialog).getByRole("textbox", { name: /^Name/ });
  await waitFor(() => expect(name).toHaveFocus());
  expect(name).toHaveValue("nf-core-rnaseq-2");
  expect(within(dialog).getByRole("textbox", { name: /^Pipeline/ })).toHaveValue("https://github.com/nf-core/rnaseq");
  await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(posts[0]).toMatchObject({ name: "nf-core-rnaseq-2", engine: "nextflow", revision: "3.27.0" });
  expect(await screen.findByText("From the catalog: nf-core-rnaseq-2")).toBeInTheDocument();
  expect(screen.getByText("In your catalog as nf-core-rnaseq-2")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Edit nf-core-rnaseq-2" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save to catalog" })).toBeNull();
});

/** Launch with a loaded pipeline not in the catalog; returns its Save to catalog button. */
async function loadedNotSaved() {
  launchWith(list([]), { "/api/v1/workflows:inspect": { ...INSPECTED, params_file: null } });
  await screen.findByRole("link", { name: "Add a pipeline" });
  await userEvent.type(pipeline(), "nf-core/rnaseq");
  await userEvent.type(screen.getByRole("textbox", { name: /Revision/ }), "3.27.0");
  await userEvent.click(loadButton());
  await screen.findByText("Loaded");
  return screen.getByRole("button", { name: "Save to catalog" });
}

test.each([
  ["Cancel", 1440],
  ["Escape", 1440],
  ["Cancel", 390],
  ["Escape", 390],
])("Save to catalog: %s at %ipx closes the dialog and focus goes back to Save to catalog (CR-P3FU87E-04)", async (how, width) => {
  viewport(width);
  const save = await loadedNotSaved();
  await userEvent.click(save);
  const dialog = await screen.findByRole("dialog", { name: "Save to catalog" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(!!dialog.closest(".sp-bottom-sheet")).toBe(width === 390); // the phone's full-height sheet
  await waitFor(() => expect(within(dialog).getByRole("textbox", { name: /^Name/ })).toHaveFocus());
  if (how === "Cancel") await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  else await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(save).toHaveFocus());
});

test("Save to catalog waits while the catalog cannot be read", async () => {
  launchWith(() => json(500, { title: "boom" }), { "/api/v1/workflows:inspect": { ...INSPECTED, params_file: null } });
  await screen.findByText("The catalog could not be read.");
  await userEvent.type(pipeline(), "nf-core/rnaseq");
  await userEvent.type(screen.getByRole("textbox", { name: /Revision/ }), "3.27.0");
  await userEvent.click(loadButton());
  await screen.findByText("Loaded");
  const save = screen.getByRole("button", { name: "Save to catalog" });
  expect(save).toHaveAttribute("aria-disabled", "true");
  expect(save).toHaveAccessibleDescription("Waits until the catalog can be read");
  await userEvent.click(save);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("Try a test pipeline leaves out a location already in the catalog", async () => {
  const at = (location: string, name: string) => run({ id: `run_${name}`, workflow: { ...run().workflow, name, location } });
  launchWith(list([LIVER]), { "/api/v1/runs?": { items: [at("/g/demo-lab/pipelines/liver", "liver"), at("/p/a", "a")], next: null } });
  const group = await screen.findByRole("group", { name: "Try a test pipeline" });
  await gallery();
  expect(within(group).getByRole("button", { name: "Use a, /p/a" })).toBeInTheDocument();
  expect(within(group).queryByRole("button", { name: /liver/ })).toBeNull();
});

test("central mode: Launch reads a catalog with no file (the 30/11 crash)", async () => {
  serve({ [API]: { items: [RNASEQ, LIVER], file: null } });
  app("/launch/pipeline");
  expect(await screen.findByRole("button", { name: "Browse catalog" })).toBeInTheDocument();
  expect(screen.queryByText(/^This page failed/)).toBeNull();
});

test("a Mine entry with a Shared copy shows once with both badges, in the gallery and Browse, and picks the own entry", async () => {
  const mine = entry("rnaseq-test", { scope: "mine", etag: '"mine-1"' });
  const shared = entry("rnaseq-test", { scope: "shared", etag: '"shared-1"' });
  const only = entry("shared-only", { label: "Shared only", scope: "shared" });
  launchWith(list([shared, mine, only]));
  const names = async () => within(await gallery()).getAllByRole("button").map((b) => b.getAttribute("aria-label"));
  expect(await names()).toEqual(["Use rnaseq-test", "Use Shared only", null]);
  const both = await card("rnaseq-test");
  expect(both).toHaveTextContent("Mine");
  expect(both).toHaveTextContent("Shared");
  expect(both.querySelectorAll(".sp-scope")).toHaveLength(2);
  expect((await card("Shared only")).querySelectorAll(".sp-scope")).toHaveLength(1);
  expect(await card("Shared only")).not.toHaveTextContent("Mine");
  await userEvent.click(screen.getByRole("button", { name: "Browse catalog" }));
  const dialog = await screen.findByRole("dialog", { name: "Browse catalog" });
  expect(within(dialog).getAllByRole("button", { name: /^Pick / })).toHaveLength(2);
  await userEvent.click(within(dialog).getByRole("button", { name: "Pick rnaseq-test" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByText(/^From the catalog: rnaseq-test/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Change" }).closest(".launch-picked")!.querySelectorAll(".sp-scope")).toHaveLength(2);
});
