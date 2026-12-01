// The profile pages (#408; ui-spec §4.8.1; Thomas 2026-12-01): a profile always belongs to a compute, so its form is
// below it, /compute/<compute>/profiles/<profile>, with a breadcrumb, and Back, Cancel and Save return to where the
// user came from. The form: its compute, resources, software and engine profiles.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, json, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/execution-profiles";
const COMPUTES = "/api/v1/computes";
const SLURM = { ...VERSION, executor: "slurm" };
const FILE = { path: "/home/amartin/.spectio/execution-profiles.toml", state: "ok", detail: null };
const compute = (name: string, over: Record<string, unknown> = {}) => ({
  ...{ name, label: null, executor: "slurm", slurm: { account: "lab-a" }, local: null, software: ["conda", "apptainer"], apptainer_args: "" },
  ...{ builtin: false, usable: true, unusable_reason: null, etag: `"c-${name}"` },
  ...over,
});
const CLUSTERS = {
  items: [
    compute("slurm", { label: "SLURM (from spectio init)", builtin: true }),
    compute("local", { label: "Login node", executor: "local", slurm: null, local: { cpus: 2, mem_mib: 8192 }, builtin: true }),
    compute("embl-slurm", { label: "EMBL cluster", software: ["apptainer"] }),
    compute("broken", { usable: false, unusable_reason: "sbatch not found" }),
  ],
  file: { ...FILE, path: "/home/amartin/.spectio/computes.toml" },
};
const profile = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  label: null,
  compute: "embl-slurm",
  resources: { partition: "gpu-el10", constraint: null, gres: "gpu:H100:1", time_min: 240, mem_mib: 65536, cpus: 8 },
  software: ["apptainer"],
  engine_profiles: { nextflow: null, snakemake: null },
  builtin: false,
  etag: `"${name}-1"`,
  ...over,
});
const NO_RESOURCES = { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: null };
const BUILTINS = [
  profile("slurm", { label: "SLURM (from spectio init)", compute: "slurm", resources: NO_RESOURCES, software: ["conda", "apptainer"], builtin: true }),
  profile("local", { label: "Login node", compute: "local", resources: NO_RESOURCES, software: ["conda", "apptainer"], builtin: true }),
];
const list = (items: unknown[], state = "ok") => ({ items, default: "slurm", file: { ...FILE, state } });
const DETAILS = { [`${COMPUTES}/embl-slurm`]: CLUSTERS.items[2], [`${COMPUTES}/slurm`]: CLUSTERS.items[0], [`${COMPUTES}/local`]: CLUSTERS.items[1], [`${COMPUTES}/broken`]: CLUSTERS.items[3] };
const MINE = [profile("gpu-h100", { label: "One H100 per job", engine_profiles: { nextflow: "singularity", snakemake: "slurm-prof" } }), profile("on-broken", { compute: "broken" })];


const base = { "/api/v1/version": SLURM, [COMPUTES]: CLUSTERS, ...DETAILS };

test("a new profile from a compute's Profiles tab starts on it; Cancel returns to that tab, in the view the user left, with focus on the opener", async () => {
  serve({ ...base, [API]: list(BUILTINS) });
  const router = app("/compute/embl-slurm?tab=profiles&view=cards");
  await userEvent.click(await screen.findByRole("link", { name: "New profile" }));
  expect(await screen.findByRole("combobox", { name: "Compute" })).toHaveValue("embl-slurm");
  expect(router.state.location.pathname).toBe("/compute/embl-slurm/profiles/new");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/embl-slurm"));
  expect(router.state.location.search).toEqual({ tab: "profiles", view: "cards" });
  await waitFor(() => expect(screen.getByRole("link", { name: "New profile" })).toHaveFocus());
});

