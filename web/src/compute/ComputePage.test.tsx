// The Compute pages (FU-P3-86f, #408; ui-spec §4.8.1; Thomas 2026-12-01): the computes table and the
// All profiles view, a compute's page with its three tabs, Delete with its focus, the new-compute form,
// and the old links.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, json, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/computes";
const SLURM = { ...VERSION, executor: "slurm" };
const item = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  label: null,
  executor: "slurm",
  slurm: { account: "mylab" },
  local: null,
  software: ["conda", "apptainer"],
  apptainer_args: "",
  builtin: false,
  usable: true,
  unusable_reason: null,
  etag: `"${name}-1"`,
  ...over,
});
const BUILTINS = [
  item("slurm", { label: "SLURM (from spectio init)", builtin: true, slurm: { account: null }, etag: '"s"' }),
  item("local", { label: "Login node", executor: "local", builtin: true, slurm: null, local: { cpus: 2, mem_mib: 8192 } }),
];
const list = (items: unknown[], state = "ok", detail: string | null = null) => ({
  items,
  file: { path: "/home/amartin/.spectio/computes.toml", state, detail },
});
const MINE = [item("embl-slurm", { label: "EMBL cluster", apptainer_args: "--bind /g" }), item("gpu-box")];

const PROFILES = "/api/v1/execution-profiles";
const NO_PROFILES = { items: [], file: { path: "/home/amartin/.spectio/execution-profiles.toml", state: "ok", detail: null } };
const profile = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  label: null,
  compute: "embl-slurm",
  resources: { partition: "gpu-el10", constraint: null, gres: "gpu:H100:1", time_min: 240, mem_mib: 65536, cpus: 8 },
  software: ["apptainer"],
  engine_profiles: { nextflow: "singularity", snakemake: null },
  builtin: false,
  etag: `"${name}-1"`,
  ...over,
});
const withProfiles = (items: unknown[], dflt?: string) => ({ ...NO_PROFILES, items, default: dflt });

/** The API of one scenario: the list, each compute by name, and the profiles. */
function api(computes: ReturnType<typeof item>[], profiles: unknown = NO_PROFILES, extra: Record<string, unknown> = {}) {
  return serve({
    "/api/v1/version": SLURM,
    [PROFILES]: profiles as never,
    [API]: list(computes),
    ...Object.fromEntries(computes.map((c) => [`${API}/${encodeURIComponent(c.name)}`, c])),
    ...extra,
  });
}
const all = [...BUILTINS, ...MINE];

test("Compute is in the main navigation, after Launchpad, and Profiles is not; the old Environments link lands on Compute", async () => {
  api(BUILTINS);
  const router = app("/environments");
  const nav = await screen.findByRole("navigation", { name: "Main" });
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute"));
  const labels = within(nav).getAllByRole("link").map((a) => a.textContent);
  expect(labels.slice(labels.indexOf("Launchpad"), labels.indexOf("Launchpad") + 2)).toEqual(["Launchpad", "Compute"]);
  expect(within(nav).queryByRole("link", { name: "Profiles" })).toBeNull();
  expect(within(nav).getByRole("link", { name: "Compute" })).toHaveAttribute("aria-current", "page");
});

test("old links keep working: ?c= and ?on= land on the compute's page, /profiles on All profiles, a profile below its compute", async () => {
  api(all, withProfiles([profile("gpu-h100")]), { [`${PROFILES}/gpu-h100`]: profile("gpu-h100"), [`${PROFILES}/old`]: () => json(404, { title: "Not found", detail: "No such profile." }) });
  const router = app("/compute?c=embl-slurm");
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/embl-slurm"));
  expect(await screen.findByRole("heading", { level: 1, name: "EMBL cluster" })).toBeInTheDocument();
  await router.navigate({ to: "/compute", search: { c: "embl-slurm", on: "embl-slurm", view: "cards" } });
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "profiles", view: "cards" }));
  await router.navigate({ to: "/profiles" });
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute"));
  expect(router.state.location.search).toEqual({ show: "profiles" });
  await router.navigate({ to: "/profiles/$name", params: { name: "gpu-h100" } });
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/embl-slurm/profiles/gpu-h100"));
  await router.navigate({ to: "/compute/profiles/$name", params: { name: "gpu-h100" } });
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/embl-slurm/profiles/gpu-h100"));
  await router.navigate({ to: "/profiles/$name", params: { name: "old" } });
  await waitFor(() => expect(router.state.location.search).toEqual({ show: "profiles" })); // an unknown one
});

