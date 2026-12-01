// The Compute pages (FU-P3-86f, #408; ui-spec §4.8.1; boards LiteEnvironments, LiteEnvironmentEdit,
// LiteEnvironmentsStates): the list, Delete with its focus, and the form.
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
const CARDS = (c: string) => ({ c, view: "cards", pview: "cards" });
const MINE = [item("embl-slurm", { label: "EMBL cluster", apptainer_args: "--bind /g" }), item("gpu-box")];

const PROFILES = "/api/v1/execution-profiles";
const NO_PROFILES = { items: [], file: { path: "/home/amartin/.spectio/execution-profiles.toml", state: "ok", detail: null } };

test("Compute is in the main navigation, after Launchpad, and Profiles is not; the old Environments link lands on Compute", async () => {
  serve({ [API]: list([...BUILTINS]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  const router = app("/environments");
  const nav = await screen.findByRole("navigation", { name: "Main" });
  await waitFor(() => expect(router.state.location.pathname).toBe("/compute"));
  expect(within(nav).getAllByRole("link").map((a) => a.textContent).slice(-3, -1)).toEqual(["Launchpad", "Compute"]);
  expect(within(nav).queryByRole("link", { name: "Profiles" })).toBeNull();
  expect(within(nav).getByRole("link", { name: "Compute" })).toHaveAttribute("aria-current", "page");
});

test("a compute and a profile never look alike: the compute's chip carries its executor, the profile is a receipt with its own mark", async () => {
  const profile = {
    name: "gpu-h100",
    label: "One H100 per job",
    compute: "embl-slurm",
    resources: { partition: "gpu-el10", constraint: null, gres: "gpu:H100:1", time_min: 240, mem_mib: 65536, cpus: 8 },
    software: ["apptainer"],
    engine_profiles: { nextflow: null, snakemake: null },
    builtin: false,
    etag: '"p"',
  };
  const profiles = { items: [profile], default: "gpu-h100", file: { path: "/home/amartin/.spectio/execution-profiles.toml", state: "ok", detail: null } };
  serve({ [API]: list([...BUILTINS, ...MINE]), [PROFILES]: profiles, "/api/v1/version": SLURM });
  app("/compute?c=embl-slurm&view=cards&pview=cards");
  const rows = await screen.findByRole("list", { name: "All computes" });
  expect(within(rows).getByRole("link", { name: /EMBL cluster/ }).querySelector('[data-kind="slurm"] [data-section="environments"]')).not.toBeNull();
  expect(within(rows).getByRole("link", { name: /Login node/ }).querySelector('[data-kind="local"]')).not.toBeNull();
  expect(within(rows).getByRole("link", { name: /EMBL cluster/ })).toHaveTextContent("1 profile");
  const receipt = (await screen.findByRole("heading", { level: 4, name: "One H100 per job" })).closest("li")!;
  expect(receipt.querySelector(".sp-rc-mark")).not.toBeNull();
  expect(receipt.querySelector("[data-kind]")).toBeNull(); // not a compute chip
  expect(receipt).toHaveTextContent("Default");
  expect(receipt).toHaveTextContent("CPUs8");
  expect(receipt).toHaveTextContent("memory64GiB");
  expect(receipt).toHaveTextContent("time limit4h");
  expect(receipt).toHaveTextContent("GPU1H100");
});

test("the list panel: a row per compute with its kind and state in words; the first is selected and named in the URL", async () => {
  serve({ [API]: list([...BUILTINS, ...MINE, item("down", { usable: false, unusable_reason: "sbatch not found" })]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  const router = app("/compute?view=cards&pview=cards");
  const rows = await screen.findByRole("list", { name: "All computes" });
  const first = within(rows).getByRole("link", { name: /SLURM \(from spectio init\)/ });
  expect(first).toHaveAttribute("href", "/compute?c=slurm&view=cards&pview=cards");
  await waitFor(() => expect(router.state.location.search).toEqual(CARDS("slurm")));
  expect(first).toHaveAttribute("aria-current", "page");
  const embl = within(rows).getByRole("link", { name: /EMBL cluster/ });
  expect(embl).toHaveTextContent("embl-slurm");
  expect(embl).toHaveTextContent("SLURM");
  expect(embl).toHaveTextContent("Ready");
  expect(within(rows).getByRole("link", { name: /Login node/ })).toHaveTextContent("Local");
  expect(within(rows).getByRole("link", { name: /Login node/ })).toHaveTextContent("Built-in");
  expect(within(rows).getByRole("link", { name: /down/ })).toHaveTextContent("Not usable");
  expect(screen.getByRole("region", { name: "Computes 5" })).toBeInTheDocument();
  expect(within(rows).getByRole("link", { name: /Login node/ }).querySelector('[data-kind="local"] svg')).toHaveAttribute("aria-hidden", "true");
});

test("selecting a compute shows its settings and its actions, named with it; the URL keeps the selection", async () => {
  serve({ [API]: list([...BUILTINS, ...MINE]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  const router = app("/compute?c=embl-slurm&view=cards&pview=cards");
  const panel = (await screen.findByRole("heading", { level: 2, name: "EMBL cluster" })).closest("section")!;
  expect(panel).toHaveTextContent("embl-slurm");
  expect(panel).toHaveTextContent("SLURM accountmylab");
  expect(panel).toHaveTextContent("Softwareconda and apptainer");
  expect(panel).toHaveTextContent("Apptainer arguments--bind /g");
  expect(within(panel).getByRole("link", { name: "Edit embl-slurm" })).toHaveAttribute("href", "/compute/embl-slurm");
  expect(within(panel).getByRole("link", { name: "Duplicate embl-slurm" })).toHaveAttribute("href", "/compute/new?from=embl-slurm");
  expect(within(panel).getByRole("button", { name: "Delete embl-slurm" })).toBeInTheDocument();
  expect(panel).not.toHaveTextContent("Saved in");
  await userEvent.click(screen.getByRole("link", { name: /Login node/ }));
  await waitFor(() => expect(router.state.location.search).toEqual(CARDS("local")));
  const local = (await screen.findByRole("heading", { level: 2, name: "Login node" })).closest("section")!;
  expect(local).toHaveTextContent("Local, on login1");
  expect(local).toHaveTextContent("At most 2 CPUs and 8 GiB");
  expect(within(local).queryByRole("link", { name: /^Edit/ })).toBeNull();
  expect(within(local).queryByRole("button", { name: /Delete/ })).toBeNull();
  expect(within(local).getByRole("link", { name: "Duplicate to edit local" })).toHaveAttribute("href", "/compute/new?from=local");
});

test("a compute that is not usable says why in its detail", async () => {
  serve({ [API]: list([...BUILTINS, item("down", { usable: false, unusable_reason: "sbatch not found" })]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?c=down&view=cards&pview=cards");
  expect(await screen.findByText("Not usable: sbatch not found")).toBeInTheDocument();
});

test("the search narrows the list by name, label and kind; the selection stays", async () => {
  serve({ [API]: list([...BUILTINS, ...MINE]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?c=embl-slurm&view=cards&pview=cards");
  const rows = await screen.findByRole("list", { name: "All computes" });
  await userEvent.type(screen.getByRole("searchbox", { name: "Search computes" }), "gpu");
  expect(within(rows).getAllByRole("link").map((a) => a.textContent)).toEqual([expect.stringContaining("gpu-box")]);
  expect(screen.getByRole("heading", { level: 2, name: "EMBL cluster" })).toBeInTheDocument();
  await userEvent.clear(screen.getByRole("searchbox", { name: "Search computes" }));
  await userEvent.type(screen.getByRole("searchbox", { name: "Search computes" }), "zzz");
  expect(screen.getByText(/No compute matches/)).toBeInTheDocument();
});

test("a ?c= that names no compute falls back to the first", async () => {
  serve({ [API]: list([...BUILTINS, ...MINE]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  const router = app("/compute?c=gone&view=cards&pview=cards");
  await waitFor(() => expect(router.state.location.search).toEqual(CARDS("slurm")));
});

test("only the built-ins: the list says what New compute does", async () => {
  serve({ [API]: list([...BUILTINS]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?view=cards&pview=cards");
  expect(await screen.findByText(/Only the built-in computes so far/)).toBeInTheDocument();
});

test("a name is encoded in the links built from it (SEC-P3FU86F-02)", async () => {
  serve({ [API]: list([...BUILTINS, item("a/b?c")]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?c=a%2Fb%3Fc&view=cards&pview=cards");
  expect(await screen.findByRole("link", { name: "Edit a/b?c" })).toHaveAttribute("href", "/compute/a%2Fb%3Fc");
  expect(screen.getByRole("link", { name: "Duplicate a/b?c" })).toHaveAttribute("href", "/compute/new?from=a%2Fb%3Fc");
  expect(screen.getByRole("link", { name: "New profile" })).toHaveAttribute("href", "/compute/profiles/new?compute=a%2Fb%3Fc");
});

test("an invalid file: its line in the detail, New compute and the actions wait with their reason", async () => {
  serve({ [API]: list(BUILTINS, "invalid", "Expected (at line 7, column 13)"), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?view=cards&pview=cards");
  expect(await screen.findByText(/has a mistake: Expected \(at line 7, column 13\)/)).toBeInTheDocument();
  expect(screen.queryByText(/Only the built-in computes so far/)).toBeNull();
  const create = screen.getByRole("button", { name: "New compute" });
  expect(create).toHaveAttribute("aria-disabled", "true");
  expect(create).toHaveAccessibleDescription(/waits until the mistake in the file is fixed/);
  expect(screen.getByRole("button", { name: "Duplicate to edit slurm" })).toHaveAttribute("aria-disabled", "true");
});

test("Delete asks first; after it, the next compute is selected, focused, and a polite line says so", async () => {
  let items = [...BUILTINS, ...MINE];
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
  const router = app("/compute?c=embl-slurm&view=cards&pview=cards");
  await userEvent.click(await screen.findByRole("button", { name: "Delete embl-slurm" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete embl-slurm?" });
  expect(dialog).toHaveTextContent("Runs that used it keep their settings");
  expect(dialog).toHaveTextContent("a profile uses cannot be deleted");
  await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete embl-slurm" }));
  await waitFor(() => expect(document.getElementById("env-c-gpu-box")).toHaveFocus());
  expect(router.state.location.search).toEqual(CARDS("gpu-box"));
  expect(screen.getByRole("heading", { level: 2, name: "gpu-box" })).toBeInTheDocument();
  expect(screen.getByText("Deleted embl-slurm")).toHaveAttribute("role", "status");
});

test("a compute a profile uses: the server's 409 is shown in the dialog, with Reload", async () => {
  serve({
    "/api/v1/version": SLURM,
    [PROFILES]: NO_PROFILES,
    [`${API}/embl-slurm`]: () => json(409, { type: "/problems/compute-in-use", title: "In use", detail: "Profile gpu-h100 uses this compute." }),
    [API]: list([...BUILTINS, ...MINE]),
  });
  app("/compute?c=embl-slurm&view=cards&pview=cards");
  await userEvent.click(await screen.findByRole("button", { name: "Delete embl-slurm" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete embl-slurm" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("Profile gpu-h100 uses this compute.");
  expect(within(dialog).getByRole("button", { name: "Reload" })).toBeInTheDocument();
});

test("a 412 in the Delete dialog is shown in place with Reload", async () => {
  serve({
    "/api/v1/version": SLURM,
    [PROFILES]: NO_PROFILES,
    [`${API}/embl-slurm`]: () => json(412, { type: "/problems/etag-mismatch", title: "ETag mismatch", detail: "x" }),
    [API]: list([...BUILTINS, ...MINE]),
  });
  app("/compute?c=embl-slurm&view=cards&pview=cards");
  await userEvent.click(await screen.findByRole("button", { name: "Delete embl-slurm" }));
  const dialog = await screen.findByRole("dialog");
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete embl-slurm" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("This compute changed in another tab.");
});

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

test("Local on a SLURM server starts at small caps; the form then sends them", async () => {
  const bodies: Record<string, unknown>[] = [];
  serve({
    "/api/v1/version": SLURM,
    [API]: (_u: URL, init?: RequestInit) => (init?.method === "POST" ? (bodies.push(JSON.parse(String(init.body))), json(201, item("box"))) : json(200, list(BUILTINS))),
  });
  app("/compute/new");
  await userEvent.type(await screen.findByLabelText("Name"), "box");
  await userEvent.click(screen.getByRole("radio", { name: /^Local/ }));
  expect(screen.getByLabelText("CPUs at most")).toHaveValue("2");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(bodies[0]).toMatchObject({ executor: "local", slurm: null, local: { cpus: 2, mem_mib: 8192 } }));
});

test("a server without SLURM: the executor is Local, and the form says so", async () => {
  serve({ "/api/v1/version": VERSION, [API]: list(BUILTINS) });
  app("/compute/new");
  expect(await screen.findByText(/spectio init --local/)).toBeInTheDocument();
  expect(screen.queryByRole("radio", { name: /SLURM/ })).toBeNull();
  expect(screen.getByLabelText("CPUs at most")).toBeInTheDocument();
});

test("editing: 412 says the compute changed, with Reload; after Save, the list with focus", async () => {
  let status = 412;
  serve({
    "/api/v1/version": SLURM,
    [`${API}/gpu-box`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "PUT") return json(200, MINE[1]);
      expect(new Headers(init.headers).get("if-match")).toBe('"gpu-box-1"');
      return status === 412 ? json(412, { type: "/problems/etag-mismatch", title: "x", detail: "x" }) : json(200, MINE[1]);
    },
    [API]: list([...BUILTINS, ...MINE]),
  });
  app("/compute/gpu-box");
  expect(await screen.findByLabelText("Name")).toHaveAttribute("readonly");
  expect(screen.getByText(/computes\.toml; comments in it are not kept/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This compute changed in another tab.");
  expect(screen.getByRole("button", { name: "Reload" })).toHaveAccessibleDescription("Reload discards your changes");
  status = 200;
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(document.getElementById("env-c-gpu-box")).toHaveFocus());
  expect(screen.getByText("Saved gpu-box")).toHaveAttribute("role", "status");
});

test("a missing compute is a 404 page with a link to the list", async () => {
  serve({ "/api/v1/version": SLURM, [`${API}/old`]: () => json(404, { title: "Not found", detail: "No such compute." }) });
  app("/compute/old");
  expect(await screen.findByRole("heading", { name: "No compute named old" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "All computes" })).toHaveAttribute("href", "/compute");
});

test("a built-in opens read only, with Duplicate to edit", async () => {
  serve({ "/api/v1/version": SLURM, [`${API}/slurm`]: BUILTINS[0], [API]: list(BUILTINS) });
  app("/compute/slurm");
  expect(await screen.findByLabelText("SLURM account")).toHaveAttribute("readonly");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  expect(screen.getByRole("link", { name: "Duplicate to edit slurm" })).toHaveAttribute("href", "/compute/new?from=slurm");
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

test("a compute that cannot be read is an alert with Retry, not a missing one", async () => {
  let status = 500;
  serve({ "/api/v1/version": SLURM, [`${API}/gpu-box`]: () => (status === 500 ? json(500, { title: "x", detail: "Server error" }) : json(200, MINE[1])) });
  app("/compute/gpu-box");
  expect(await screen.findByRole("alert")).toHaveTextContent("gpu-box could not be read. Server error");
  status = 200;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByLabelText("Name")).toHaveValue("gpu-box");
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

test("FU-P3-111: Cancel from the form returns to that compute's selection", async () => {
  serve({ "/api/v1/version": SLURM, [PROFILES]: NO_PROFILES, [`${API}/gpu-box`]: MINE[1], [API]: list([...BUILTINS, ...MINE]) });
  const router = app("/compute?c=gpu-box&view=cards&pview=cards");
  await userEvent.click(await screen.findByRole("link", { name: "Edit gpu-box" }));
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(router.state.location.search).toEqual({ c: "gpu-box" }));
  expect(await screen.findByRole("heading", { level: 2, name: "gpu-box" })).toBeInTheDocument();
});

test("phone: the list comes first, the detail below it; a row is a link, and choosing one moves focus to the detail", async () => {
  viewport(390);
  serve({ [API]: list([...BUILTINS, ...MINE]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?c=slurm&view=cards&pview=cards");
  const list_ = await screen.findByRole("list", { name: "All computes" });
  const detail = screen.getByRole("heading", { level: 2, name: "SLURM (from spectio init)" });
  expect(list_.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await userEvent.click(within(list_).getByRole("link", { name: /EMBL cluster/ }));
  await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: "EMBL cluster" })).toHaveFocus());
});

test("phone: the page stacks Duplicate and Delete, named with the compute, Delete last behind its sheet", async () => {
  viewport(390);
  let items = [...BUILTINS, ...MINE];
  serve({
    "/api/v1/version": SLURM,
    [`${API}/gpu-box`]: (_u: URL, init?: RequestInit) => {
      if (init?.method !== "DELETE") return json(200, MINE[1]);
      items = items.filter((i) => i.name !== "gpu-box");
      return new Response(null, { status: 204 });
    },
    [PROFILES]: NO_PROFILES,
    [API]: () => json(200, list(items)),
  });
  app("/compute/gpu-box");
  const more = await screen.findByRole("group", { name: "More for this compute" });
  expect([...more.querySelectorAll("a, button")].map((b) => b.textContent)).toEqual(["Duplicate gpu-box", "Delete gpu-box"]);
  await userEvent.click(within(more).getByRole("button", { name: "Delete gpu-box" }));
  const sheet = await screen.findByRole("dialog", { name: "Delete gpu-box?" });
  await userEvent.click(within(sheet).getByRole("button", { name: "Delete gpu-box" }));
  expect(await screen.findByText("Deleted gpu-box")).toHaveAttribute("role", "status");
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Compute" })).toHaveFocus());
});

test("FU-P3-108b: Edit and New move focus to the form's heading; Cancel returns it to the opener", async () => {
  serve({ "/api/v1/version": SLURM, [PROFILES]: NO_PROFILES, [`${API}/gpu-box`]: MINE[1], [API]: list([...BUILTINS, ...MINE]) });
  app("/compute?c=gpu-box&view=cards&pview=cards");
  await userEvent.click(await screen.findByRole("link", { name: "Edit gpu-box" }));
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "gpu-box" })).toHaveFocus());
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  // back on the default table: the row's Edit comes before the detail's
  await waitFor(() => expect(screen.getAllByRole("link", { name: "Edit gpu-box" })[0]).toHaveFocus());
  await userEvent.click(screen.getByRole("link", { name: "New compute" }));
  await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "New compute" })).toHaveFocus());
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.getByRole("link", { name: "New compute" })).toHaveFocus());
});

test("UI-14: the shared states; one compute in the singular", async () => {
  let fail = true;
  serve({ [API]: () => (fail ? json(500, { title: "Server error", detail: "boom" }) : json(200, list([BUILTINS[0]]))), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?view=cards&pview=cards");
  expect((await screen.findByRole("alert")).closest(".sp-errorpanel")).not.toBeNull();
  fail = false;
  await userEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByRole("region", { name: "Computes 1" })).toBeInTheDocument();
});

test("UI-14: loading is the shared skeleton; a pristine form shows no error", async () => {
  serve({ [API]: () => new Promise<Response>(() => {}), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute?view=cards&pview=cards");
  expect((await screen.findByText("Loading computes…")).closest(".sp-skelrows")).not.toBeNull();
  serve({ [API]: list([...BUILTINS]), "/api/v1/version": SLURM });
  app("/compute/new");
  expect(await screen.findByText(/^Fix .* first$/)).not.toHaveClass("sp-alert");
});

test("the table is the default: a row per compute with its pictogram, executor, software, state, profiles and named actions", async () => {
  const down = item("down", { usable: false, unusable_reason: "sbatch not found", executor: "local", slurm: null });
  const profile = { name: "gpu-h100", label: null, compute: "embl-slurm", resources: { partition: "gpu-el10", constraint: null, gres: "gpu:H100:1", time_min: 240, mem_mib: 65536, cpus: 8 }, software: ["apptainer"], engine_profiles: { nextflow: "singularity", snakemake: null }, builtin: false, etag: '"p"' };
  serve({ [API]: list([...BUILTINS, ...MINE, down]), [PROFILES]: { ...NO_PROFILES, items: [profile], default: "gpu-h100" }, "/api/v1/version": SLURM });
  const router = app("/compute");
  const table = await screen.findByRole("table", { name: "Computes" });
  expect(screen.queryByRole("list", { name: "All computes" })).toBeNull();
  const embl = within(table).getByRole("link", { name: "EMBL cluster" }).closest("tr")!;
  expect(embl.querySelector('[data-kind="slurm"] [data-section="environments"]')).not.toBeNull();
  expect(embl).toHaveTextContent("embl-slurm");
  expect(embl).toHaveTextContent("SLURM");
  expect(embl).toHaveTextContent("Apptainer");
  expect(embl).toHaveTextContent("Ready");
  expect(within(embl).getByRole("link", { name: "Edit embl-slurm" })).toHaveAttribute("href", "/compute/embl-slurm");
  expect(within(embl).getByRole("link", { name: "Duplicate embl-slurm" })).toHaveAttribute("href", "/compute/new?from=embl-slurm");
  expect(within(embl).getByRole("button", { name: "Delete embl-slurm" })).toBeInTheDocument();
  const bad = within(table).getByRole("link", { name: "down" }).closest("tr")!;
  expect(bad).toHaveTextContent("Not usable");
  expect(bad).toHaveTextContent("sbatch not found"); // in the text for a narrow screen, and as the tooltip
  expect(bad.querySelector("[title='sbatch not found']")).not.toBeNull();
  const builtin = within(table).getByRole("link", { name: /Login node/ }).closest("tr")!;
  expect(builtin).toHaveTextContent("Built-in");
  expect(within(builtin).queryByRole("button", { name: /Delete/ })).toBeNull();
  // a row opens its compute: the click selects it and the URL says so
  await userEvent.click(within(table).getByText("gpu-box"));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ c: "gpu-box" }));
  // the count of profiles filters the profiles section to that compute
  await userEvent.click(within(embl).getByRole("button", { name: "Show 1 profile on embl-slurm" }));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ on: "embl-slurm" }));
  const profiles = await screen.findByRole("table", { name: "Execution profiles" });
  const row = within(profiles).getByRole("link", { name: "gpu-h100" }).closest("tr")!;
  expect(row).toHaveTextContent("Default profile");
  expect(row).toHaveTextContent("EMBL cluster");
  expect(row).toHaveTextContent("8");
  expect(row).toHaveTextContent("64GiB");
  expect(row).toHaveTextContent("4h");
  expect(row).toHaveTextContent("1H100");
  expect(row).toHaveTextContent("gpu-el10");
  expect(row).toHaveTextContent("singularity");
  expect(within(row).getByRole("link", { name: "Edit profile gpu-h100" })).toHaveAttribute("href", "/compute/profiles/gpu-h100");
  await userEvent.click(screen.getByRole("button", { name: "Show all profiles, not only those on embl-slurm" }));
  await waitFor(() => expect(router.state.location.search).not.toHaveProperty("on"));
});

test("the two sections fold, each with its own New button; the Cards switch keeps the search", async () => {
  serve({ [API]: list([...BUILTINS, ...MINE]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  const router = app("/compute");
  const computes = await screen.findByRole("region", { name: /^Computes/ });
  const profiles = screen.getByRole("region", { name: /^Execution profiles/ });
  expect(within(computes).getByRole("link", { name: "New compute" })).toHaveAttribute("href", "/compute/new");
  expect(within(profiles).getByRole("link", { name: "New profile" })).toHaveAttribute("href", "/compute/profiles/new?compute=slurm");
  await userEvent.click(within(computes).getByRole("button", { name: /^Computes/ }));
  expect(within(computes).queryByRole("table")).toBeNull();
  await userEvent.click(within(computes).getByRole("button", { name: /^Computes/ }));
  await userEvent.type(within(computes).getByRole("textbox", { name: "Search computes" }), "gpu");
  await userEvent.click(within(computes).getByRole("radio", { name: "Cards" }));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ view: "cards" }));
  expect(within(await screen.findByRole("list", { name: "All computes" })).getAllByRole("link")).toHaveLength(1);
  expect(within(profiles).getByRole("table", { name: "Execution profiles" })).toBeInTheDocument(); // the other section keeps its view
});

test("phone: the tables give way to the cards, without the switch", async () => {
  viewport(390);
  serve({ [API]: list([...BUILTINS, ...MINE]), [PROFILES]: NO_PROFILES, "/api/v1/version": SLURM });
  app("/compute");
  expect(await screen.findByRole("list", { name: "All computes" })).toBeInTheDocument();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.queryByRole("radio", { name: "Cards" })).toBeNull();
});
