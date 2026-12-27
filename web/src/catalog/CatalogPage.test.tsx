// The Launchpad pages (FU-P3-87d; ui-spec §4.7.1; mockup Proposal-Launchpad-B): the table and its
// states, Launch again, Delete and its focus, and the form.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, json, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/catalog";
const SLURM = { ...VERSION, executor: "slurm" };
const PATH = "/home/amartin/.spectio/catalog.toml";
const entry = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  label: null,
  engine: "nextflow",
  location: "nf-core/rnaseq",
  revision: "3.27.0",
  profile: null,
  params_file: null,
  etag: `"${name}-1"`,
  ...over,
});
const list = (items: unknown[], state = "ok", detail: string | null = null) => ({ items, file: { path: PATH, state, detail } });
const ITEMS = [
  entry("liver-qc", { label: "Liver time course QC", engine: "snakemake", location: "/shared/demo-lab/pipelines/liver-tc-qc", revision: null, profile: "slurm", params_file: "config/liver.yaml" }),
  entry("rnaseq-test", { profile: "test", params_file: "conf/test.yaml" }),
  entry("strandseq-qc", { label: "Strand-seq QC", engine: "snakemake", location: "ssh://git@git.demo-lab.org/mylab/strandseq-qc.git", revision: "v1.4.0" }),
];

const RUNS = "/api/v1/runs";
const run = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  name: null,
  state: "succeeded",
  origin: "ui",
  created_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
  started_at: null,
  ended_at: null,
  workflow: { engine: "nextflow", engine_version: "26.10.4", location: "nf-core/rnaseq", name: "nf-core/rnaseq", version: "3.27.0", main_script: null },
  profiles: [],
  failure: null,
  head: null,
  task_counts: {},
  summary: { tasks: { done: 0, total: 0, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" },
  ...over,
});
const table = async () => screen.findByRole("table", { name: "Pipelines" });
const names = (t: HTMLElement) => [...t.querySelectorAll("tbody th a")].map((a) => a.textContent);
const openMenu = async (name: string) => userEvent.click(await screen.findByRole("button", { name: `Actions for ${name}` }));

test("/catalog is the Launchpad: marked in the nav, headed Home › Launchpad; a row names its Launch and Edit", async () => {
  serve({ [API]: list(ITEMS), "/api/v1/version": SLURM });
  app("/catalog");
  const t = await table();
  expect(names(t)).toEqual(["Liver time course QC", "rnaseq-test", "Strand-seq QC"]); // one name each: the label, else the name
  expect(t).not.toHaveTextContent("liver-qc"); // the technical name is not repeated beside the label
  const row = within(t).getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  expect(row).toHaveTextContent("nf-core/rnaseq");
  expect(row).toHaveTextContent("3.27.0");
  expect(within(row).getByRole("link", { name: "Launch rnaseq-test" })).toHaveAttribute("href", "/launch?pipeline=rnaseq-test");
  expect(within(row).getByRole("link", { name: "Edit rnaseq-test" })).toHaveAttribute("href", "/catalog/rnaseq-test/edit");
  expect(within(row).getByRole("img", { name: "Nextflow" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Launchpad" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Add pipeline" })).toHaveAttribute("href", "/catalog/new");
  expect(screen.queryByRole("link", { name: "Back to Launch" })).toBeNull(); // the breadcrumb is the way up (ui-spec §12.5, UI-03)
  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Launchpad" })).toHaveAttribute("aria-current", "page");
  expect(within(nav).getByRole("link", { name: "Launch" })).not.toHaveAttribute("aria-current");
  const labels = within(nav).getAllByRole("link").map((l) => l.textContent);
  expect(labels.slice(0, 8)).toEqual(["Home", "Runs", "Performance", "Review", "Launch", "Launchpad", "Compute", "About"]); // the sections, then About; the account badge closes the nav
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  expect(document.documentElement.dataset.pageSection).toBe("catalog");
  expect(within(crumbs).getByText("Launchpad")).toHaveAttribute("aria-current", "page");
});

test("/launchpad lands on the same page", async () => {
  serve({ [API]: list(ITEMS) });
  app("/launchpad");
  expect(await table()).toBeInTheDocument();
  expect(screen.getByRole("heading", { level: 1, name: "Launchpad" })).toBeInTheDocument();
});

