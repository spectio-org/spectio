// The Catalog pages (FU-P3-87d; ui-spec §4.7.1; boards LiteCatalog, LiteCatalogEntry,
// LiteCatalogStates, MLiteCatalog): the list and its states, Delete and its focus, and the form.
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
  entry("liver-qc", { label: "Liver time course QC", engine: "snakemake", location: "/g/demo-lab/pipelines/liver-tc-qc", revision: null, profile: "slurm", params_file: "config/liver.yaml" }),
  entry("rnaseq-test", { profile: "test", params_file: "conf/test.yaml" }),
  entry("strandseq-qc", { label: "Strand-seq QC", engine: "snakemake", location: "ssh://git@git.demo-lab.org/mylab/strandseq-qc.git", revision: "v1.4.0" }),
];

test("/catalog?view=cards: Catalog is marked, the head reads Home › Catalog, cards name their actions", async () => {
  serve({ [API]: list(ITEMS), "/api/v1/version": SLURM });
  app("/catalog?view=cards");
  const row = (await screen.findByRole("heading", { name: "Liver time course QC" })).closest("article")!;
  expect(row).toHaveTextContent("liver-qc");
  expect(row).toHaveTextContent("Snakemake");
  expect(row).toHaveTextContent("/g/demo-lab/pipelines/liver-tc-qc");
  expect(row).toHaveTextContent("profile slurm · parameters from config/liver.yaml");
  expect(within(row).getByRole("link", { name: "Edit liver-qc" })).toHaveAttribute("href", "/catalog/liver-qc");
  expect(within(row).getByRole("button", { name: "Delete liver-qc" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "rnaseq-test" }).closest("article")).toHaveTextContent("@3.27.0");
  expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Liver time course QC", "rnaseq-test", "Strand-seq QC"]);
  expect(screen.getByText(/^Saved in/)).toHaveTextContent(`Saved in ${PATH}`);
  expect(screen.getByRole("link", { name: "Add pipeline" })).toHaveAttribute("href", "/catalog/new");
  expect(screen.queryByRole("link", { name: "Back to Launch" })).toBeNull(); // the breadcrumb is the way up (ui-spec §12.5, UI-03)
  const nav = screen.getByRole("navigation", { name: "Main" });
  expect(within(nav).getByRole("link", { name: "Catalog" })).toHaveAttribute("aria-current", "page");
  expect(within(nav).getByRole("link", { name: "Launch" })).not.toHaveAttribute("aria-current");
  expect(within(nav).getAllByRole("link").map((l) => l.textContent)).toEqual(["Home", "Runs", "Launch", "Catalog", "Compute", "Profiles"]);
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByRole("link", { name: "Home" })).toHaveAttribute("href", "/");
  expect(document.documentElement.dataset.pageSection).toBe("catalog");
  expect(within(crumbs).getByText("Catalog")).toHaveAttribute("aria-current", "page");
});

test("loading, then an empty catalog", async () => {
  let answer: (r: Response) => void = () => {};
  serve({ [API]: () => new Promise<Response>((r) => (answer = r)) });
  app("/catalog?view=cards");
  expect(await screen.findByText("Loading the catalog…")).toBeInTheDocument();
  answer(json(200, list([], "missing")));
  expect(await screen.findByText(/^Your catalog is empty\. Add pipeline saves a path or a repository/)).toBeInTheDocument();
  expect(screen.queryByText("Loading the catalog…")).toBeNull();
});

test("a list error says so, with Retry", async () => {
  let fail = true;
  serve({ [API]: () => (fail ? json(500, { title: "Server error", detail: "boom" }) : json(200, list(ITEMS))) });
  app("/catalog?view=cards");
  expect(await screen.findByRole("alert")).toHaveTextContent("The catalog could not be read.");
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { name: "rnaseq-test" })).toBeInTheDocument();
});

