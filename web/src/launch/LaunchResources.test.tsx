// Resources and Extra config file, two rows of "Where it runs" (FU-P3-110d; ui-spec §4.6 notes of
// 2026-11-10 and the drawn layout of FU-P3-110c; api §5.7; boards LiteLaunch, LiteLaunchSnakemake,
// MLiteLaunch): what each state shows and what POST /runs receives.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, json, serve, stubStream, viewport, pathField } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const SLURM_SERVER = { ...VERSION, executor: "slurm" };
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
  schema: { type: "object", properties: { depth: { type: "integer", default: 3 } } },
  schema_source: "nextflow_schema.json",
  profiles: ["docker"],
};
const SNAKEMAKE = {
  ...INSPECTED,
  name: "kd-screen",
  version: null,
  engine: "snakemake",
  engine_files: ["workflow/Snakefile"],
  main_scripts: [],
  schema_source: "inferred",
  profiles: ["slurm"],
  schema: {
    type: "object",
    properties: { samples: { type: "string", default: "config/samples.tsv" }, ref: { type: "object", default: { build: "GRCh38", release: 113 } } },
  },
};
const compute = (name: string, over: Record<string, unknown> = {}) => ({
  ...{ name, label: null, executor: "slurm", slurm: { account: "mylab" }, local: null, software: ["conda", "apptainer"], apptainer_args: "" },
  ...{ builtin: false, usable: true, unusable_reason: null, etag: `"c-${name}"` },
  ...over,
});
const COMPUTES = {
  items: [compute("local", { label: "Login node", executor: "local", slurm: null, local: { cpus: 2, mem_mib: 8192 }, builtin: true }), compute("mylab")],
  file: { path: "/home/amartin/.spectio/computes.toml", state: "ok", detail: null },
};
const NOTHING = { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: null };
const item = (name: string, over: Record<string, unknown> = {}) => ({
  ...{ name, label: null, compute: "mylab", resources: NOTHING, software: ["conda", "apptainer"] },
  ...{ engine_profiles: { nextflow: null, snakemake: null }, builtin: false, etag: `"${name}"` },
  ...over,
});
const LOCAL = item("local", { label: "Login node", compute: "local", builtin: true });
const LONG = item("mylab-long", { label: "Long jobs", resources: { ...NOTHING, partition: "long", time_min: 2880, mem_mib: 32768 } });
const envs = (items: unknown[], fallback = "local") => ({
  items,
  default: fallback,
  file: { path: "/home/amartin/.spectio/execution-profiles.toml", state: "ok", detail: null },
});

/** Launch with these execution profiles and this pipeline; `answer` replies to POST /runs. Returns the bodies sent. */
function launchWith(over: { environments?: unknown; inspected?: unknown; answer?: () => Response | Promise<Response> } = {}) {
  const posted: Record<string, unknown>[] = [];
  serve({
    "/api/v1/version": SLURM_SERVER,
    "/api/v1/execution-profiles": over.environments ?? envs([LOCAL]),
    "/api/v1/computes": COMPUTES,
    "/api/v1/workflows:inspect": over.inspected ?? INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)));
      return over.answer ? over.answer() : json(201, { id: "run_1", name: "x", state: "queued" });
    },
  });
  app("/launch/where"); // these tests are about the Where step
  return posted;
}
/** A whole value at once: one change event, not a render per key and pointer event (FU-P3-121:
 * these tests render the whole Launch page, and typing kept them near vitest's 5 s timeout). */