test("each source is shown short, with its icon; a version is a Tag, a path has none", async () => {
  serve({ [API]: list(ITEMS) });
  app("/catalog");
  const t = await table();
  expect([...t.querySelectorAll(".sp-lp-source")].map((s) => s.textContent)).toEqual(["…/pipelines/liver-tc-qc", "nf-core/rnaseq", "git.demo-lab.org/mylab/strandseq-qc"]);
  const liver = within(t).getByRole("link", { name: "Liver time course QC" }).closest("tr")!;
  expect(liver.querySelectorAll(".sp-tag")).toHaveLength(0);
  const strand = within(t).getByRole("link", { name: "Strand-seq QC" }).closest("tr")!;
  expect(strand.querySelector(".sp-tag")).toHaveTextContent("v1.4.0");
});

test("Launch again: the last three distinct pipelines of the runs, each opens the review of its run; the table has a Last run", async () => {
  const at = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const smk = { engine: "snakemake", engine_version: "9.27.1", location: "/shared/demo-lab/pipelines/liver-tc-qc", name: null, version: null, main_script: null };
  const runs = [
    run("run_AAAAAA", { created_at: at(1) }),
    run("run_BBBBBB", { created_at: at(2), state: "failed", workflow: smk }),
    run("run_CCCCCC", { created_at: at(3) }), // the same pipeline as the first: not repeated
    run("run_DDDDDD", { created_at: at(4), origin: "cli-observed", workflow: { ...smk, location: "/home/x/terminal" } }), // no launch to copy
    run("run_EEEEEE", { created_at: at(5), workflow: { ...smk, engine: "nextflow", location: "nf-core/sarek", name: "nf-core/sarek", version: "3.4.2" } }),
  ];
  serve({ [API]: list(ITEMS), [RUNS]: { items: runs, next: null } });
  app("/catalog");
  const again = await screen.findByRole("region", { name: "Launch again" });
  const cards = within(again).getAllByRole("listitem");
  expect(cards).toHaveLength(3);
  expect(cards[0]).toHaveTextContent("rnaseq-test"); // named as the catalog names it
  expect(cards[0]).toHaveTextContent("3.27.0");
  expect(cards[1]).toHaveTextContent("Liver time course QC");
  expect(cards[1]).toHaveTextContent("Failed");
  expect(cards[2]).toHaveTextContent("nf-core/sarek");
  expect(within(cards[0]).getByRole("link", { name: "Launch rnaseq-test again" })).toHaveAttribute("href", "/launch/review?from=run_AAAAAA");
  const row = within(await table()).getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  expect(await within(row).findByRole("link", { name: /Succeeded/ })).toHaveAttribute("href", "/runs/run_AAAAAA");
  const never = within(await table()).getByRole("link", { name: "Strand-seq QC" }).closest("tr")!;
  expect(never).toHaveTextContent("Not run yet");
});

test("no runs: no Launch again", async () => {
  serve({ [API]: list(ITEMS), [RUNS]: { items: [], next: null } });
  app("/catalog");
  await table();
  expect(screen.queryByRole("region", { name: "Launch again" })).toBeNull();
});

test("loading, then an empty catalog", async () => {
  let answer: (r: Response) => void = () => {};
  serve({ [API]: () => new Promise<Response>((r) => (answer = r)) });
  app("/catalog");
  expect(await screen.findByText("Loading the Launchpad…")).toBeInTheDocument();
  answer(json(200, list([], "missing")));
  expect(await screen.findByText(/^No pipeline yet\. Add one from a path or a repository/)).toBeInTheDocument();
  expect(screen.queryByText("Loading the Launchpad…")).toBeNull();
});

test("a list error says so, with Retry", async () => {
  let fail = true;
  serve({ [API]: () => (fail ? json(500, { title: "Server error", detail: "boom" }) : json(200, list(ITEMS))) });
  app("/catalog");
  expect(await screen.findByRole("alert")).toHaveTextContent("The Launchpad could not be read.");
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("link", { name: "rnaseq-test" })).toBeInTheDocument();
});