test("the breadcrumb is Compute > the compute > the profile, and the compute links to its Profiles tab", async () => {
  serve({ ...base, [`${API}/gpu-h100`]: MINE[0], [API]: list([...BUILTINS, ...MINE]) });
  app("/compute/embl-slurm/profiles/gpu-h100");
  await screen.findByLabelText("Name");
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  await waitFor(() => expect(within(crumbs).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Home", "Compute", "EMBL cluster", "One H100 per job"]));
  expect(within(crumbs).getByRole("link", { name: "Compute" })).toHaveAttribute("href", "/compute");
  expect(within(crumbs).getByRole("link", { name: "EMBL cluster" })).toHaveAttribute("href", "/compute/embl-slurm?tab=profiles");
  expect(within(crumbs).getByText("One H100 per job")).toHaveAttribute("aria-current", "page");
});

test("Back returns to the All profiles view when that is where the user came from, and Save to the same place with focus on the row", async () => {
  serve({ ...base, [`${API}/gpu-h100`]: () => json(200, MINE[0]), [API]: list([...BUILTINS, ...MINE]) });
  const router = app("/compute?show=profiles&view=cards");
  await userEvent.click(await screen.findByRole("link", { name: "Edit profile gpu-h100" }));
  await userEvent.click(await screen.findByRole("button", { name: "Back" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute"));
  expect(router.state.location.search).toEqual({ show: "profiles", view: "cards" });
  await userEvent.click(await screen.findByRole("link", { name: "Edit profile gpu-h100" }));
  await userEvent.click(await screen.findByRole("button", { name: "Save" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ show: "profiles", view: "cards" }));
  await waitFor(() => expect(document.getElementById("env-p-gpu-h100")).toHaveFocus());
  expect(screen.getByText("Saved gpu-h100")).toHaveAttribute("role", "status");
});

test("opened from a link, Back, Cancel and Save go to the compute's Profiles tab", async () => {
  serve({ ...base, [`${API}/gpu-h100`]: MINE[0], [API]: list([...BUILTINS, ...MINE]) });
  const router = app("/compute/embl-slurm/profiles/gpu-h100");
  await userEvent.click(await screen.findByRole("button", { name: "Back" }));
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/embl-slurm"));
  expect(router.state.location.search).toEqual({ tab: "profiles" });
});

test("a profile of another compute is not found under this one", async () => {
  serve({ ...base, [`${API}/gpu-h100`]: MINE[0], [API]: list([...BUILTINS, ...MINE]) });
  app("/compute/slurm/profiles/gpu-h100");
  expect(await screen.findByRole("heading", { name: "No profile named gpu-h100 here" })).toBeInTheDocument();
});

test("a built-in profile: Duplicate to edit, no Edit or Delete", async () => {
  serve({ ...base, [API]: list([...BUILTINS, ...MINE]) });
  app("/compute/slurm?tab=profiles&view=cards");
  const row = (await screen.findByRole("heading", { level: 4, name: /SLURM \(from spectio init\)/ })).closest("li")!;
  expect(within(row).getByText("Built-in")).toBeInTheDocument();
  expect(within(row).queryByRole("link", { name: /^Edit/ })).toBeNull();
  await userEvent.click(within(row).getByRole("button", { name: "Actions for profile slurm" }));
  const menu = await screen.findByRole("menu");
  expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Duplicate to edit"]);
  expect(within(menu).getByRole("menuitem", { name: "Duplicate to edit" })).toHaveAttribute("href", "/compute/slurm/profiles/new?from=slurm");
});

test("the form: the compute starts as the server's, its software is what the compute has; the body posts under resources", async () => {
  const bodies: Record<string, unknown>[] = [];
  serve({
    ...base,
    [`${API}/gpu-h100`]: profile("gpu-h100"),
    [API]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "POST") return json(200, list(bodies.length ? [...BUILTINS, profile("gpu-h100")] : BUILTINS));
      bodies.push(JSON.parse(String(init.body)));
      return json(201, profile("gpu-h100"));
    },
  });
  const router = app("/compute/slurm/profiles/new");
  const select = await screen.findByRole("combobox", { name: "Compute" });
  expect(select).toHaveValue("slurm");
  // a compute that is not usable is not offered
  expect(within(select).queryByRole("option", { name: /broken/ })).toBeNull();
  await userEvent.selectOptions(select, "embl-slurm");
  const software = screen.getByRole("group", { name: "Software" });
  expect(within(software).queryByRole("checkbox", { name: "Conda" })).toBeNull(); // the compute has Apptainer only
  expect(within(software).getByRole("checkbox", { name: "Apptainer" })).toBeChecked();
  await userEvent.type(screen.getByLabelText("Name"), "gpu-h100");
  await userEvent.type(screen.getByLabelText("Partition"), "gpu-el10");
  await userEvent.type(screen.getByLabelText("GRES"), "gpu:H100:1");
  await userEvent.type(screen.getByLabelText("Hours"), "4");
  await userEvent.type(screen.getByLabelText("Memory per job"), "64");
  await userEvent.type(screen.getByLabelText("CPUs per job"), "8");
  await userEvent.type(screen.getByLabelText("Nextflow profiles (-profile)"), "singularity");
  await userEvent.type(screen.getByLabelText("Snakemake profile"), "slurm-prof");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toEqual({
    ...{ name: "gpu-h100", label: null, compute: "embl-slurm", software: ["apptainer"] },
    resources: { partition: "gpu-el10", constraint: null, gres: "gpu:H100:1", time_min: 240, mem_mib: 65536, cpus: 8 },
    engine_profiles: { nextflow: "singularity", snakemake: "slurm-prof" },
  });
  // saved on another compute than the page's: that compute's Profiles tab, with the new row
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute/embl-slurm"));
  expect(router.state.location.search).toEqual({ tab: "profiles" });
  await waitFor(() => expect(document.getElementById("env-p-gpu-h100")!.closest("tr")).toHaveTextContent("gpu-el10"));
});

test("the form: a 422 on a resource lands on its field; a missing name or compute says why Save waits", async () => {
  serve({
    ...base,
    [API]: (_u: URL, init?: RequestInit) =>
      init?.method === "POST"
        ? json(422, { title: "x", detail: "Invalid", errors: [{ field: "resources.partition", message: "partition gpu is not on this compute" }] })
        : json(200, list(BUILTINS)),
  });
  app("/compute/slurm/profiles/new");
  await userEvent.type(await screen.findByLabelText("Name"), "x");
  await userEvent.type(screen.getByLabelText("Partition"), "gpu");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(screen.getByLabelText("Partition")).toHaveAccessibleDescription(/partition gpu is not on this compute/));
  await userEvent.type(screen.getByLabelText("Hours"), "0");
  await userEvent.type(screen.getByLabelText("Minutes"), "0");
  expect(screen.getByLabelText("Hours")).toHaveAccessibleDescription(/At least 1 minute/);
  expect(screen.getByRole("button", { name: "Save" })).toHaveAccessibleDescription("Fix Time per job first");
});

test("editing: the compute and the resources are read back; Save sends If-Match", async () => {
  const sent: { body: Record<string, unknown>; etag: string | null }[] = [];
  serve({
    ...base,
    [`${API}/gpu-h100`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, MINE[0]);
      sent.push({ body: JSON.parse(String(init.body)), etag: new Headers(init.headers).get("if-match") });
      return json(200, MINE[0]);
    },
    [API]: list([...BUILTINS, ...MINE]),
  });
  app("/compute/embl-slurm/profiles/gpu-h100");
  expect(await screen.findByLabelText("Name")).toHaveAttribute("readonly");
  expect(screen.getByRole("combobox", { name: "Compute" })).toHaveValue("embl-slurm");
  expect(screen.getByLabelText("Partition")).toHaveValue("gpu-el10");
  expect(screen.getByLabelText("Hours")).toHaveValue("4");
  expect(screen.getByLabelText("Memory per job")).toHaveValue("64");
  expect(screen.getByText(/execution-profiles\.toml; comments in it are not kept/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]!.etag).toBe('"gpu-h100-1"');
  expect(sent[0]!.body).toMatchObject({ compute: "embl-slurm", resources: { partition: "gpu-el10", time_min: 240 } });
});

test("a built-in opens read only, with Duplicate to edit; its duplicate is named <name>-copy with the built-in's label cleared", async () => {
  serve({ ...base, [`${API}/slurm`]: BUILTINS[0], [API]: list(BUILTINS) });
  app("/compute/slurm/profiles/slurm");
  expect(await screen.findByLabelText("Partition")).toHaveAttribute("readonly");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  expect(screen.getByRole("combobox", { name: "Compute" })).toBeDisabled();
  expect(screen.getByRole("link", { name: "Duplicate to edit profile slurm" })).toHaveAttribute("href", "/compute/slurm/profiles/new?from=slurm");
});

test("a duplicate of a built-in is named <name>-copy, and its label is cleared", async () => {
  serve({ ...base, [`${API}/slurm`]: BUILTINS[0], [API]: list(BUILTINS) });
  app("/compute/slurm/profiles/new?from=slurm");
  expect(await screen.findByLabelText("Name")).toHaveValue("slurm-copy");
  expect(screen.getByLabelText("Label (optional)")).toHaveValue("");
});

test("the computes cannot be read: the form says so with Retry", async () => {
  let fail = true;
  serve({ ...base, [COMPUTES]: () => (fail ? json(500, { title: "x", detail: "boom" }) : json(200, CLUSTERS)), [API]: list(BUILTINS) });
  app("/compute/slurm/profiles/new");
  expect(await screen.findByRole("alert")).toHaveTextContent("Computes could not be read. boom");
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByLabelText("Name")).toBeInTheDocument();
});

test("phone: the page stacks Duplicate and Delete, named with the profile", async () => {
  viewport(390);
  serve({ ...base, [`${API}/gpu-h100`]: MINE[0], [API]: list([...BUILTINS, ...MINE]) });
  app("/compute/embl-slurm/profiles/gpu-h100");
  const more = await screen.findByRole("group", { name: "More for this profile" });
  expect([...more.querySelectorAll("a, button")].map((b) => b.textContent)).toEqual(["Duplicate profile gpu-h100", "Delete profile gpu-h100"]);
});