test("old new-profile links: ?compute= or the duplicated profile's compute decide where the form opens", async () => {
  api(all, withProfiles([profile("gpu-h100")]), { [`${PROFILES}/gpu-h100`]: profile("gpu-h100") });
  const router = app("/compute/profiles/new?compute=gpu-box");
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/gpu-box/profiles/new"));
  await router.navigate({ to: "/profiles/new", search: { from: "gpu-h100" } });
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/embl-slurm/profiles/new"));
  expect(router.state.location.search).toEqual({ from: "gpu-h100" });
  await router.navigate({ to: "/profiles/new" });
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/slurm/profiles/new")); // the first compute that works
});

test("the table is the default: a row per compute with its pictogram, name and id, executor, software, state, profiles and the row's actions", async () => {
  const down = item("down", { usable: false, unusable_reason: "sbatch not found", executor: "local", slurm: null });
  api([...all, down], withProfiles([profile("gpu-h100")], "gpu-h100"));
  const router = app("/compute");
  const table = await screen.findByRole("table", { name: "Computes" });
  expect(screen.queryByRole("list", { name: "All computes" })).toBeNull();
  const embl = within(table).getByRole("link", { name: "EMBL cluster" }).closest("tr")!;
  expect(within(embl).getByRole("link", { name: "EMBL cluster" })).toHaveAttribute("href", "/compute/embl-slurm");
  expect(embl.querySelector('[data-kind="slurm"] [data-section="environments"]')).not.toBeNull();
  expect(embl).toHaveTextContent("embl-slurm");
  expect(embl).toHaveTextContent("SLURM");
  expect(embl).toHaveTextContent("Apptainer");
  expect(embl).toHaveTextContent("Ready");
  expect(within(embl).getByRole("link", { name: "Show 1 profile on embl-slurm" })).toHaveAttribute("href", "/compute/embl-slurm?tab=profiles");
  // Edit as an icon; Duplicate and Delete in the "…" menu, Delete last
  expect(within(embl).getByRole("link", { name: "Edit embl-slurm" })).toHaveAttribute("href", "/compute/embl-slurm?tab=settings");
  await userEvent.click(within(embl).getByRole("button", { name: "Actions for embl-slurm" }));
  const menu = await screen.findByRole("menu");
  expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Duplicate", "Delete"]);
  expect(within(menu).getByRole("menuitem", { name: "Duplicate" })).toHaveAttribute("href", "/compute/new?from=embl-slurm");
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  const bad = within(table).getByRole("link", { name: "down" }).closest("tr")!;
  expect(bad).toHaveTextContent("Not usable");
  expect(bad).toHaveTextContent("sbatch not found"); // in the text for a narrow screen, and as the tooltip
  expect(bad.querySelector("[title='sbatch not found']")).not.toBeNull();
  const builtin = within(table).getByRole("link", { name: /Login node/ }).closest("tr")!;
  expect(builtin).toHaveTextContent("Built-in");
  expect(within(builtin).queryByRole("link", { name: /^Edit/ })).toBeNull();
  await userEvent.click(within(builtin).getByRole("button", { name: "Actions for local" }));
  expect(within(await screen.findByRole("menu")).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Duplicate to edit"]);
  await userEvent.keyboard("{Escape}");
  // a row opens its compute's page
  await userEvent.click(within(table).getByText("gpu-box"));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/gpu-box"));
});

test("the cards: a tile per compute with its executor chip, state, profile count and the same row actions", async () => {
  api(all, withProfiles([profile("gpu-h100")]));
  app("/compute?view=cards");
  const tiles = await screen.findByRole("list", { name: "All computes" });
  const embl = within(tiles).getByRole("link", { name: "EMBL cluster" }).closest(".sp-tile")!;
  expect(embl.querySelector('[data-kind="slurm"] [data-section="environments"]')).not.toBeNull();
  expect(embl).toHaveTextContent("embl-slurm");
  expect(embl).toHaveTextContent("Ready");
  expect(embl).toHaveTextContent("1 profile");
  expect(within(embl as HTMLElement).getByRole("link", { name: "Edit embl-slurm" })).toBeInTheDocument();
  expect(within(embl as HTMLElement).getByRole("button", { name: "Actions for embl-slurm" })).toBeInTheDocument();
  const login = within(tiles).getByRole("link", { name: "Login node" }).closest(".sp-tile")!;
  expect(login).toHaveTextContent("Built-in");
  expect(login.querySelector('[data-kind="local"] svg')).toHaveAttribute("aria-hidden", "true");
  expect(screen.getByRole("tab", { name: /^Computes/ })).toHaveTextContent("4");
});

test("the Table | Cards switch keeps the search text and the segment, and names the URL", async () => {
  api(all);
  const router = app("/compute");
  await userEvent.type(await screen.findByRole("textbox", { name: "Search computes" }), "gpu");
  await userEvent.click(screen.getByRole("radio", { name: "Cards" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ view: "cards" }));
  expect(within(await screen.findByRole("list", { name: "All computes" })).getAllByRole("link", { name: /./ }).filter((a) => a.classList.contains("sp-tile-link"))).toHaveLength(1);
  await userEvent.type(screen.getByRole("searchbox", { name: "Search computes" }), "zzz");
  expect(screen.getByText(/No compute matches/)).toBeInTheDocument();
});

test("the segment: Computes and All profiles are role=tab buttons; All profiles lists every profile with its compute", async () => {
  const other = profile("on-local", { compute: "local", resources: { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: 2 }, software: [], engine_profiles: { nextflow: null, snakemake: null } });
  api(all, withProfiles([profile("gpu-h100", { label: "One H100 per job" }), other], "gpu-h100"));
  const router = app("/compute");
  const computes = await screen.findByRole("tab", { name: /^Computes/ });
  const profiles = screen.getByRole("tab", { name: /^All profiles/ });
  expect(computes).toHaveAttribute("aria-selected", "true");
  expect(profiles).toHaveTextContent("2");
  await userEvent.click(profiles);
  await waitFor(() => expect(router.state.location.search).toEqual({ show: "profiles" }));
  const table = await screen.findByRole("table", { name: "Execution profiles" });
  const row = within(table).getByRole("link", { name: "One H100 per job" }).closest("tr")!;
  expect(row).toHaveTextContent("Default profile");
  expect(row).toHaveTextContent("EMBL cluster");
  expect(row).toHaveTextContent("64GiB");
  expect(within(row).getByRole("link", { name: "EMBL cluster" })).toHaveAttribute("href", "/compute/embl-slurm?tab=profiles");
  expect(within(row).getByRole("link", { name: "Edit profile gpu-h100" })).toHaveAttribute("href", "/compute/embl-slurm/profiles/gpu-h100");
  expect(within(table).getByRole("link", { name: "on-local" })).toHaveAttribute("href", "/compute/local/profiles/on-local");
  expect(screen.getByRole("link", { name: "New profile" })).toHaveAttribute("href", "/compute/slurm/profiles/new");
  // the arrow keys move between the two tabs
  profiles.focus();
  await userEvent.keyboard("{ArrowLeft}");
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  expect(await screen.findByRole("table", { name: "Computes" })).toBeInTheDocument();
});

test("only the built-ins: the list says what New compute does; an invalid file makes New compute and the row actions wait", async () => {
  api(BUILTINS);
  app("/compute");
  expect(await screen.findByText(/Only the built-in computes so far/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "New compute" })).toHaveAttribute("href", "/compute/new");
});