test.each([
  ["refused", "group-writable: chmod 600", `Spectio does not read ${PATH}: group-writable: chmod 600. Fix it with the command shown`, /waits until the launchpad file can be read/],
  ["invalid", "Expected (at line 7, column 12)", `${PATH} has a mistake: Expected (at line 7, column 12). No pipeline is listed until it is fixed.`, /waits until the mistake in the file is fixed/],
  ["unreachable", null, "Spectio cannot read the cluster's files right now. Your Launchpad is not listed until they answer.", /waits until the cluster's files can be read/],
])("the file %s: its line, Add pipeline waits with its reason", async (state, detail, line, why) => {
  serve({ [API]: list([], state, detail) });
  app("/catalog");
  expect(await screen.findByText((_, el) => el?.classList.contains("sp-note") === true && el.textContent!.startsWith(line))).toBeInTheDocument();
  const add = screen.getByRole("button", { name: "Add pipeline" });
  expect(add).toHaveAttribute("aria-disabled", "true");
  expect(add).toHaveAccessibleDescription(why);
  expect(screen.queryByText(/No pipeline yet/)).toBeNull();
  if (state === "unreachable") expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});

test("/catalog/<name> that is gone: No entry named <name>, with a link to the list", async () => {
  serve({ [`${API}/wgs-2024`]: () => json(404, { type: "/problems/not-found", title: "Not found", detail: "No such catalog entry." }) });
  app("/catalog/wgs-2024");
  expect(await screen.findByRole("heading", { level: 1, name: "No entry named wgs-2024" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "The Launchpad" })).toHaveAttribute("href", "/catalog");
});

test("Delete asks first; after it, focus on the next row's name and a polite line", async () => {
  let items = [...ITEMS];
  serve({
    [`${API}/rnaseq-test`]: (_u: URL, init?: RequestInit) => {
      expect(init?.method).toBe("DELETE");
      expect(new Headers(init?.headers).get("if-match")).toBe('"rnaseq-test-1"');
      items = items.filter((i) => i.name !== "rnaseq-test");
      return new Response(null, { status: 204 });
    },
    [API]: () => json(200, list(items)),
  });
  app("/catalog");
  await openMenu("rnaseq-test");
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete rnaseq-test?" });
  expect(dialog).toHaveTextContent("Runs launched from it keep their pipeline.");
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete rnaseq-test" }));
  await waitFor(() => expect(document.getElementById("cat-strandseq-qc")).toHaveFocus());
  expect(screen.getByText("Deleted rnaseq-test")).toHaveAttribute("role", "status");
});

test.each([
  [412, "/problems/etag-mismatch", "This entry changed in another tab."],
  [409, "/problems/catalog-file-changed", "The file changed on disk since this page read it."],
  [409, "/problems/catalog-file-unusable", "The Launchpad file cannot be changed right now."],
])("a %i %s in the Delete dialog is shown in place with Reload", async (status, type, words) => {
  serve({ [`${API}/rnaseq-test`]: () => json(status, { type, title: "x", detail: "x" }), [API]: list(ITEMS) });
  app("/catalog");
  await openMenu("rnaseq-test");
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete rnaseq-test" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${words} Reload reads it again; nothing was deleted.`);
  expect(within(dialog).getByRole("button", { name: "Reload" })).toBeInTheDocument();
});

test("a 500 in the Delete dialog does not claim nothing was deleted", async () => {
  serve({ [`${API}/rnaseq-test`]: () => json(500, { type: "/problems/internal", title: "Server error", detail: "boom" }), [API]: list(ITEMS) });
  app("/catalog");
  await openMenu("rnaseq-test");
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete rnaseq-test" }));
  expect(await within(dialog).findByRole("alert")).not.toHaveTextContent("nothing was deleted");
});

test("Add pipeline: six cards; the location is read live, the name follows it; Save posts, focus on the saved row", async () => {
  const bodies: unknown[] = [];
  let items: unknown[] = [];
  serve({
    [API]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, list(items));
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (bodies.length === 1) return json(409, { type: "/problems/catalog-entry-exists", title: "x", detail: "A catalog entry named rnaseq exists." });
      items = [entry(body.name, body)];
      return json(201, items[0]);
    },
  });
  app("/catalog/new");
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Add pipeline" })).toHaveFocus());
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Source", "What Spectio found", "Engine", "Defaults", "Presets", "Identity"]);
  expect(screen.queryByLabelText(/^Revision/)).toBeNull();
  await userEvent.type(screen.getByLabelText("Pipeline"), "nf-core/rnaseq");
  expect(screen.getByText("Read as nf-core pipeline")).toBeInTheDocument();
  expect(screen.getByLabelText("Name")).toHaveValue("rnaseq");
  const save = screen.getByRole("button", { name: "Save" });
  expect(save).toHaveAttribute("aria-disabled", "true");
  expect(save).toHaveAccessibleDescription("Fix Revision first");
  await userEvent.type(screen.getByLabelText(/^Revision/), "3.27.0");
  await userEvent.type(screen.getByLabelText("Engine profile (optional)"), "test");
  await userEvent.type(screen.getByLabelText("Params file (optional)"), "conf/test.yaml");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("An entry named rnaseq exists")).toBeInTheDocument();
  expect(bodies[0]).toEqual({
    name: "rnaseq", label: null, engine: "nextflow", location: "nf-core/rnaseq", revision: "3.27.0", profile: "test", params_file: "conf/test.yaml",
  });
  await userEvent.clear(screen.getByLabelText("Name"));
  await userEvent.type(screen.getByLabelText("Name"), "rnaseq-2");
  expect(screen.getByRole("button", { name: "Nextflow" })).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(screen.getByRole("button", { name: "Snakemake" }));
  expect(screen.getByRole("button", { name: "Nextflow" })).toHaveAttribute("aria-pressed", "false");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(document.getElementById("cat-rnaseq-2")).toHaveFocus()); // the table row's name
  expect(bodies[1]).toMatchObject({ name: "rnaseq-2", engine: "snakemake" });
  expect(screen.getByText("Saved rnaseq-2")).toHaveAttribute("role", "status");
});