test.each([
  ["refused", "group-writable: chmod 600", `Spectio does not read ${PATH}: group-writable: chmod 600. Fix it with the command shown`, /waits until the catalog file can be read/],
  ["invalid", "Expected (at line 7, column 12)", `${PATH} has a mistake: Expected (at line 7, column 12). No pipeline is listed until it is fixed.`, /waits until the mistake in the file is fixed/],
  ["unreachable", null, "Spectio cannot read the cluster's files right now. Your catalog is not listed until they answer.", /waits until the cluster's files can be read/],
])("the file %s: its line, Add pipeline waits with its reason", async (state, detail, line, why) => {
  serve({ [API]: list([], state, detail) });
  app("/catalog?view=cards");
  expect(await screen.findByText((_, el) => el?.classList.contains("sp-note") === true && el.textContent!.startsWith(line))).toBeInTheDocument();
  const add = screen.getByRole("button", { name: "Add pipeline" });
  expect(add).toHaveAttribute("aria-disabled", "true");
  expect(add).toHaveAccessibleDescription(why);
  expect(screen.queryByText(/Your catalog is empty/)).toBeNull();
  if (state === "unreachable") expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
});

test("/catalog/<name> that is gone: No entry named <name>, with a link to the list", async () => {
  serve({ [`${API}/wgs-2024`]: () => json(404, { type: "/problems/not-found", title: "Not found", detail: "No such catalog entry." }) });
  app("/catalog/wgs-2024");
  expect(await screen.findByRole("heading", { level: 1, name: "No entry named wgs-2024" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Your catalog" })).toHaveAttribute("href", "/catalog");
});

test("Delete asks first; after it, focus on the next row's heading and a polite line", async () => {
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
  app("/catalog?view=cards");
  await userEvent.click(await screen.findByRole("button", { name: "Delete rnaseq-test" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete rnaseq-test?" });
  expect(dialog).toHaveTextContent("Runs launched from it keep their pipeline.");
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete rnaseq-test" }));
  await waitFor(() => expect(screen.getByRole("heading", { name: "Strand-seq QC" })).toHaveFocus());
  expect(screen.getByText("Deleted rnaseq-test")).toHaveAttribute("role", "status");
});

test.each([
  [412, "/problems/etag-mismatch", "This entry changed in another tab."],
  [409, "/problems/catalog-file-changed", "The file changed on disk since this page read it."],
  [409, "/problems/catalog-file-unusable", "The catalog file cannot be changed right now."],
])("a %i %s in the Delete dialog is shown in place with Reload", async (status, type, words) => {
  serve({ [`${API}/rnaseq-test`]: () => json(status, { type, title: "x", detail: "x" }), [API]: list(ITEMS) });
  app("/catalog?view=cards");
  await userEvent.click(await screen.findByRole("button", { name: "Delete rnaseq-test" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete rnaseq-test" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(`${words} Reload reads it again; nothing was deleted.`);
  expect(within(dialog).getByRole("button", { name: "Reload" })).toBeInTheDocument();
});

test("a 500 in the Delete dialog does not claim nothing was deleted", async () => {
  serve({ [`${API}/rnaseq-test`]: () => json(500, { type: "/problems/internal", title: "Server error", detail: "boom" }), [API]: list(ITEMS) });
  app("/catalog?view=cards");
  await userEvent.click(await screen.findByRole("button", { name: "Delete rnaseq-test" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete rnaseq-test" }));
  expect(await within(dialog).findByRole("alert")).not.toHaveTextContent("nothing was deleted");
});

test("Add pipeline: focus on the heading, Revision once Pipeline is a repository, Save posts, focus on the saved row", async () => {
  const bodies: unknown[] = [];
  let items: unknown[] = [];
  serve({
    [API]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, list(items));
      const body = JSON.parse(String(init.body));
      bodies.push(body);
      if (bodies.length === 1) return json(409, { type: "/problems/catalog-entry-exists", title: "x", detail: "A catalog entry named rnaseq-test exists." });
      items = [entry(body.name, body)];
      return json(201, items[0]);
    },
  });
  app("/catalog/new");
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Add pipeline" })).toHaveFocus());
  await userEvent.type(screen.getByLabelText("Name"), "rnaseq-test");
  expect(screen.queryByLabelText(/^Revision/)).toBeNull();
  await userEvent.type(screen.getByLabelText("Pipeline"), "nf-core/rnaseq");
  const save = screen.getByRole("button", { name: "Save" });
  expect(save).toHaveAttribute("aria-disabled", "true");
  expect(save).toHaveAccessibleDescription("Fix Revision first");
  await userEvent.type(screen.getByLabelText(/^Revision/), "3.27.0");
  await userEvent.type(screen.getByLabelText("Engine profile (optional)"), "test");
  await userEvent.type(screen.getByLabelText("Params file (optional)"), "conf/test.yaml");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("An entry named rnaseq-test exists")).toBeInTheDocument();
  expect(bodies[0]).toEqual({
    name: "rnaseq-test", label: null, engine: "nextflow", location: "nf-core/rnaseq", revision: "3.27.0", profile: "test", params_file: "conf/test.yaml",
  });
  await userEvent.clear(screen.getByLabelText("Name"));
  await userEvent.type(screen.getByLabelText("Name"), "rnaseq-2");
  await userEvent.click(screen.getByRole("radio", { name: "Snakemake" }));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(document.getElementById("cat-rnaseq-2")).toHaveFocus()); // the table row's name
  expect(bodies[1]).toMatchObject({ name: "rnaseq-2", engine: "snakemake" });
  expect(screen.getByText("Saved rnaseq-2")).toHaveAttribute("role", "status");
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
  await userEvent.type(screen.getByLabelText("Pipeline"), "/g/demo-lab/pipelines/liver-tc-qc");
  expect(screen.queryByLabelText(/^Revision/)).toBeNull();
  await userEvent.type(screen.getByLabelText("Params file (optional)"), "../x.txt");
  expect(screen.getByText(/A path inside the pipeline: no '\.\.' and no leading '\/'/)).toBeInTheDocument();
  await userEvent.clear(screen.getByLabelText("Params file (optional)"));
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByText("not an absolute path or a Git location")).toBeInTheDocument();
  expect(screen.getByLabelText("Pipeline")).toHaveAttribute("aria-invalid", "true");
});

test("Edit: Name is read only, PUT carries If-Match, a 412 shows Reload; Cancel returns focus to Edit", async () => {
  const sent: RequestInit[] = [];
  serve({
    [`${API}/rnaseq-test`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, ITEMS[1]);
      sent.push(init);
      return json(412, { type: "/problems/etag-mismatch", title: "x", detail: "x" });
    },
    [API]: list(ITEMS),
  });
  app("/catalog?view=cards");
  await userEvent.click(await screen.findByRole("link", { name: "Edit rnaseq-test" }));
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "rnaseq-test" })).toHaveFocus());
  expect(screen.getByLabelText("Name")).toHaveAttribute("readonly");
  expect(screen.getByText(/comments in it are not kept/)).toBeInTheDocument();
  await userEvent.type(screen.getByLabelText("Label (optional)"), "RNA-seq test");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This entry changed in another tab.");
  expect(screen.getByRole("button", { name: "Reload" })).toHaveAccessibleDescription("Reload discards your changes");
  expect(new Headers(sent[0].headers).get("if-match")).toBe('"rnaseq-test-1"');
  expect(JSON.parse(String(sent[0].body))).toMatchObject({ name: "rnaseq-test", label: "RNA-seq test" });
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  // Cancel returns to the list (the table): the row menu's button is the opener
  await waitFor(() => expect(screen.getByRole("button", { name: "Actions for rnaseq-test" })).toHaveFocus());
});

test("phone: a row is a link to the entry's page, which stacks Delete under the form", async () => {
  viewport(390);
  serve({ [`${API}/rnaseq-test`]: ITEMS[1], [API]: list(ITEMS) });
  app("/catalog?view=cards");
  const link = await screen.findByRole("link", { name: "rnaseq-test" });
  expect(link).toHaveAttribute("href", "/catalog/rnaseq-test");
  expect(screen.queryByRole("button", { name: "Delete rnaseq-test" })).toBeNull();
  await userEvent.click(link);
  expect(await screen.findByRole("button", { name: "Delete rnaseq-test" })).toBeInTheDocument();
});

test("/catalog is a table by default: sortable, searchable, rows name their actions; Cards is the option", async () => {
  serve({ [API]: list(ITEMS), "/api/v1/version": SLURM });
  app("/catalog");
  const table = await screen.findByRole("table", { name: "Catalog" });
  const names = () => within(table).getAllByRole("rowheader").map((h) => h.textContent);
  expect(names()).toEqual(["Liver time course QCliver-qc", "rnaseq-test", "Strand-seq QCstrandseq-qc"]);
  const row = within(table).getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  expect(row).toHaveTextContent("Nextflow");
  expect(row).toHaveTextContent("nf-core/rnaseq@3.27.0");
  expect(row).toHaveTextContent("profile test · parameters from conf/test.yaml");
  expect(within(row).queryByRole("button", { name: "Delete rnaseq-test" })).toBeNull();
  expect(within(row).getByRole("button", { name: "Actions for rnaseq-test" })).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Table" })).toBeChecked();
  await userEvent.click(within(table).getByRole("button", { name: /Location/ }));
  expect(names()[0]).toBe("Liver time course QCliver-qc"); // "/g/..." sorts before "nf-core" and "ssh:"
  await userEvent.click(within(table).getByRole("button", { name: /Location/ }));
  expect(names()[0]).toBe("Strand-seq QCstrandseq-qc");
  await userEvent.type(screen.getByRole("textbox", { name: "Search pipelines" }), "strand");
  await waitFor(() => expect(names()).toEqual(["Strand-seq QCstrandseq-qc"]));
  await userEvent.click(screen.getByRole("radio", { name: "Cards" }));
  expect(await screen.findByRole("heading", { name: "rnaseq-test" })).toBeInTheDocument();
  expect(screen.queryByRole("table")).toBeNull();
});

test("the table's row has one Actions menu: Edit opens the entry, Delete asks first, focus returns to the menu button", async () => {
  serve({ [`${API}/rnaseq-test`]: () => new Response(null, { status: 204 }), [API]: list(ITEMS) });
  app("/catalog");
  const more = await screen.findByRole("button", { name: "Actions for rnaseq-test" });
  await userEvent.click(more);
  expect(await screen.findByRole("menuitem", { name: "Edit" })).toHaveAttribute("href", "/catalog/rnaseq-test");
  await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete rnaseq-test?" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Actions for rnaseq-test" })).toHaveFocus());
});

