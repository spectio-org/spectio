// The pipeline page (mockup Proposal-Pipeline-C): /catalog/<name>, its header, figures, tabs and the
// move of editing to /catalog/<name>/edit.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { json, run, serve, stubStream, viewport, app } from "../testing";
import { paramGroups, statsOf, versionsOf } from "./pipelineData";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/catalog";
const entry = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  label: null,
  engine: "nextflow",
  location: "nf-core/rnaseq",
  revision: "3.27.0",
  profile: "test",
  params_file: "conf/test.yaml",
  etag: `"${name}-1"`,
  ...over,
});
const RNASEQ = entry("rnaseq-test");
const OLDER = entry("rnaseq-old", { revision: "3.26.0", profile: null, params_file: null });
const LIST = { items: [RNASEQ, OLDER], file: { path: "/home/amartin/.spectio/catalog.toml", state: "ok", detail: null } };

const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
const ran = (id: string, hours: number, over: Record<string, unknown> = {}) =>
  run({
    id,
    name: id.replace("run_", "rna-"),
    state: "succeeded",
    created_at: at(hours),
    started_at: at(hours),
    ended_at: at(hours - 1),
    workflow: { engine: "nextflow", engine_version: "26.10.4", location: "nf-core/rnaseq", name: "nf-core/rnaseq", version: "3.27.0", main_script: null },
    ...over,
  });
const RUNS = {
  items: [
    ran("run_AAAAAA", 2),
    ran("run_BBBBBB", 5, { state: "failed" }),
    ran("run_CCCCCC", 9),
    ran("run_DDDDDD", 30, { workflow: { engine: "nextflow", engine_version: "26.10.4", location: "nf-core/rnaseq", name: "nf-core/rnaseq", version: "3.25.0", main_script: null } }),
    run({ id: "run_EEEEEE", name: "other", created_at: at(1), workflow: { engine: "snakemake", engine_version: "9", location: "/g/other", name: null, version: null, main_script: null } }),
  ],
  next: null,
};
const INSPECTED = {
  location: "nf-core/rnaseq",
  revision: "3.27.0",
  engine: "nextflow",
  engine_files: ["main.nf"],
  main_scripts: ["main.nf"],
  name: "nf-core/rnaseq",
  version: "3.27.0",
  engine_version: "26.10.4",
  engine_versions: { nextflow: "26.10.4", snakemake: null },
  schema: {
    $defs: {
      input_output_options: { title: "Input/output options", required: ["input", "outdir"], properties: { input: { type: "string", description: "Samplesheet" }, outdir: { type: "string" }, email: { type: "string" } } },
      alignment_options: { title: "Alignment options", properties: { aligner: { type: "string", default: "star_salmon" }, secret: { type: "string", hidden: true } } },
    },
  },
  schema_source: "nextflow_schema.json",
  profiles: ["test"],
  defaults: { outdir: { value: "/results", source: "params_file" } },
};
const ANSWERS = { [`${API}/rnaseq-test`]: RNASEQ, [API]: LIST, "/api/v1/runs": RUNS, "/api/v1/workflows:inspect": INSPECTED };

test("the page: logo, name, version, source, Launch as the primary and Edit; Edit moved to /edit", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq-test");
  const h1 = await screen.findByRole("heading", { level: 1, name: "rnaseq-test" });
  await waitFor(() => expect(h1).toHaveFocus());
  const launch = screen.getByRole("link", { name: "Launch 3.27.0" });
  expect(launch).toHaveAttribute("href", "/launch?pipeline=rnaseq-test");
  expect(launch).toHaveAttribute("data-variant", "filled");
  expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/catalog/rnaseq-test/edit");
  const head = h1.closest("header")!;
  expect(head).toHaveTextContent("Nextflow");
  expect(head).toHaveTextContent("3.27.0");
  const source = within(head).getByRole("link", { name: /nf-core\/rnaseq/ });
  expect(source).toHaveAttribute("href", "https://github.com/nf-core/rnaseq");
  expect(source).toHaveAttribute("rel", "noopener noreferrer");
  expect(head.querySelector('img[src*="nf-core"]')).not.toBeNull(); // the nf-core mark
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByRole("link", { name: "Launchpad" })).toHaveAttribute("href", "/catalog");
  expect(within(crumbs).getByText("rnaseq-test")).toHaveAttribute("aria-current", "page");
});