const fill = (input: HTMLElement, text: string) => fireEvent.change(input, { target: { value: text } });
async function load(at = "/data/rnaseq") {
  await screen.findByRole("button", { name: /^(Edit Pipeline|Summary · )/ });
  await go("Pipeline");
  fill(await pathField(), at);
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText(/· form (from|inferred)/);
  await go("Where & resources");
}
const where = () => screen.getByRole("region", { name: "Where it runs" });
const row = (name: RegExp) => within(where()).getByRole("button", { name });
const go = async (title: string) => {
  if (screen.queryByRole("group", { name: title })) return;
  // on the phone the summary's links are in its sheet (UX-20)
  const fold = screen.queryByRole("button", { name: /^Summary · / });
  if (fold) await userEvent.click(fold);
  await userEvent.click(await screen.findByRole("button", { name: `${title === "Review & launch" ? "Open" : "Edit"} ${title}` }));
  if (fold) await waitFor(() => expect(screen.queryByRole("dialog", { name: "Summary" })).not.toBeInTheDocument());
};
const launchButton = async () => {
  await go("Review & launch");
  return screen.getByRole("button", { name: /^Launch/ });
};
/** What the review's Details say under `name`, read there and the Where step opened again. */
const summaryValue = async (name: string) => {
  await go("Review & launch");
  const details = screen.getByRole("button", { name: "Details" });
  if (details.getAttribute("aria-expanded") !== "true") await userEvent.click(details);
  const found = screen.getByText(name, { selector: "dt" }).nextElementSibling!.textContent!;
  await go("Where & resources");
  return found;
};
const missing = () => document.getElementById("launch-missing")!;

test("both rows are folded by default, their closed lines say what is in force, and nothing extra is sent", async () => {
  const posted = launchWith();
  await load();
  const resources = row(/^Run resources/);
  expect(resources).toHaveAttribute("aria-expanded", "false");
  expect(resources).toHaveTextContent("The pipeline's defaults");
  const config = row(/^Extra config file/);
  expect(config).toHaveAttribute("aria-expanded", "false");
  expect(config).toHaveTextContent("No extra config file");
  expect(await summaryValue("Run resources")).toContain("from the execution profile");
  expect(await summaryValue("Extra config")).toContain("none");
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).not.toHaveProperty("default_resources");
  expect(posted[0]).not.toHaveProperty("config_file");
});

test("Nextflow on Login node: three optional inputs with the caps in their hints; the values go in default_resources", async () => {
  const posted = launchWith();
  await load();
  await userEvent.click(row(/^Run resources/));
  expect(within(where()).getByText(/Used by every process that does not set its own\. A process that sets its own CPUs, memory or time keeps them\. Replaces the pipeline's own default for all processes\./)).toBeInTheDocument();
  const cpus = screen.getByRole("textbox", { name: "CPUs per task" });
  expect(cpus).toHaveAttribute("inputmode", "numeric");
  expect(cpus).toHaveAttribute("placeholder", "the pipeline's default");
  expect(cpus).toHaveAccessibleDescription(expect.stringContaining("1 to 256 · at most 2 (Login node)"));
  const mem = screen.getByRole("textbox", { name: "Memory per task" });
  expect(mem).toHaveAttribute("inputmode", "decimal");
  expect(mem).toHaveAccessibleDescription(expect.stringContaining("Rounded to MiB · at most 8 GiB (Login node)"));
  expect(screen.getByRole("combobox", { name: "Memory per task, unit" })).toHaveValue("GiB");
  const time = screen.getByRole("group", { name: "Time per task" });
  const hours = within(time).getByRole("textbox", { name: "Time per task, hours" });
  const minutes = within(time).getByRole("textbox", { name: "Time per task, minutes" });
  expect(hours).toHaveAccessibleDescription(expect.stringContaining("1 min to 720 h (30 days)"));
  fill(cpus, "2");
  fill(mem, "6");
  fill(hours, "2");
  fill(minutes, "0");
  expect(await summaryValue("Run resources")).toContain("2 CPUs · 6 GiB · 2 h per task; processes that set their own keep them");
  await userEvent.click(row(/^Run resources/));
  expect(row(/^Run resources/)).toHaveTextContent("Defaults: 2 CPUs · 6 GiB · 2 h per task");
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].default_resources).toEqual({ cpus: 2, mem_mib: 6144, time_min: 120 });
});