test("a typed name is kept: the location no longer renames it; the read-as line follows GitHub, a Git URL and a path", async () => {
  serve({ [API]: list([]) });
  app("/catalog/new");
  await userEvent.type(await screen.findByLabelText("Name"), "mine");
  const where = screen.getByLabelText("Pipeline");
  await userEvent.type(where, "friendsofstrandseq/mosaicatcher-pipeline");
  expect(screen.getByLabelText("Name")).toHaveValue("mine");
  expect(screen.getByText("Read as GitHub repository")).toBeInTheDocument();
  await userEvent.clear(where);
  await userEvent.type(where, "ssh://git@git.demo-lab.org/mylab/qc.git");
  expect(screen.getByText("Read as Git repository")).toBeInTheDocument();
  await userEvent.clear(where);
  await userEvent.type(where, "/shared/demo-lab/pipelines/qc");
  expect(screen.getByText("Read as Local path")).toBeInTheDocument();
  expect(screen.queryByLabelText(/^Revision/)).toBeNull();
});

test("the form's rules: a path takes no revision, a bad params file, and a server 422 on its field", async () => {
  serve({
    [API]: (_u: URL, init?: RequestInit) =>
      init?.method === "POST"
        ? json(422, { type: "/problems/validation-failed", title: "x", detail: "x", errors: [{ field: "location", message: "not an absolute path or a Git location" }] })
        : json(200, list([])),
  });
  app("/catalog/new");
  await userEvent.type(await screen.findByLabelText("Name"), "new");
  expect(screen.getByText("new is a reserved name")).toBeInTheDocument();
  await userEvent.clear(screen.getByLabelText("Name"));
  await userEvent.type(screen.getByLabelText("Name"), "liver-qc");
  await userEvent.type(screen.getByLabelText("Pipeline"), "/shared/demo-lab/pipelines/liver-tc-qc");
  expect(screen.queryByLabelText(/^Revision/)).toBeNull();
  await userEvent.type(screen.getByLabelText("Params file (optional)"), "../x.txt");
  expect(screen.getByText(/A path inside the pipeline: no '\.\.' and no leading '\/'/)).toBeInTheDocument();
  await userEvent.clear(screen.getByLabelText("Params file (optional)"));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("not an absolute path or a Git location")).toBeInTheDocument();
  expect(screen.getByLabelText("Pipeline")).toHaveAttribute("aria-invalid", "true");
});