test("a directory or another Git host has no repository link", async () => {
  serve({ ...ANSWERS, [`${API}/liver-qc`]: entry("liver-qc", { label: "Liver QC", engine: "snakemake", location: "/g/demo-lab/pipelines/liver", revision: null, profile: null, params_file: null }) });
  app("/catalog/liver-qc");
  const h1 = await screen.findByRole("heading", { level: 1, name: "Liver QC" });
  expect(within(h1.closest("header")!).queryByRole("link", { name: /pipelines\/liver/ })).toBeNull();
  expect(within(h1.closest("header")!).getByRole("link", { name: "Launch" })).toHaveAttribute("href", "/launch?pipeline=liver-qc");
  expect(within(h1.closest("header")!).getByText("liver-qc")).toBeInTheDocument(); // the technical name under the label
});

test("the figures come from the runs of this pipeline only", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq-test");
  const stats = await screen.findByLabelText("rnaseq-test: its recent runs");
  await waitFor(() => expect(within(stats).getByText("Runs").nextElementSibling).toHaveTextContent("4")); // the Snakemake run is another pipeline
  expect(within(stats).getByText("Succeeded", { selector: "dt" }).nextElementSibling).toHaveTextContent("75%"); // 3 of the 4 that ended well
  expect(within(stats).getByText("Median duration").nextElementSibling).toHaveTextContent("1 h");
  expect(within(stats).getByRole("link", { name: /Succeeded/ })).toHaveAttribute("href", "/runs/run_AAAAAA"); // the newest
});

test("Overview: recent runs, parameters summary, details and who can launch it", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq-test");
  const recent = await screen.findByRole("list", { name: "Recent runs" });
  expect(within(recent).getAllByRole("listitem")).toHaveLength(4);
  expect(within(recent).getByRole("link", { name: "rna-AAAAAA" })).toHaveAttribute("href", "/runs/run_AAAAAA");
  expect(within(recent).getAllByText("Succeeded")).toHaveLength(3); // each word once: the dot is not read
  expect(await screen.findByText(/^4 parameters in 2 groups, 2 required:/)).toBeInTheDocument(); // the hidden one is not counted
  const required = screen.getByRole("list", { name: "Required parameters" });
  expect(within(required).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["input", "outdir"]);
  const details = screen.getByRole("region", { name: "Details" });
  expect(details).toHaveTextContent("Nextflow 26.10.4");
  expect(details).toHaveTextContent("conf/test.yaml");
  expect(screen.getByRole("region", { name: "Who can launch it" })).toHaveTextContent("Only you");
});

test("Versions: the entry's, the catalog's other entries on it and those the runs report; each row launches", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq-test?tab=versions");
  const table = await screen.findByRole("table", { name: "Versions of rnaseq-test" });
  const rows = within(table).getAllByRole("rowheader").map((h) => h.textContent);
  expect(rows[0]).toContain("3.27.0");
  expect(rows[0]).toContain("Pinned here");
  expect(rows.map((r) => r?.replace("Pinned here", ""))).toEqual(expect.arrayContaining(["3.26.0", "3.25.0"]));
  const older = within(table).getByRole("rowheader", { name: /3\.26\.0/ }).closest("tr")!;
  expect(older).toHaveTextContent("rnaseq-old");
  expect(within(older).getByRole("link", { name: "Launch rnaseq-test 3.26.0" })).toHaveAttribute("href", "/launch/parameters?location=nf-core%2Frnaseq&revision=3.26.0");
  expect(within(table).getByRole("link", { name: "Launch rnaseq-test 3.27.0" })).toHaveAttribute("href", "/launch?pipeline=rnaseq-test");
  expect(screen.getByRole("tab", { name: /Versions/ })).toHaveAttribute("aria-selected", "true");
});

test("Versions: the repository's tags and branches are listed from the server, each launches, and a failure is said", async () => {
  serve({
    ...ANSWERS,
    "/api/v1/workflows:revisions": {
      location: "https://github.com/nf-core/rnaseq",
      default_branch: "master",
      tags: [{ name: "3.28.0", commit: "a".repeat(40) }, { name: "3.27.0", commit: "b".repeat(40) }],
      branches: [{ name: "master", commit: "c".repeat(40) }],
    },
  });
  app("/catalog/rnaseq-test?tab=versions");
  const tags = await screen.findByRole("region", { name: "Tags" });
  expect(within(tags).getAllByRole("listitem").map((l) => l.textContent)).toEqual([expect.stringMatching(/^3\.28\.0latest/), expect.stringMatching(/^3\.27\.0.*Pinned here/)]);
  expect(within(tags).getByRole("link", { name: "Launch rnaseq-test at 3.28.0" })).toHaveAttribute("href", "/launch/parameters?location=nf-core%2Frnaseq&revision=3.28.0");
  expect(within(screen.getByRole("region", { name: "Branches" })).getByText("default")).toBeInTheDocument();
});

