// Compute › Rules (api §5.14 layer 4): instance admins only; per engine, the preset settings with their
// engine key, Free / Bounded / Locked, the value, max or allowed list; Save over If-Match, a stale ETag,
// a 422 on its row; the SLURM note; the phone.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, json, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const COMPUTE = { name: "embl", label: "HPC cluster", executor: "slurm", slurm: { account: "demo-lab" }, local: null, software: ["apptainer"], apptainer_args: "", builtin: false, usable: true, unusable_reason: null, etag: '"c"' };
const CENTRAL = { mode: "central", methods: ["oidc"], providers: [{ id: "sso", label: "Institute" }] };
const me = (role: "admin" | "user") => ({ principal: { user: "ada", uid: 1, id: "usr_ada", role, groups: [] }, session: { started_at: null, expires_at: null }, paths: {} });
const rule = (key: string, label: string, engine_key: string, mode: string, more: Record<string, unknown> = {}) => ({ key, label, engine_key, mode, value: null, max: null, allowed: null, ...more });
const STORED = {
  rules: [rule("parallel-jobs", "Parallel jobs", "executor.queueSize", "locked", { value: 100 }), rule("partition", "Partition", "process.queue", "bounded", { allowed: ["standard", "bigmem"] })],
  etag: '"r-1"',
};
const ROUTE = "/api/v1/computes/embl/rules";

type Put = { body: { rules: Record<string, unknown>[] }; ifMatch: string | null };
function page({ role = "admin", stored = STORED as unknown, put }: { role?: "admin" | "user"; stored?: unknown; put?: () => Response } = {}) {
  const puts: Put[] = [];
  const layer = (_url: URL, init?: RequestInit) => {
    if (init?.method !== "PUT") return typeof stored === "function" ? stored() : json(200, stored);
    const body = JSON.parse(String(init.body));
    puts.push({ body, ifMatch: new Headers(init.headers).get("if-match") });
    return put ? put() : json(200, { ...body, etag: '"r-2"' });
  };
  serve({
    "/api/v1/version": { ...VERSION, executor: "slurm" },
    "/api/v1/auth/config": CENTRAL,
    "/api/v1/me": me(role),
    "/api/v1/computes": { items: [COMPUTE], file: { path: "~/.spectio/computes.toml", state: "ok", detail: null } },
    "/api/v1/computes/embl": COMPUTE,
    "/api/v1/execution-profiles": { items: [], file: { path: "~/.spectio/execution-profiles.toml", state: "ok", detail: null } },
    [`${ROUTE}/nextflow`]: layer,
    [`${ROUTE}/snakemake`]: layer,
  });
  return puts;
}

const table = () => screen.findByRole("table", { name: "Nextflow rules of HPC cluster" });
const rowOf = async (name: string) => (await screen.findByRole("rowheader", { name: new RegExp(`^${name}`) })).closest("tr")!;