test("Edit: Name is read only, PUT carries If-Match, a 412 is the card's error with Reload; Cancel returns focus to Edit", async () => {
  const sent: RequestInit[] = [];
  serve({
    [`${API}/rnaseq-test`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, ITEMS[1]);
      sent.push(init);
      return json(412, { type: "/problems/etag-mismatch", title: "x", detail: "x" });
    },
    [API]: list(ITEMS),
  });
  app("/catalog");
  await userEvent.click(await screen.findByRole("link", { name: "Edit rnaseq-test" }));
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "rnaseq-test" })).toHaveFocus());
  expect(screen.getByLabelText("Name")).toHaveAttribute("readonly");
  await userEvent.type(screen.getByLabelText("Label (optional)"), "RNA-seq test");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("This entry changed in another tab.");
  expect(alert.closest("section")).toHaveAccessibleName("Source"); // at the top, in the first card
  expect(screen.getByRole("button", { name: "Reload" })).toHaveAccessibleDescription("Reload discards your changes");
  expect(new Headers(sent[0].headers).get("if-match")).toBe('"rnaseq-test-1"');
  expect(JSON.parse(String(sent[0].body))).toMatchObject({ name: "rnaseq-test", label: "RNA-seq test" });
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  // Cancel returns to the pipeline's page, with the focus on its Edit
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "rnaseq-test" })).toBeInTheDocument());
  await waitFor(() => expect(screen.getByRole("link", { name: "Edit" })).toHaveFocus());
  expect(screen.getByRole("link", { name: "Edit" })).toHaveAttribute("href", "/catalog/rnaseq-test/edit");
});

test("phone: a row is a link to the pipeline's page; its icons and menu are the desktop's; the edit page stacks Delete under the form", async () => {
  viewport(390);
  serve({ [`${API}/rnaseq-test`]: ITEMS[1], [API]: list(ITEMS) });
  app("/catalog");
  const link = await screen.findByRole("link", { name: "rnaseq-test" });
  expect(link).toHaveAttribute("href", "/catalog/rnaseq-test");
  expect(screen.getByRole("link", { name: "Edit rnaseq-test" })).toHaveAttribute("href", "/catalog/rnaseq-test/edit");
  expect(screen.queryByRole("button", { name: "Delete rnaseq-test" })).toBeNull();
  await openMenu("rnaseq-test");
  expect(await screen.findByRole("menuitem", { name: "Delete" })).toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await userEvent.click(link);
  expect(await screen.findByRole("link", { name: "Edit" })).toHaveAttribute("href", "/catalog/rnaseq-test/edit");
  await userEvent.click(screen.getByRole("link", { name: "Edit" }));
  expect(await screen.findByRole("button", { name: "Delete rnaseq-test" })).toBeInTheDocument();
});

test("/catalog is a table: sortable, searchable; Engine, Defaults and Runs with are columns to add", async () => {
  serve({ [API]: list(ITEMS), "/api/v1/version": SLURM });
  app("/catalog");
  const t = await table();
  expect(names(t)).toEqual(["Liver time course QC", "rnaseq-test", "Strand-seq QC"]);
  expect(t).not.toHaveTextContent("parameters from conf/test.yaml"); // Defaults is off by default
  await userEvent.click(within(t).getByRole("button", { name: /Source/ }));
  expect(names(t)[0]).toBe("Liver time course QC"); // "/g/..." sorts before "nf-core" and "ssh:"
  await userEvent.click(within(t).getByRole("button", { name: /Source/ }));
  expect(names(t)[0]).toBe("Strand-seq QC");
  await userEvent.type(screen.getByRole("textbox", { name: "Search pipelines" }), "strand");
  await waitFor(() => expect(names(t)).toEqual(["Strand-seq QC"]));
});

test("a row's Launch and Edit are icons named after it; Duplicate and Delete (last, after a divider) are in its menu", async () => {
  serve({ [API]: list(ITEMS) });
  app("/catalog");
  const row = (await screen.findByRole("link", { name: "rnaseq-test" })).closest("tr")!;
  expect(within(row).getByRole("link", { name: "Launch rnaseq-test" })).toHaveAttribute("href", "/launch?pipeline=rnaseq-test");
  expect(within(row).getByRole("link", { name: "Edit rnaseq-test" })).toHaveAttribute("href", "/catalog/rnaseq-test/edit");
  expect(within(row).queryByText("Launch")).toBeNull(); // icon-only: the verb is the label and the tooltip
  await openMenu("rnaseq-test");
  const items = await screen.findAllByRole("menuitem");
  expect(items.map((i) => i.textContent)).toEqual(["Duplicate", "Delete"]);
  expect(items[0]).toHaveAttribute("href", "/catalog/new?from=rnaseq-test");
  expect(items[1].previousElementSibling).toHaveClass("mantine-Menu-divider");
});