test("Versions: a repository that cannot be listed says why and offers another try", async () => {
  serve({ ...ANSWERS, "/api/v1/workflows:revisions": () => json(422, { type: "/problems/validation-failed", title: "x", status: 422, errors: [{ field: "location", message: "not listed: timed out after 30 s" }] }) });
  app("/catalog/rnaseq-test?tab=versions");
  expect(await screen.findByRole("alert")).toHaveTextContent("Could not list the revisions: not listed: timed out after 30 s");
  expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
});

test("Runs: a sortable table of this pipeline's runs", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq-test?tab=runs");
  const table = await screen.findByRole("table", { name: "Runs of rnaseq-test" });
  expect(within(table).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["rna-AAAAAA", "rna-BBBBBB", "rna-CCCCCC", "rna-DDDDDD"]); // newest first
  expect(within(table).getByRole("link", { name: "rna-BBBBBB" })).toHaveAttribute("href", "/runs/run_BBBBBB");
  await userEvent.type(screen.getByRole("textbox", { name: "Search runs" }), "failed");
  await waitFor(() => expect(within(table).getAllByRole("rowheader")).toHaveLength(1));
});

test("Parameters: groups from the schema, required first, the effective default and where it comes from", async () => {
  serve(ANSWERS);
  app("/catalog/rnaseq-test?tab=parameters");
  const group = (await screen.findByText("Input/output options", { selector: ".sp-pl-group-title" })).closest("details")!;
  expect(group).toHaveAttribute("open");
  const t = within(group).getByRole("table", { name: "Input/output options" });
  expect(within(t).getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["inputRequired", "outdirRequired", "email"]);
  const outdir = within(t).getByRole("rowheader", { name: /outdir/ }).closest("tr")!;
  expect(outdir).toHaveTextContent("/results from params file");
  const second = screen.getByText("Alignment options", { selector: ".sp-pl-group-title" }).closest("details")!;
  expect(second).not.toHaveAttribute("open"); // folded, one click away
  expect(within(second).getByText("star_salmon")).toBeInTheDocument();
  expect(within(second).queryByText("secret")).toBeNull(); // hidden
});

test("a pipeline that cannot be read: the line and Retry, the rest of the page works", async () => {
  let fail = true;
  serve({ ...ANSWERS, "/api/v1/workflows:inspect": () => (fail ? json(422, { title: "x", detail: "not a directory this account can read" }) : json(200, INSPECTED)) });
  app("/catalog/rnaseq-test");
  expect(await screen.findByText(/The pipeline could not be read: /)).toBeInTheDocument();
  expect(screen.getByRole("list", { name: "Recent runs" })).toBeInTheDocument();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText(/^4 parameters in 2 groups/)).toBeInTheDocument();
});

test("no run yet: Overview says so and the figures are dashes", async () => {
  serve({ ...ANSWERS, "/api/v1/runs": { items: [], next: null } });
  app("/catalog/rnaseq-test");
  expect(await screen.findByText("This pipeline has not run on this server yet.")).toBeInTheDocument();
  const stats = screen.getByLabelText("rnaseq-test: its recent runs");
  expect(within(stats).getByText("Last run").nextElementSibling).toHaveTextContent("—");
});