test("only an instance admin has the Rules tab; a user's ?tab=rules shows the Overview", async () => {
  page({ role: "user" });
  app("/compute/embl?tab=rules");
  expect(await screen.findByRole("tab", { name: "Engine settings" })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true"));
  expect(screen.queryByRole("tab", { name: "Rules" })).toBeNull();
});

test("load: the six Nextflow presets with their engine keys, the stored ones in their mode, the rest Free; the SLURM note", async () => {
  page();
  app("/compute/embl");
  await userEvent.click(await screen.findByRole("tab", { name: "Rules" }));
  const t = await table();
  const keys = within(t).getAllByRole("rowheader").map((h) => h.textContent);
  expect(keys).toEqual([
    "Parallel jobsexecutor.queueSize",
    "Submit rateexecutor.submitRateLimit",
    "Partitionprocess.queue",
    "Memory per taskprocess.memory",
    "Time per taskprocess.time",
    "sbatch optionsprocess.clusterOptions",
  ]);
  const jobs = await rowOf("Parallel jobs");
  expect(within(jobs).getByRole("radio", { name: "Locked for Parallel jobs" })).toBeChecked();
  expect(within(jobs).getByRole("textbox", { name: "Value of Parallel jobs" })).toHaveValue("100");
  expect(within(await rowOf("Partition")).getByRole("textbox", { name: "Allowed values of Partition, separated by commas" })).toHaveValue("standard, bigmem");
  expect(within(await rowOf("Memory per task")).getByRole("radio", { name: "Free for Memory per task" })).toBeChecked();
  expect(screen.getByText(/SLURM QOS remains the hard limit/)).toBeInTheDocument();
});

test("Snakemake has its own keys", async () => {
  page({ stored: { rules: [], etag: '"e"' } });
  app("/compute/embl?tab=rules&engine=snakemake");
  const t = await screen.findByRole("table", { name: "Snakemake rules of HPC cluster" });
  expect(within(t).getAllByRole("rowheader").map((h) => h.querySelector(".sp-mono")?.textContent)).toEqual(["jobs", "max-jobs-per-timespan", "slurm_partition", "mem_mb", "runtime", "slurm_extra"]);
});

test("save: every row goes over If-Match, a figure as a number, a list split; an incomplete row waits with its reason", async () => {
  const puts = page();
  app("/compute/embl?tab=rules");
  const memory = await rowOf("Memory per task");
  await userEvent.click(within(memory).getByRole("radio", { name: "Bounded for Memory per task" }));
  await userEvent.click(screen.getByRole("button", { name: "Save rules" }));
  expect(within(memory).getByText("Give a maximum")).toBeInTheDocument();
  expect(puts).toHaveLength(0);
  await userEvent.type(within(memory).getByRole("textbox", { name: "Maximum of Memory per task" }), "512.GB");
  await userEvent.click(screen.getByRole("button", { name: "Save rules" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].ifMatch).toBe('"r-1"');
  expect(puts[0].body.rules).toHaveLength(6);
  expect(puts[0].body.rules[0]).toEqual(rule("parallel-jobs", "Parallel jobs", "executor.queueSize", "locked", { value: 100 }));
  expect(puts[0].body.rules[2]).toEqual(rule("partition", "Partition", "process.queue", "bounded", { allowed: ["standard", "bigmem"] }));
  expect(puts[0].body.rules[3]).toEqual(rule("memory", "Memory per task", "process.memory", "bounded", { max: "512.GB" }));
  expect(puts[0].body.rules[4]).toEqual(rule("time", "Time per task", "process.time", "free"));
  expect(await screen.findByText("Saved the Nextflow rules")).toBeInTheDocument();
});

test("empty: no rule stored, every setting is Free, and the card says so", async () => {
  page({ stored: { rules: [], etag: '"e"' } });
  app("/compute/embl?tab=rules");
  expect(await screen.findByText("No rule yet: every setting is free.")).toBeInTheDocument();
  expect(within(await rowOf("Parallel jobs")).getByRole("radio", { name: "Free for Parallel jobs" })).toBeChecked();
});

test("a read that fails has Retry", async () => {
  let fail = true;
  page({ stored: () => (fail ? json(500, { title: "Boom", detail: "boom" }) : json(200, STORED)) });
  app("/compute/embl?tab=rules");
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("The Nextflow rules could not be read. boom");
  fail = false;
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  expect(await table()).toBeInTheDocument();
});

test("a stale ETag (409) says someone changed it, with Reload", async () => {
  page({ put: () => json(409, { type: "/problems/conflict", title: "Conflict", detail: "changed" }) });
  app("/compute/embl?tab=rules");
  await userEvent.click(within(await rowOf("Time per task")).getByRole("radio", { name: "Locked for Time per task" }));
  await userEvent.type(screen.getByRole("textbox", { name: "Value of Time per task" }), "7d");
  await userEvent.click(screen.getByRole("button", { name: "Save rules" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Someone changed this; reload.");
  expect(within(alert).getByRole("button", { name: "Reload" })).toBeInTheDocument();
});

test("a 422 lands on its row's field", async () => {
  page({ put: () => json(422, { type: "/problems/validation-failed", title: "Validation failed", errors: [{ field: "rules.2.allowed.0", message: "an allowed value is 1 to 64 characters" }] }) });
  app("/compute/embl?tab=rules");
  const partition = await rowOf("Partition");
  await userEvent.type(within(partition).getByRole("textbox", { name: /Allowed values of Partition/ }), ", x");
  await userEvent.click(screen.getByRole("button", { name: "Save rules" }));
  expect(await within(partition).findByText("an allowed value is 1 to 64 characters")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});

test("phone (390): every row still names its setting and its controls", async () => {
  viewport(390);
  page();
  app("/compute/embl?tab=rules");
  const jobs = await rowOf("Parallel jobs");
  expect(within(jobs).getByRole("radio", { name: "Locked for Parallel jobs" })).toBeChecked();
  expect(within(jobs).getByRole("textbox", { name: "Value of Parallel jobs" })).toBeInTheDocument();
});