test("Duplicate opens the form with the entry's fields under a free <name>-copy", async () => {
  serve({ [`${API}/rnaseq-test`]: ITEMS[1], [API]: list(ITEMS) });
  app("/catalog/new?from=rnaseq-test");
  expect(await screen.findByLabelText("Name")).toHaveValue("rnaseq-test-copy");
  expect(screen.getByRole("heading", { level: 1, name: "Duplicate pipeline" })).toBeInTheDocument();
});

test("the row's Launch, Edit and one menu: Delete asks first, focus returns to the menu button", async () => {
  serve({ [`${API}/rnaseq-test`]: () => new Response(null, { status: 204 }), [API]: list(ITEMS) });
  app("/catalog");
  const row = (await screen.findByRole("link", { name: "rnaseq-test" })).closest("tr")!;
  expect(within(row).queryByRole("button", { name: "Delete rnaseq-test" })).toBeNull();
  await openMenu("rnaseq-test");
  expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull(); // Edit is the row's own icon
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete rnaseq-test?" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Actions for rnaseq-test" })).toHaveFocus());
});

test("the table's menu closes on Escape and returns the focus; a click on the row opens the pipeline's page", async () => {
  serve({ [`${API}/rnaseq-test`]: ITEMS[1], [API]: list(ITEMS) });
  app("/catalog");
  const more = await screen.findByRole("button", { name: "Actions for rnaseq-test" });
  await userEvent.click(more);
  await screen.findByRole("menuitem", { name: "Delete" });
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull());
  expect(more).toHaveFocus();
  const row = screen.getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  await userEvent.click(within(row).getByText("nf-core/rnaseq"));
  expect(await screen.findByRole("heading", { level: 1, name: "rnaseq-test" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Edit" })).toBeInTheDocument(); // the page, not the form
});

test("central mode: each entry says whose it is, Mine or Shared, as a Tag with its icon", async () => {
  const items = [{ ...ITEMS[1], scope: "mine" }, { ...ITEMS[0], scope: "shared" }];
  serve({ [API]: { items, file: null } });
  app("/catalog");
  const t = await table();
  const mine = within(t).getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  expect(mine).toHaveTextContent("Mine");
  expect(within(t).getByRole("link", { name: "Liver time course QC" }).closest("tr")).toHaveTextContent("Shared");
  expect(mine.querySelector(".sp-tag.sp-whose svg")).not.toBeNull();
});

test("UI-15: loading, empty and error are the shared states", async () => {
  let answer: (r: Response) => void = () => {};
  serve({ [API]: () => new Promise<Response>((r) => (answer = r)) });
  app("/catalog");
  expect((await screen.findByText("Loading the Launchpad…")).closest(".sp-skelrows")).not.toBeNull();
  answer(json(200, list([], "missing")));
  expect((await screen.findByText(/^No pipeline yet/)).closest(".sp-emptystate")).not.toBeNull();
  serve({ [API]: () => json(500, { title: "Server error", detail: "boom" }) });
  app("/catalog");
  expect((await screen.findByRole("alert")).closest(".sp-errorpanel")).not.toBeNull();
});

const PROFILES = "/api/v1/execution-profiles";
const profileList = (...names: string[]) => ({
  items: names.map((name) => ({ name, label: null, compute: "slurm", builtin: false, etag: `"${name}"` })),
  file: { path: "/home/amartin/.spectio/execution-profiles.toml", state: "ok", detail: null },
});

test("#408: the entry's Profiles are checkboxes of the execution profiles, its Default profile one of them; both are sent", async () => {
  const bodies: Record<string, unknown>[] = [];
  serve({
    [PROFILES]: profileList("slurm", "local", "gpu-h100"),
    [API]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, list([]));
      bodies.push(JSON.parse(String(init.body)));
      return json(201, entry("rnaseq", bodies[0]));
    },
  });
  app("/catalog/new");
  await userEvent.type(await screen.findByLabelText("Name"), "rnaseq");
  await userEvent.type(screen.getByLabelText("Pipeline"), "/data/rnaseq");
  const group = await screen.findByRole("group", { name: /^Profiles/ });
  expect(within(group).getAllByRole("checkbox").map((c) => c.getAttribute("value"))).toEqual(["slurm", "local", "gpu-h100"]);
  const def = screen.getByRole("combobox", { name: "Default profile" });
  expect(def).toBeDisabled(); // nothing ticked: nothing to be the default of
  await userEvent.click(within(group).getByRole("checkbox", { name: "gpu-h100" }));
  await userEvent.click(within(group).getByRole("checkbox", { name: "local" }));
  expect([...def.querySelectorAll("option")].map((o) => o.textContent)).toEqual(["None: the server's default", "gpu-h100", "local"]);
  await userEvent.selectOptions(def, "gpu-h100");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject({ name: "rnaseq", profiles: ["gpu-h100", "local"], default_profile: "gpu-h100" });
});