test("out of bounds before Launch: each error under its input, listed in Before Launch with a link, and nothing is sent", async () => {
  const posted = launchWith();
  await load();
  await userEvent.click(row(/^Run resources/));
  const cpus = screen.getByRole("textbox", { name: "CPUs per task" });
  fill(cpus, "4");
  fill(screen.getByRole("textbox", { name: "Memory per task" }), "12");
  const hours = screen.getByRole("textbox", { name: "Time per task, hours" });
  fill(hours, "0");
  fill(screen.getByRole("textbox", { name: "Time per task, minutes" }), "0");
  expect(cpus).toHaveAttribute("aria-invalid", "true");
  expect(cpus).toHaveAccessibleDescription(expect.stringContaining("At most 2 CPUs in Login node"));
  expect(screen.getByRole("textbox", { name: "Memory per task" })).toHaveAccessibleDescription(expect.stringContaining("At most 8 GiB in Login node"));
  // the error first, then the hint, on each time input (UX-P3FU110C-01)
  expect(hours).toHaveAttribute("aria-invalid", "true");
  expect(hours).toHaveAccessibleDescription(expect.stringMatching(/^At least 1 minute/));
  const list = within(missing());
  expect(list.getByRole("link", { name: "Fix CPUs per task: at most 2 on Login node" })).toBeInTheDocument();
  expect(list.getByRole("link", { name: "Fix Memory per task: at most 8 GiB on Login node" })).toBeInTheDocument();
  const timeLink = list.getByRole("link", { name: "Fix Time per task: at least 1 minute" });
  await userEvent.click(row(/^Run resources/)); // folded: the link opens it again
  await userEvent.click(timeLink);
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Time per task, hours" })).toHaveFocus());
  await userEvent.click((await launchButton()));
  expect(posted).toHaveLength(0);
  await userEvent.clear(screen.getByRole("textbox", { name: "Time per task, hours" }));
  fill(screen.getByRole("textbox", { name: "Time per task, hours" }), "721");
  expect(screen.getByRole("textbox", { name: "Time per task, hours" })).toHaveAccessibleDescription(expect.stringMatching(/^At most 720 hours \(30 days\)/));
});

test("a SLURM profile's values are the placeholders, said under the inputs and on the folded line", async () => {
  launchWith({ environments: envs([LONG], "mylab-long") });
  await load();
  expect(row(/^Run resources/)).toHaveTextContent("From the execution profile: 48 h · 32 GiB per task");
  await userEvent.click(row(/^Run resources/));
  const mem = screen.getByRole("textbox", { name: "Memory per task" });
  expect(mem).toHaveAttribute("placeholder", "32");
  expect(mem).toHaveAccessibleDescription(expect.stringContaining("Empty: 32 GiB, from Long jobs"));
  expect(screen.getByRole("textbox", { name: "Time per task, hours" })).toHaveAttribute("placeholder", "48");
  expect(screen.getByRole("textbox", { name: "Time per task, minutes" })).toHaveAttribute("placeholder", "0");
  expect(screen.getByRole("textbox", { name: "Time per task, hours" })).toHaveAccessibleDescription(expect.stringContaining("Empty: 48 h, from Long jobs"));
});

test("the server's 422 on a resource lands on its input", async () => {
  launchWith({ answer: () => json(422, { status: 422, errors: [{ field: "default_resources.cpus", message: "At most 2 CPUs in Login node" }] }) });
  await load();
  await userEvent.click((await launchButton()));
  await go("Where & resources");
  const cpus = await screen.findByRole("textbox", { name: "CPUs per task" });
  expect(cpus).toHaveAttribute("aria-invalid", "true");
  expect(cpus).toHaveAccessibleDescription(expect.stringContaining("At most 2 CPUs in Login node"));
});

test("Snakemake with no profile: memory and time only, CPUs from threads, time not enforced on this machine", async () => {
  const posted = launchWith({ inspected: SNAKEMAKE });
  await load("/data/smk");
  await userEvent.click(row(/^Run resources/));
  expect(screen.queryByRole("textbox", { name: "CPUs per task" })).toBeNull();
  expect(within(where()).getByText("Snakemake takes CPUs from each rule's threads.")).toBeInTheDocument();
  expect(within(where()).getByText(/Used by every rule that does not set its own\. A rule that sets its own memory or time keeps them\./)).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Time per task, hours" })).toHaveAccessibleDescription(expect.stringContaining("not enforced on this machine"));
  fill(screen.getByRole("textbox", { name: "Memory per task" }), "4");
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].default_resources).toEqual({ mem_mib: 4096 });
});