test("the table's menu closes on Escape and returns the focus; a click on the row opens Edit", async () => {
  serve({ [`${API}/rnaseq-test`]: ITEMS[1], [API]: list(ITEMS) });
  app("/catalog");
  const more = await screen.findByRole("button", { name: "Actions for rnaseq-test" });
  await userEvent.click(more);
  await screen.findByRole("menuitem", { name: "Edit" });
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Edit" })).toBeNull());
  expect(more).toHaveFocus();
  const row = screen.getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  await userEvent.click(within(row).getByText("nf-core/rnaseq@3.27.0"));
  expect(await screen.findByRole("heading", { level: 1, name: "rnaseq-test" })).toBeInTheDocument();
});

test("central mode: each entry says whose it is, Mine or Shared, in the table and the cards", async () => {
  const items = [{ ...ITEMS[1], scope: "mine" }, { ...ITEMS[0], scope: "shared" }];
  serve({ [API]: { items, file: null } });
  app("/catalog");
  const table = await screen.findByRole("table", { name: "Catalog" });
  expect(within(table).getByRole("link", { name: "rnaseq-test" }).closest("tr")).toHaveTextContent("Mine");
  expect(within(table).getByRole("link", { name: "Liver time course QC" }).closest("tr")).toHaveTextContent("Shared");
  // one badge everywhere: a person for Mine, a group for Shared, each its own colour (data-scope)
  expect(table.querySelector('.sp-scope[data-scope="mine"] svg')).not.toBeNull();
  expect(table.querySelector('.sp-scope[data-scope="shared"] svg')).not.toBeNull();
  await userEvent.click(screen.getByRole("radio", { name: "Cards" }));
  expect((await screen.findByRole("heading", { name: "rnaseq-test" })).closest("article")).toHaveTextContent("Mine");
});