test("an invalid file: its line, New compute and the actions wait with their reason", async () => {
  serve({ [API]: list(BUILTINS, "invalid", "Expected (at line 7, column 13)"), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute");
  expect(await screen.findByText(/has a mistake: Expected \(at line 7, column 13\)/)).toBeInTheDocument();
  expect(screen.queryByText(/Only the built-in computes so far/)).toBeNull();
  const create = screen.getByRole("button", { name: "New compute" });
  expect(create).toHaveAttribute("aria-disabled", "true");
  expect(create).toHaveAccessibleDescription(/waits until the mistake in the file is fixed/);
  const slurm = screen.getByRole("link", { name: "SLURM (from spectio init)" }).closest("tr")!;
  await userEvent.click(within(slurm).getByRole("button", { name: "Actions for slurm" }));
  const dup = await screen.findByRole("menuitem", { name: "Duplicate to edit" });
  expect(dup).toHaveAttribute("data-disabled", "true");
  expect(dup).not.toHaveAttribute("href");
});

test("Delete from a row's menu asks first; after it, the next row is focused and a polite line says so", async () => {
  let items = [...all];
  serve({
    "/api/v1/version": SLURM,
    [PROFILES]: NO_PROFILES,
    [`${API}/embl-slurm`]: (_u: URL, init?: RequestInit) => {
      expect(init?.method).toBe("DELETE");
      expect(new Headers(init?.headers).get("if-match")).toBe('"embl-slurm-1"');
      items = items.filter((i) => i.name !== "embl-slurm");
      return new Response(null, { status: 204 });
    },
    [API]: () => json(200, list(items)),
  });
  app("/compute");
  const row = (await screen.findByRole("link", { name: "EMBL cluster" })).closest("tr")!;
  await userEvent.click(within(row).getByRole("button", { name: "Actions for embl-slurm" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete embl-slurm?" });
  expect(dialog).toHaveTextContent("Runs that used it keep their settings");
  expect(dialog).toHaveTextContent("a profile uses cannot be deleted");
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete embl-slurm" }));
  await waitFor(() => expect(document.getElementById("env-c-gpu-box")).toHaveFocus());
  expect(screen.getByText("Deleted embl-slurm")).toHaveAttribute("role", "status");
  expect(screen.queryByRole("link", { name: "EMBL cluster" })).toBeNull();
});

test("a compute a profile uses: the server's 409 is shown in the dialog, with Reload; a 412 says it changed", async () => {
  let answer = json(409, { type: "/problems/compute-in-use", title: "In use", detail: "Profile gpu-h100 uses this compute." });
  serve({ "/api/v1/version": SLURM, [PROFILES]: NO_PROFILES, [`${API}/embl-slurm`]: () => answer, [API]: list(all) });
  app("/compute?view=cards");
  const tile = (await screen.findByRole("link", { name: "EMBL cluster" })).closest(".sp-tile") as HTMLElement;
  await userEvent.click(within(tile).getByRole("button", { name: "Actions for embl-slurm" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete embl-slurm" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Profile gpu-h100 uses this compute.");
  expect(within(dialog).getByRole("button", { name: "Reload" })).toBeInTheDocument();
  answer = json(412, { type: "/problems/etag-mismatch", title: "ETag mismatch", detail: "x" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Reload" }));
  await userEvent.click(within(await screen.findByRole("link", { name: "EMBL cluster" }).then((l) => l.closest(".sp-tile") as HTMLElement)).getByRole("button", { name: "Actions for embl-slurm" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  await userEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete embl-slurm" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This compute changed in another tab.");
});

test("UI-14: the shared states; one compute in the singular", async () => {
  let fail = true;
  serve({ [API]: () => (fail ? json(500, { title: "Server error", detail: "boom" }) : json(200, list([BUILTINS[0]]))), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute");
  expect((await screen.findByRole("alert")).closest(".sp-errorpanel")).not.toBeNull();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("tab", { name: /^Computes/ })).toHaveTextContent("1");
});

test("UI-14: loading is the shared skeleton; a pristine form shows no error", async () => {
  serve({ [API]: () => new Promise<Response>(() => {}), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute");
  expect((await screen.findByText("Loading computes…")).closest(".sp-skelrows")).not.toBeNull();
  serve({ [API]: list([...BUILTINS]), "/api/v1/version": SLURM });
  app("/compute/new");
  expect(await screen.findByText(/^Fix .* first$/)).not.toHaveClass("sp-alert");
});

test("phone: the tables give way to the cards, without the switch", async () => {
  viewport(390);
  api(all);
  app("/compute");
  expect(await screen.findByRole("list", { name: "All computes" })).toBeInTheDocument();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("radio", { name: "Cards" })).toBeNull();
});

// ---- a compute's page

test("a compute's page: the head says what it is, the tabs are role=tab buttons and Overview lists the facts", async () => {
  api(all, withProfiles([profile("gpu-h100")]));
  const router = app("/compute/embl-slurm");
  const head = await screen.findByRole("heading", { level: 1, name: "EMBL cluster" });
  const header = head.closest("header")!;
  expect(header).toHaveTextContent("embl-slurm");
  expect(header).toHaveTextContent("Ready");
  expect(header).toHaveTextContent("SLURM");
  expect(header.querySelector(".sp-head-tile svg")).not.toBeNull();
  const tabs = within(screen.getByRole("tablist", { name: "EMBL cluster" })).getAllByRole("tab");
  // Rules is an instance admin's only (RulesTab.test.tsx)
  expect(tabs.map((t) => t.textContent)).toEqual(["Overview", "Profiles1", "Engine settings", "Settings"]);
  expect(tabs.map((t) => t.tagName)).toEqual(["BUTTON", "BUTTON", "BUTTON", "BUTTON"]);
  expect(tabs[0]).toHaveAttribute("aria-selected", "true");
  const panel = screen.getByRole("tabpanel");
  expect(panel).toHaveTextContent("SLURM accountmylab");
  expect(panel).toHaveTextContent("Softwareconda and apptainer");
  expect(panel).toHaveTextContent("Apptainer arguments--bind /g");
  expect(within(panel).getByRole("link", { name: "1 profile" })).toHaveAttribute("href", "/compute/embl-slurm?tab=profiles");
  // Duplicate and Delete in the head's "…" menu, Delete last
  await userEvent.click(screen.getByRole("button", { name: "More actions" }));
  expect(within(await screen.findByRole("menu")).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Duplicate", "Delete"]);
  await userEvent.keyboard("{Escape}");
  // the crumbs: Home > Compute > EMBL cluster
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByRole("link", { name: "Compute" })).toHaveAttribute("href", "/compute");
  expect(within(crumbs).getByText("EMBL cluster")).toHaveAttribute("aria-current", "page");
  await userEvent.click(tabs[1]);
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "profiles" }));
});

test("a compute that is not usable says why on its page", async () => {
  api([...BUILTINS, item("down", { usable: false, unusable_reason: "sbatch not found" })]);
  app("/compute/down");
  expect(await screen.findByText("Not usable: sbatch not found")).toBeInTheDocument();
});

test("a built-in has Duplicate to edit in its head, and no menu with Delete", async () => {
  api(all);
  app("/compute/local");
  const link = await screen.findByRole("link", { name: "Duplicate to edit local" });
  expect(link).toHaveAttribute("href", "/compute/new?from=local");
  expect(screen.queryByRole("button", { name: "More actions" })).toBeNull();
});

test("the Profiles tab: the compute's profiles as a table with units, the default star, RowActions and a New profile on this compute", async () => {
  const other = profile("on-gpu-box", { compute: "gpu-box", resources: { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: 2 } });
  api(all, withProfiles([profile("gpu-h100", { label: "One H100 per job", engine_profiles: { nextflow: "singularity", snakemake: "slurm-prof" } }), other], "gpu-h100"));
  const router = app("/compute/embl-slurm?tab=profiles");
  const table = await screen.findByRole("table", { name: "Execution profiles" });
  expect(within(table).queryByRole("link", { name: "on-gpu-box" })).toBeNull(); // another compute's
  expect(within(table).queryByRole("columnheader", { name: /Compute/ })).toBeNull();
  const row = within(table).getByRole("link", { name: "One H100 per job" }).closest("tr")!;
  expect(row).toHaveTextContent("Default profile");
  for (const text of ["gpu-h100", "8", "64GiB", "4h", "1H100", "gpu-el10", "singularity", "slurm-prof"]) expect(row).toHaveTextContent(text);
  expect(within(row).getByRole("link", { name: "One H100 per job" })).toHaveAttribute("href", "/compute/embl-slurm/profiles/gpu-h100");
  expect(within(row).getByRole("link", { name: "Edit profile gpu-h100" })).toHaveAttribute("href", "/compute/embl-slurm/profiles/gpu-h100");
  await userEvent.click(within(row).getByRole("button", { name: "Actions for profile gpu-h100" }));
  const menu = await screen.findByRole("menu");
  expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Duplicate", "Delete"]);
  expect(within(menu).getByRole("menuitem", { name: "Duplicate" })).toHaveAttribute("href", "/compute/embl-slurm/profiles/new?from=gpu-h100");
  await userEvent.keyboard("{Escape}");
  expect(screen.getByRole("link", { name: "New profile" })).toHaveAttribute("href", "/compute/embl-slurm/profiles/new");
  expect(screen.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "compute-tab-profiles");
  // the Cards switch keeps the tab
  await userEvent.click(screen.getByRole("radio", { name: "Cards" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ tab: "profiles", view: "cards" }));
  const receipt = (await screen.findByRole("heading", { level: 4, name: "One H100 per job" })).closest("li")!;
  expect(receipt.querySelector(".sp-rc-mark")).not.toBeNull();
  expect(receipt.querySelector("[data-kind]")).toBeNull(); // not a compute chip
  expect(receipt).toHaveTextContent("Default");
  expect(receipt).toHaveTextContent("CPUs8");
  expect(receipt).toHaveTextContent("memory64GiB");
  expect(receipt).toHaveTextContent("time limit4h");
  expect(receipt).toHaveTextContent("GPU1H100");
  expect(within(receipt).getByRole("link", { name: "Edit profile gpu-h100" })).toBeInTheDocument();
  expect(screen.queryByText("on-gpu-box")).toBeNull();
});

test("a compute with no profile: a line says what New profile does; a name is encoded in the links built from it (SEC-P3FU86F-02)", async () => {
  api([...BUILTINS, item("a/b?c")]);
  app("/compute/a%2Fb%3Fc?tab=profiles");
  expect(await screen.findByText(/No profile uses a\/b\?c yet/)).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "New profile" })).toHaveAttribute("href", "/compute/a%2Fb%3Fc/profiles/new");
});

test("profiles that cannot be read: the tab says so with Retry; the compute stays", async () => {
  let fail = true;
  api(all, undefined, { [PROFILES]: () => (fail ? json(500, { title: "x", detail: "boom" }) : json(200, withProfiles([profile("gpu-h100")]))) });
  app("/compute/embl-slurm?tab=profiles");
  expect(await screen.findByRole("alert")).toHaveTextContent("Profiles could not be read. boom");
  expect(screen.getByRole("heading", { level: 1, name: "EMBL cluster" })).toBeInTheDocument();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("table", { name: "Execution profiles" })).toBeInTheDocument();
});

test("Delete a profile from its row: a profile a catalog entry lists is refused by the server, and the dialog says so", async () => {
  api(all, withProfiles([profile("gpu-h100")]), { [`${PROFILES}/gpu-h100`]: () => json(409, { type: "/problems/profile-in-use", title: "In use", detail: "The catalog entry rnaseq lists this profile." }) });
  app("/compute/embl-slurm?tab=profiles");
  await userEvent.click(await screen.findByRole("button", { name: "Actions for profile gpu-h100" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete gpu-h100?" });
  expect(dialog).toHaveTextContent("remove it from the entry first");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete gpu-h100" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("The catalog entry rnaseq lists this profile.");
});

test("the Settings tab: the edit form; a 412 says the compute changed, with Reload; after Save, Overview with a polite line", async () => {
  let status = 412;
  api(all, NO_PROFILES, {
    [`${API}/gpu-box`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, MINE[1]);
      expect(new Headers(init.headers).get("if-match")).toBe('"gpu-box-1"');
      return status === 412 ? json(412, { type: "/problems/etag-mismatch", title: "x", detail: "x" }) : json(200, MINE[1]);
    },
  });
  const router = app("/compute/gpu-box?tab=settings");
  expect(await screen.findByLabelText("Name")).toHaveAttribute("readonly");
  expect(screen.getByRole("tab", { name: "Settings" })).toHaveAttribute("aria-selected", "true");
  expect(screen.getByText(/computes\.toml; comments in it are not kept/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This compute changed in another tab.");
  expect(screen.getByRole("button", { name: "Reload" })).toHaveAccessibleDescription("Reload discards your changes");
  status = 200;
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  expect(await screen.findByText("Saved gpu-box")).toHaveAttribute("role", "status");
  expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
});

test("Cancel on the Settings tab returns to Overview; a built-in's settings are read only", async () => {
  api(all);
  const router = app("/compute/gpu-box?tab=settings");
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(router.state.location.search).toEqual({}));
  app("/compute/slurm?tab=settings");
  const field = (await screen.findAllByLabelText("SLURM account")).at(-1)!;
  expect(field).toHaveAttribute("readonly");
  expect(screen.queryAllByRole("button", { name: "Save" })).toHaveLength(0);
});

test("a missing compute is a 404 page with a link to the list; one that cannot be read is an alert with Retry", async () => {
  serve({ "/api/v1/version": SLURM, [`${API}/old`]: () => json(404, { title: "Not found", detail: "No such compute." }), [API]: list(BUILTINS), [PROFILES]: NO_PROFILES });
  app("/compute/old");
  expect(await screen.findByRole("heading", { name: "No compute named old" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "All computes" })).toHaveAttribute("href", "/compute");
  let status = 500;
  serve({ "/api/v1/version": SLURM, [`${API}/gpu-box`]: () => (status === 500 ? json(500, { title: "x", detail: "Server error" }) : json(200, MINE[1])), [API]: list(all), [PROFILES]: NO_PROFILES });
  app("/compute/gpu-box");
  expect(await screen.findByRole("alert")).toHaveTextContent("gpu-box could not be read. Server error");
  status = 200;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("heading", { level: 1, name: "gpu-box" })).toBeInTheDocument();
});

test("Delete from the compute's page: the head's menu asks first, then the list opens with a polite line", async () => {
  let items = [...all];
  api(all, NO_PROFILES, {
    [API]: () => json(200, list(items)),
    [`${API}/gpu-box`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "DELETE") return json(200, MINE[1]);
      items = items.filter((i) => i.name !== "gpu-box");
      return new Response(null, { status: 204 });
    },
  });
  const router = app("/compute/gpu-box");
  await userEvent.click(await screen.findByRole("button", { name: "More actions" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  await userEvent.click(within(await screen.findByRole("dialog", { name: "Delete gpu-box?" })).getByRole("button", { name: "Delete gpu-box" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute"));
  expect(await screen.findByText("Deleted gpu-box")).toHaveAttribute("role", "status");
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Compute" })).toHaveFocus());
});

// ---- the new compute form

test("the form posts the typed values: SLURM account, software and Apptainer arguments; a 409 lands on the name", async () => {
  const bodies: unknown[] = [];
  serve({
    "/api/v1/version": SLURM,
    [API]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, list(BUILTINS));
      bodies.push(JSON.parse(String(init.body)));
      return bodies.length === 1
        ? json(409, { type: "/problems/compute-exists", title: "x", detail: "A compute named embl-slurm exists." })
        : json(201, item("embl-slurm"));
    },
  });
  app("/compute/new");
  await userEvent.type(await screen.findByLabelText("Name"), "embl-slurm");
  await userEvent.type(screen.getByLabelText("SLURM account"), "lab-a");
  const group = screen.getByRole("group", { name: "Software available" });
  expect(within(group).getByRole("checkbox", { name: "Conda" })).toBeChecked(); // both by default
  expect(within(group).getByRole("checkbox", { name: "Apptainer" })).toBeChecked();
  await userEvent.click(within(group).getByRole("checkbox", { name: "Conda" }));
  await userEvent.type(screen.getByLabelText("Apptainer arguments"), "--bind /g,/scratch");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.getByLabelText("Name")).toHaveAccessibleDescription(/A compute named embl-slurm exists/));
  expect(bodies[0]).toEqual({
    ...{ name: "embl-slurm", label: null, executor: "slurm", slurm: { account: "lab-a" }, local: null },
    ...{ software: ["apptainer"], apptainer_args: "--bind /g,/scratch" },
  });
});

test("the SLURM account is a select of the cluster's accounts when the facts have them", async () => {
  serve({
    "/api/v1/version": SLURM,
    [API]: list(BUILTINS),
    "/api/v1/cluster/facts": { scheduler: "slurm", fetched_at: null, partitions: [], accounts: ["lab-a", "lab-b"] },
  });
  app("/compute/new");
  await waitFor(() => expect(screen.getByRole("textbox", { name: "SLURM account" })).toHaveClass("mantine-Select-input"));
});

test("Local on a SLURM server starts at small caps; the form then sends them, and Save opens the new compute", async () => {
  const bodies: Record<string, unknown>[] = [];
  const box = item("box", { executor: "local", slurm: null, local: { cpus: 2, mem_mib: 8192 } });
  serve({
    "/api/v1/version": SLURM,
    [`${API}/box`]: box,
    [PROFILES]: NO_PROFILES,
    [API]: (_u: URL, init?: RequestInit) => (init?.method === "POST" ? (bodies.push(JSON.parse(String(init.body))), json(201, box)) : json(200, list(BUILTINS))),
  });
  const router = app("/compute/new");
  await userEvent.type(await screen.findByLabelText("Name"), "box");
  await userEvent.click(screen.getByRole("radio", { name: /^Local/ }));
  expect(screen.getByLabelText("CPUs at most")).toHaveValue("2");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(bodies[0]).toMatchObject({ executor: "local", slurm: null, local: { cpus: 2, mem_mib: 8192 } }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/box"));
  expect(await screen.findByText("Saved box")).toHaveAttribute("role", "status");
});

test("a server without SLURM: the executor is Local, and the form says so", async () => {
  serve({ "/api/v1/version": VERSION, [API]: list(BUILTINS) });
  app("/compute/new");
  expect(await screen.findByText(/spectio init --local/)).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /SLURM/ })).toBeNull();
  expect(screen.getByLabelText("CPUs at most")).toBeInTheDocument();
});

test("a 422 on a field the form does not show is a banner", async () => {
  serve({
    "/api/v1/version": SLURM,
    [API]: (_u: URL, init?: RequestInit) =>
      init?.method === "POST" ? json(422, { title: "x", detail: "Invalid", errors: [{ field: "body", message: "Nope." }] }) : json(200, list(BUILTINS)),
  });
  app("/compute/new");
  await userEvent.type(await screen.findByLabelText("Name"), "mylab");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Nope.");
});

test("FU-P3-111: Duplicate to edit names the copy <name>-copy, unique, clears a built-in's label, and saves a new compute", async () => {
  const bodies: Record<string, unknown>[] = [];
  serve({
    "/api/v1/version": SLURM,
    [`${API}/slurm`]: BUILTINS[0],
    [API]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, list([...BUILTINS, item("slurm-copy")]));
      bodies.push(JSON.parse(String(init.body)));
      return json(201, item("slurm-copy-2"));
    },
  });
  app("/compute/new?from=slurm");
  expect(await screen.findByLabelText("Name")).toHaveValue("slurm-copy-2");
  expect(screen.getByLabelText("Name")).not.toHaveAttribute("readonly");
  expect(screen.getByLabelText("Label (optional)")).toHaveValue("");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(bodies[0]).toMatchObject({ name: "slurm-copy-2", executor: "slurm" }));
});

test("FU-P3-111: a duplicate's name stays within 32 characters", async () => {
  const long = item("a-very-long-compute-name-xyzabc1");
  serve({ "/api/v1/version": SLURM, [`${API}/${long.name}`]: long, [API]: list([...BUILTINS, long]) });
  app(`/compute/new?from=${long.name}`);
  expect(await screen.findByLabelText("Name")).toHaveValue("a-very-long-compute-name-xy-copy");
});

test("Back and Cancel on the new-compute form return to where the user came from, with focus on the opener", async () => {
  api(all);
  const router = app("/compute?view=cards");
  await userEvent.click(await screen.findByRole("link", { name: "New compute" }));
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "New compute" })).toHaveFocus());
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ view: "cards" })); // the view is kept
  await waitFor(() => expect(screen.getByRole("link", { name: "New compute" })).toHaveFocus());
  await userEvent.click(screen.getByRole("link", { name: "New compute" }));
  await userEvent.click(await screen.findByRole("button", { name: "Back" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute"));
  expect(router.state.location.search).toEqual({ view: "cards" });
});

test("opened from a link, Cancel on the new-compute form goes to the list", async () => {
  api(all);
  const router = app("/compute/new");
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute"));
});