/** The engine profile is chosen on Parameters; the resources are on Where & resources. */
async function pickProfile(value: string) {
  await go("Parameters");
  await userEvent.selectOptions(screen.getByRole("combobox", { name: /^(Engine|Nextflow|Snakemake) profile/ }), value);
  await go("Where & resources");
}

test("Snakemake with a profile: the profile sets the resources, values typed before are kept but not sent", async () => {
  const posted = launchWith({ inspected: SNAKEMAKE });
  await load("/data/smk");
  await userEvent.click(row(/^Run resources/));
  fill(screen.getByRole("textbox", { name: "Memory per task" }), "4");
  await pickProfile("slurm");
  await userEvent.click(row(/^Run resources/)); // folded again with the step
  expect(within(where()).getByText(/The profile slurm sets the resources, so none are set here\./)).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Memory per task" })).toBeNull();
  expect(await summaryValue("Run resources")).toContain("from the profile slurm");
  await go("Where & resources");
  // back to no profile: the value typed is still there
  await pickProfile("");
  await userEvent.click(row(/^Run resources/));
  expect(screen.getByRole("textbox", { name: "Memory per task" })).toHaveValue("4");
  await pickProfile("slurm");
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).not.toHaveProperty("default_resources");
});

test("the extra config file: its hint and kept-as line, sent as config_file, and the reading status while Launch waits", async () => {
  let reply: (r: Response) => void = () => {};
  const posted = launchWith({ answer: () => new Promise<Response>((done) => (reply = done)) });
  await load();
  await userEvent.click(row(/^Extra config file/));
  const input = screen.getByRole("textbox", { name: "Extra config file (optional)" });
  expect(input).toHaveAccessibleDescription(expect.stringContaining("A .config file, passed with -c after the pipeline's own."));
  expect(input).toHaveAccessibleDescription(expect.stringContaining("type its absolute path (the browser cannot list the server's files)"));
  expect(input).toHaveAccessibleDescription(
    expect.stringContaining("Read once at Launch and kept with the run as extra.config, readable by you only (0600), with its SHA-256 · at most 256 KiB"),
  );
  fill(input, "/home/amartin/configs/lab-tweaks.config");
  expect(await summaryValue("Extra config")).toContain("/home/amartin/configs/lab-tweaks.config");
  await userEvent.click((await launchButton()));
  await go("Where & resources");
  await userEvent.click(row(/^Extra config file/));
  expect(await screen.findByText("Reading lab-tweaks.config on login1: its owner, mode and size, then a copy for the run…")).toHaveAttribute("role", "status");
  expect(screen.getByRole("textbox", { name: "Extra config file (optional)" })).toHaveAttribute("readonly");
  expect((await launchButton())).toHaveTextContent("Launching…");
  expect((await launchButton())).toHaveAttribute("aria-disabled", "true");
  expect(posted[0].config_file).toBe("/home/amartin/configs/lab-tweaks.config");
  reply(json(201, { id: "run_1", name: "x", state: "queued" }));
});

test("the server refuses the file (422): its reason exactly, the form's hint on its own line, focus on the input", async () => {
  launchWith({ answer: () => json(422, { status: 422, errors: [{ field: "config_file", message: "the file is writable by group or others" }] }) });
  await load();
  await userEvent.click(row(/^Extra config file/));
  const input = screen.getByRole("textbox", { name: "Extra config file (optional)" });
  fill(input, "/home/amartin/configs/lab-tweaks.config");
  await userEvent.click(row(/^Extra config file/)); // folded again: the error opens it
  await userEvent.click((await launchButton()));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("the file is writable by group or others");
  expect(alert).toHaveTextContent("Fix its mode (chmod go-w), then Launch again.");
  const again = screen.getByRole("textbox", { name: "Extra config file (optional)" });
  expect(again).toHaveAttribute("aria-invalid", "true");
  await waitFor(() => expect(again).toHaveFocus());
});