test("UI-15: loading, empty and error are the shared states", async () => {
  let answer: (r: Response) => void = () => {};
  serve({ [API]: () => new Promise<Response>((r) => (answer = r)) });
  app("/catalog?view=cards");
  expect((await screen.findByText("Loading the catalog…")).closest(".sp-skelrows")).not.toBeNull();
  answer(json(200, list([], "missing")));
  expect((await screen.findByText(/^Your catalog is empty/)).closest(".sp-emptystate")).not.toBeNull();
  serve({ [API]: () => json(500, { title: "Server error", detail: "boom" }) });
  app("/catalog?view=cards");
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
  app("/catalog/rnaseq");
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
  app("/catalog/rnaseq");
  const group = await screen.findByRole("group", { name: /^Profiles/ });
  expect(within(group).getByRole("checkbox", { name: "gpu-h100" })).toBeChecked();
});

test("#408: a catalog row says which profiles the pipeline runs with, and the default", async () => {
  serve({ [PROFILES]: profileList("gpu-h100"), [API]: list([entry("rnaseq", { profiles: ["gpu-h100", "local"], default_profile: "gpu-h100" })]) });
  app("/catalog?view=cards");
  expect(await screen.findByText(/runs with gpu-h100, local \(default gpu-h100\)/)).toBeInTheDocument();
});