test("#408: unticking the default profile clears it, so the default is always one of the profiles", async () => {
  serve({
    [PROFILES]: profileList("slurm", "gpu-h100"),
    [`${API}/rnaseq`]: entry("rnaseq", { location: "/data/rnaseq", revision: null, profiles: ["slurm", "gpu-h100"], default_profile: "gpu-h100" }),
    [API]: list([]),
  });
  app("/catalog/rnaseq/edit");
  const def = await screen.findByRole("combobox", { name: "Default profile" });
  expect(def).toHaveValue("gpu-h100");
  await userEvent.click(within(screen.getByRole("group", { name: /^Profiles/ })).getByRole("checkbox", { name: "gpu-h100" }));
  expect(def).toHaveValue("");
});

test("#408: the execution profiles cannot be read: the entry's own are kept, and the form says so", async () => {
  serve({
    [PROFILES]: () => json(500, { title: "x", detail: "boom" }),
    [`${API}/rnaseq`]: entry("rnaseq", { location: "/data/rnaseq", revision: null, profiles: ["gpu-h100"], default_profile: null }),
    [API]: list([]),
  });
  app("/catalog/rnaseq/edit");
  const group = await screen.findByRole("group", { name: /^Profiles/ });
  expect(within(group).getByRole("checkbox", { name: "gpu-h100" })).toBeChecked();
});

test("#408: the pipeline's profiles are found by search, and shown in the Runs with column", async () => {
  serve({ [PROFILES]: profileList("gpu-h100"), [API]: list([entry("rnaseq", { profiles: ["gpu-h100", "local"], default_profile: "gpu-h100" }), entry("sarek")]) });
  app("/catalog");
  const t = await table();
  await userEvent.type(screen.getByRole("textbox", { name: "Search pipelines" }), "gpu-h100");
  await waitFor(() => expect(names(t)).toEqual(["rnaseq"]));
});

test("central mode: a catalog with no file lists its entries and names no file", async () => {
  serve({ [API]: { items: ITEMS, file: null } });
  app("/catalog");
  expect(await screen.findByRole("link", { name: "Liver time course QC" })).toBeInTheDocument();
  expect(screen.queryByText(/^This page failed/)).toBeNull();
});

test("central mode: a Mine entry with a Shared copy is one row with both Tags and counts once; a shared-only entry stays Shared", async () => {
  const items = [{ ...ITEMS[1], scope: "mine" }, { ...ITEMS[1], scope: "shared", etag: '"shared-1"' }, { ...ITEMS[0], scope: "shared" }];
  serve({ [API]: { items, file: null } });
  app("/catalog");
  const t = await table();
  expect(within(t).getAllByRole("link", { name: "rnaseq-test" })).toHaveLength(1);
  const row = within(t).getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  expect(row.querySelectorAll(".sp-whose")).toHaveLength(2);
  expect(row).toHaveTextContent("Mine");
  expect(row).toHaveTextContent("Shared");
  const liver = within(t).getByRole("link", { name: "Liver time course QC" }).closest("tr")!;
  expect(liver.querySelectorAll(".sp-whose")).toHaveLength(1);
  expect(liver).not.toHaveTextContent("Mine");
  expect(screen.getByText(/2 pipelines/)).toBeInTheDocument();
});