test("a file Launch would refuse is said before Launch, and checked again when the window comes back (FU-P3-121)", async () => {
  const checks: URLSearchParams[] = [];
  let error: string | null = "the file is writable by group or others";
  const posted = launchWith({
    inspected: (url: URL) => {
      const path = url.searchParams.get("config_file");
      if (path) checks.push(url.searchParams);
      return json(200, { ...INSPECTED, config_file: path ? { path, error } : null });
    },
  });
  await load();
  await userEvent.click(row(/^Extra config file/));
  fill(screen.getByRole("textbox", { name: "Extra config file (optional)" }), "/home/amartin/x.config");
  const link = await within(missing()).findByRole("link", { name: "Fix Extra config file: the file is writable by group or others" });
  expect(within(missing()).queryByText("Nothing is missing.")).toBeNull();
  const input = screen.getByRole("textbox", { name: "Extra config file (optional)" });
  expect(input).toHaveAttribute("aria-invalid", "true");
  expect(input).toHaveAccessibleDescription(expect.stringContaining("Fix its mode (chmod go-w)"));
  expect(Object.fromEntries(checks.at(-1)!)).toMatchObject({ location: "/data/rnaseq", config_file: "/home/amartin/x.config", engine: "nextflow" });
  await userEvent.click((await launchButton()));
  expect(posted).toHaveLength(0);
  // chmod go-w in a terminal, then back to the browser
  error = null;
  fireEvent.focus(window);
  await waitFor(() => expect(link).not.toBeInTheDocument());
  expect(within(missing()).getByText("Nothing is missing.")).toBeInTheDocument();
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
});

/** A file refused by the pre-check; `answer` replies to the later checks (null: the first answer again). */
async function refused(answer: (url: URL) => Response | Promise<Response> | null = () => null, ambiguous = false) {
  let first = true;
  const posted = launchWith({
    inspected: (url: URL) => {
      const path = url.searchParams.get("config_file");
      const again = path && !first ? answer(url) : null;
      if (path) first = false;
      return again ?? json(200, { ...INSPECTED, ...(ambiguous ? { engine_files: ["main.nf", "Snakefile"] } : {}), config_file: path ? { path, error: "the file is writable by group or others" } : null });
    },
  });
  await load();
  if (ambiguous) {
    await go("Pipeline");
    await userEvent.click(screen.getByRole("button", { name: "Nextflow" })); // main.nf and a Snakefile: no guess
    await go("Where & resources");
  }
  await userEvent.click(row(/^Extra config file/));
  fill(screen.getByRole("textbox", { name: "Extra config file (optional)" }), "/home/amartin/x.config");
  const link = await within(missing()).findByRole("link", { name: /^Fix Extra config file/ });
  return { posted, link };
}

test("chmod, then Launch at once: the click is not dropped, a fresh check runs and one POST goes (CR-P3FU121-01)", async () => {
  const { posted } = await refused((url) => json(200, { ...INSPECTED, config_file: { path: url.searchParams.get("config_file"), error: null } }));
  fireEvent.focus(window); // back from the terminal; the debounced check has not answered yet
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].config_file).toBe("/home/amartin/x.config");
});

test("a re-check that fails drops the old refusal: Launch's own read is the check (CR-P3FU121-02)", async () => {
  const { posted, link } = await refused(() => json(500, { status: 500, title: "Server error", detail: "boom" }));
  fireEvent.focus(window);
  await waitFor(() => expect(link).not.toBeInTheDocument());
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
});

test("another engine drops the refusal checked for the first one at once (CR-P3FU121-02)", async () => {
  const { link } = await refused(() => new Promise<Response>(() => {}), true); // the new check never answers
  await go("Pipeline");
  await userEvent.click(screen.getByRole("button", { name: /Snakemake/ }));
  expect(link).not.toBeInTheDocument();
});