test("tabs are native buttons: the arrow keys move and pick, the URL follows", async () => {
  serve(ANSWERS);
  const router = app("/catalog/rnaseq-test");
  const overview = await screen.findByRole("tab", { name: "Overview" });
  expect(overview.tagName).toBe("BUTTON");
  overview.focus();
  await userEvent.keyboard("{ArrowRight}");
  await waitFor(() => expect(router.state.location.search).toMatchObject({ tab: "versions" }));
  await waitFor(() => expect(screen.getByRole("tab", { name: /Versions/ })).toHaveFocus());
  await userEvent.click(screen.getByRole("tab", { name: "Overview" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
});

test("central mode: a shared entry says so and a Mine entry with a shared copy says both", async () => {
  const mine = { ...RNASEQ, scope: "mine" };
  const shared = { ...RNASEQ, scope: "shared", etag: '"s"' };
  serve({ ...ANSWERS, [API]: { items: [shared, mine], file: null } });
  app("/catalog/rnaseq-test");
  const who = await screen.findByRole("region", { name: "Who can launch it" });
  await waitFor(() => expect(who).toHaveTextContent("a copy shared by an admin"));
  expect(who.querySelectorAll(".sp-whose")).toHaveLength(2);
});

test("Delete is in the ⋯ menu, asks first, and the list says it", async () => {
  serve({
    ...ANSWERS,
    [`${API}/rnaseq-test`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "DELETE") return json(200, RNASEQ);
      expect(new Headers(init.headers).get("if-match")).toBe('"rnaseq-test-1"');
      return new Response(null, { status: 204 });
    },
  });
  const router = app("/catalog/rnaseq-test");
  await userEvent.click(await screen.findByRole("button", { name: "More actions" }));
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual(["Duplicate", "Delete"]);
  expect(items[0]).toHaveAttribute("href", "/catalog/new?from=rnaseq-test");
  await userEvent.click(items[1]);
  const dialog = await screen.findByRole("dialog", { name: "Delete rnaseq-test?" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete rnaseq-test" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/catalog"));
  expect(await screen.findByText("Deleted rnaseq-test")).toHaveAttribute("role", "status");
});

test("Edit opens the form; Save returns to the page, which says Saved and gives the focus back to Edit", async () => {
  const puts: RequestInit[] = [];
  serve({
    ...ANSWERS,
    [`${API}/rnaseq-test`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, RNASEQ);
      puts.push(init);
      return json(200, { ...JSON.parse(String(init.body)), etag: '"rnaseq-test-2"' });
    },
  });
  const router = app("/catalog/rnaseq-test");
  await userEvent.click(await screen.findByRole("link", { name: "Edit" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/catalog/rnaseq-test/edit"));
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(await within(crumbs).findByRole("link", { name: "rnaseq-test" })).toHaveAttribute("href", "/catalog/rnaseq-test");
  await userEvent.type(await screen.findByLabelText("Label (optional)"), "RNA-seq");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/catalog/rnaseq-test"));
  expect(JSON.parse(String(puts[0].body))).toMatchObject({ label: "RNA-seq" });
  expect(await screen.findByText("Saved RNA-seq")).toHaveAttribute("role", "status");
  await waitFor(() => expect(screen.getByRole("link", { name: "Edit" })).toHaveFocus());
});

test("an entry that is gone: No entry named <name>, with a link to the catalog", async () => {
  serve({ [`${API}/gone`]: () => json(404, { type: "/problems/not-found", title: "Not found", detail: "No such catalog entry." }) });
  app("/catalog/gone");
  expect(await screen.findByRole("heading", { level: 1, name: "No entry named gone" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "The Launchpad" })).toHaveAttribute("href", "/catalog");
});

test("phone: the title is the top bar's, Launch is in the page, nothing scrolls sideways by design", async () => {
  viewport(390);
  serve(ANSWERS);
  app("/catalog/rnaseq-test");
  expect(await screen.findByRole("heading", { level: 1, name: "rnaseq-test" })).toBeInTheDocument();
  expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Launch 3.27.0" })).toBeInTheDocument();
});

test("pipelineData: figures, versions and parameters", () => {
  const runs = [ran("run_A", 2), ran("run_B", 4, { state: "cancelled" }), ran("run_C", 6, { state: "failed" })] as never[];
  expect(statsOf(runs)).toMatchObject({ total: 3, successRate: 50, outcomes: ["succeeded", "cancelled", "failed"] });
  expect(statsOf([])).toMatchObject({ total: 0, successRate: null, medianSeconds: null });
  const dir = entry("d", { location: "/g/x", revision: null }) as never;
  expect(versionsOf(dir, [dir], [ran("run_Z", 1, { workflow: { ...run().workflow, location: "/g/x", version: "1.0" } }) as never]).map((v) => v.revision)).toEqual([null]);
  expect(paramGroups(null, undefined)).toEqual([]);
  expect(paramGroups({ properties: { a: { type: ["string", "null"], default: 1 } }, required: ["a"] }, undefined)[0].rows[0]).toMatchObject({ name: "a", type: "string | null", required: true, value: 1, source: "schema" });
});