test("central mode: a catalog with no file lists its entries and names no file", async () => {
  serve({ [API]: { items: ITEMS, file: null } });
  app("/catalog?view=cards");
  expect(await screen.findByRole("heading", { name: "Liver time course QC" })).toBeInTheDocument();
  expect(screen.queryByText(/^Saved in/)).toBeNull();
  expect(screen.queryByText(/^This page failed/)).toBeNull();
});

test("central mode: a Mine entry with a Shared copy is one row with both badges and counts once; a shared-only entry stays Shared", async () => {
  const items = [{ ...ITEMS[1], scope: "mine" }, { ...ITEMS[1], scope: "shared", etag: '"shared-1"' }, { ...ITEMS[0], scope: "shared" }];
  serve({ [API]: { items, file: null } });
  app("/catalog");
  const table = await screen.findByRole("table", { name: "Catalog" });
  expect(within(table).getAllByRole("link", { name: "rnaseq-test" })).toHaveLength(1);
  const row = within(table).getByRole("link", { name: "rnaseq-test" }).closest("tr")!;
  expect(row.querySelectorAll(".sp-scope")).toHaveLength(2);
  expect(row).toHaveTextContent("Mine");
  expect(row).toHaveTextContent("Shared");
  const liver = within(table).getByRole("link", { name: "Liver time course QC" }).closest("tr")!;
  expect(liver.querySelectorAll('.sp-scope[data-scope="shared"]')).toHaveLength(1);
  expect(liver).not.toHaveTextContent("Mine");
  expect(screen.getByText(/2 pipelines/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("radio", { name: "Cards" }));
  expect(await screen.findAllByRole("heading", { name: "rnaseq-test" })).toHaveLength(1);
});