test("the file could not be read (503): a banner with the server's reason, the values kept, and Launch again", async () => {
  let answers = 0;
  const posted = launchWith({
    answer: () =>
      ++answers === 1
        ? json(503, { status: 503, type: "/problems/runner-offline", title: "File system not answering", detail: "the config file cannot be read: Input/output error" })
        : json(201, { id: "run_1", name: "x", state: "queued" }),
  });
  await load();
  await userEvent.click(row(/^Extra config file/));
  fill(screen.getByRole("textbox", { name: "Extra config file (optional)" }), "/home/amartin/x.config");
  await userEvent.click((await launchButton()));
  const banner = await screen.findByRole("alert");
  expect(banner).toHaveTextContent("The extra config file could not be read: Input/output error. Nothing was started and your values are kept.");
  await go("Where & resources");
  await userEvent.click(row(/^Extra config file/));
  expect(screen.getByRole("textbox", { name: "Extra config file (optional)" })).toHaveValue("/home/amartin/x.config");
  await userEvent.click(within(banner).getByRole("button", { name: "Launch again" }));
  await waitFor(() => expect(posted).toHaveLength(2));
});

test("a runner's own 503 with a file path set is not the file's banner (CR-P3FU110D-01)", async () => {
  launchWith({
    answer: () => json(503, { status: 503, type: "/problems/runner-offline", title: "Runner offline", detail: "no runner answers for this host" }),
  });
  await load();
  await userEvent.click(row(/^Extra config file/));
  fill(screen.getByRole("textbox", { name: "Extra config file (optional)" }), "/home/amartin/x.config");
  await userEvent.click((await launchButton()));
  expect(await screen.findByText(/^Not launched: /)).toBeInTheDocument();
  expect(screen.queryByText(/The extra config file could not be read/)).toBeNull();
});

test("Snakemake with an extra file sends only the keys set, and the preview says where the others come from", async () => {
  const posted = launchWith({ inspected: SNAKEMAKE });
  await load("/data/smk");
  await userEvent.click(row(/^Extra config file/));
  const input = screen.getByRole("textbox", { name: "Extra config file (optional)" });
  expect(input).toHaveAccessibleDescription(expect.stringContaining("A .yaml or .json file of workflow config, merged key by key under the form's values"));
  expect(input).toHaveAccessibleDescription(expect.stringContaining("a top-level map, no __use_yte__"));
  fill(input, "/home/amartin/configs/kd-screen-extra.yaml");
  await go("Parameters");
  const ref = screen.getByRole("region", { name: /^ref/ });
  await userEvent.click(within(ref).getByRole("button", { name: /^ref/ }));
  fill(within(ref).getByRole("textbox", { name: "ref.release (optional)" }), "114");
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: /^Config preview, as YAML/ }));
  expect(screen.getByLabelText("Config preview, as YAML", { selector: "pre" }).textContent).toBe("ref:\n  release: 114\n");
  expect(screen.getByText(/Only the keys you set · .* other keys come from extra\.yaml, then the pipeline/)).toBeInTheDocument();
  await userEvent.click((await launchButton()));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].params).toEqual({ ref: { release: 114 } });
  expect(posted[0].config_file).toBe("/home/amartin/configs/kd-screen-extra.yaml");
});

test("phone: the same rows in the main column, the 503 banner above the form", async () => {
  viewport(360);
  launchWith({ answer: () => json(503, { status: 503, title: "File system not answering", detail: "the config file cannot be read: timed out" }) });
  await load();
  await userEvent.click(row(/^Extra config file/));
  fill(screen.getByRole("textbox", { name: "Extra config file (optional)" }), "/home/amartin/x.config");
  await userEvent.click((await launchButton()));
  const banner = await screen.findByRole("alert");
  // before the form's first section, never in the pinned bar
  expect(banner.compareDocumentPosition(screen.getByRole("region", { name: "Review" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(banner.closest(".launch-bar")).toBeNull();
});
