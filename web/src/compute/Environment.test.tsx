// Environments on the Compute screens (ui-spec §4.8.2; board Proposal-Environments-A): the idle nodes,
// a compute's partitions, disk and last week, and with several users the caller's runner.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, fetched, json, serve, stubStream, viewport } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const compute = (name: string, over: Record<string, unknown> = {}) => ({
  name, label: null, executor: "slurm", slurm: { account: "mylab" }, local: null, software: ["apptainer"],
  apptainer_args: "", builtin: false, usable: true, unusable_reason: null, etag: `"${name}"`, ...over,
});
const profile = (name: string, partition: string | null, on = "cluster") => ({
  name, label: null, compute: on, resources: { partition, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: null },
  software: [], engine_profiles: { nextflow: null, snakemake: null }, builtin: false, etag: `"${name}"`,
});
const group = (nodes: number, idle: number, over: Record<string, unknown> = {}) => ({ nodes, idle, cpus: 64, mem_mib: 512000, features: [], gpus: [], ...over });
const part = (name: string, over: Record<string, unknown> = {}) => ({ name, default: false, allowed: true, max_time_min: 10080, groups: [group(10, 4)], ...over });
const FACTS = {
  scheduler: "slurm",
  fetched_at: new Date(Date.now() - 4 * 60_000).toISOString(),
  accounts: ["mylab"],
  partitions: [
    part("long"),
    part("standard", { default: true, groups: [group(60, 20), group(1, 1)] }),
    part("gpu", { allowed: false, max_time_min: null, groups: [group(12, 0, { gpus: [{ type: "A100", count: 4 }] })] }),
    part("other"),
  ],
};
const COMPUTES = [compute("cluster"), compute("box", { executor: "local", slurm: null, local: { cpus: 8, mem_mib: null } })];
const PROFILES = [profile("small", null), profile("large", "long"), profile("train", "gpu"), profile("here", null, "box")];
const SUMMARY = { totals: { jobs: 1284, runs: 11 }, groups: [{ key: { partition: "standard" }, runs: 11, n: 1000, pipeline_order: null, sources: {}, stats: {} }], truncated: false, scanned: 1284 };
const file = (name: string) => ({ path: `/home/amartin/.spectio/${name}.toml`, state: "ok", detail: null });
const API = {
  "/api/v1/version": { ...VERSION, executor: "slurm" },
  "/api/v1/computes": { items: COMPUTES, file: file("computes") },
  "/api/v1/computes/cluster": COMPUTES[0],
  "/api/v1/execution-profiles": { items: PROFILES, file: file("execution-profiles") },
  "/api/v1/cluster/facts": FACTS,
  "/api/v1/admin/health": { checks: [{ id: "runs-disk", name: "Runs directory", state: "ok", summary: "1.9 TiB free of 4.0 TiB.", action: null, checked_at: "" }] },
  "/api/v1/performance:summary": SUMMARY,
};
const card = async (name: string) => (await screen.findByRole("heading", { name })).closest("section")!;

test("the list says the idle nodes of the partitions each compute's profiles ask for", async () => {
  serve(API);
  app("/compute");
  const table = await screen.findByRole("table", { name: "Computes" });
  await waitFor(() => expect(table).toHaveTextContent("standard 21"));
  expect(table).toHaveTextContent("long 4");
  expect(table).toHaveTextContent("gpu Not for your accounts");
  expect(table).not.toHaveTextContent("other");
});

test("a compute's page: its runner, runs folder and disk, its partitions, and the last 7 days", async () => {
  const mock = serve(API);
  app("/compute/cluster");
  const details = await card("Details");
  await waitFor(() => expect(details).toHaveTextContent("Free on that disk1.9 TiB of 4.0 TiB"));
  expect(details).toHaveTextContent("Runnerlogin1 · built into this server Online");
  expect(details).toHaveTextContent("Runs folder/scratch/amartin/spectio-runs");
  const parts = await card("Partitions its profiles use");
  const table = await within(parts).findByRole("table", { name: "Partitions" });
  expect(parts).toHaveTextContent("Asked from SLURM 4 min ago");
  expect(table).toHaveTextContent("21 of 61 idle");
  expect(table).toHaveTextContent("4 × A100");
  expect(table).toHaveTextContent("7 days");
  expect(within(table).queryByText("other")).toBeNull();
  await userEvent.click(within(parts).getByRole("button", { name: "Show the other 1" }));
  expect(within(table).getByText("other")).toBeInTheDocument();
  const week = await card("Last 7 days here");
  await waitFor(() => expect(week).toHaveTextContent("Runs11Jobs1,284Busiest partitionstandard"));
  // the route's `environment` is the name a run keeps: its execution profile's
  const asked = fetched(mock).filter((u) => u.startsWith("/api/v1/performance:summary"));
  expect(asked).toHaveLength(1);
  expect(asked[0]).toContain("environment=small&environment=large&environment=train");
  expect(asked[0]).not.toContain("environment=cluster");
  expect(within(week).getByRole("link", { name: "Open in Performance" }).getAttribute("href")).toContain("/performance?range=7d&environment=");
});

test("each card fails on its own: SLURM silent, health refused, performance busy", async () => {
  serve({
    ...API,
    "/api/v1/cluster/facts": { scheduler: null, fetched_at: null, partitions: [], accounts: [] },
    "/api/v1/admin/health": () => json(403, { title: "Forbidden" }),
    "/api/v1/performance:summary": () => json(429, { title: "Too many performance queries" }),
  });
  app("/compute/cluster");
  const parts = await card("Partitions its profiles use");
  await within(parts).findByText(/SLURM gave no answer/);
  expect(within(parts).getByRole("button", { name: "Retry" })).toBeInTheDocument();
  const week = await card("Last 7 days here");
  await within(week).findByText(/not available right now/);
  expect(await card("Details")).not.toHaveTextContent("Free on that disk");
});

const CENTRAL = {
  "/api/v1/auth/config": { mode: "central", methods: ["oidc"], providers: [] },
  "/api/v1/me": { principal: { user: "ada", uid: 1, id: "usr_ada", role: "user", groups: [] }, session: {}, paths: {} },
};
const refused = (status: number, slug: string) => () => json(status, { type: `/problems/${slug}`, title: slug });
const runner = (over: Record<string, unknown> = {}) => ({ id: "rnr_1", host: "login1", version: "0.0.2", status: "connected", online: true, ...over });

test("several users: no write is offered, the cluster is the runner's, and the page says why", async () => {
  const mock = serve({ ...API, ...CENTRAL, "/api/v1/runners": { runners: [runner()] } });
  app("/compute");
  const table = await screen.findByRole("table", { name: "Computes" });
  expect(await screen.findByText(/Read from login1/)).toHaveTextContent("To change them, edit /home/amartin/.spectio/computes.toml there.");
  expect(screen.queryByRole("link", { name: "New compute" })).toBeNull();
  expect(within(table).queryByRole("button", { name: /^Actions for/ })).toBeNull();
  expect(within(table).queryByRole("link", { name: /^Edit/ })).toBeNull();
  expect(await screen.findByRole("columnheader", { name: /Idle nodes/ })).toBeInTheDocument();
  const yours = await card("Your runner");
  expect(within(yours).getByRole("status", { name: "Your runners" })).toHaveTextContent("login1Onlineversion 0.0.2");
  expect(fetched(mock).some((u) => u.includes("/admin/health"))).toBe(false);
});

test("several users: a compute says the runner's runs folder, its free space and partitions", async () => {
  serve({ ...API, ...CENTRAL, "/api/v1/runners": { runners: [runner()] }, "/api/v1/cluster/facts": { ...FACTS, runner: { id: "rnr_1", host: "login1" }, runs: { path: "/scratch/ada/runs", free_bytes: 2 * 1024 ** 4, total_bytes: 4 * 1024 ** 4 } } });
  app("/compute/cluster");
  expect(await screen.findByText("/scratch/ada/runs")).toBeInTheDocument();
  expect(screen.getByText("2.0 TiB of 4.0 TiB")).toBeInTheDocument();
  expect(await card("Partitions its profiles use")).toBeInTheDocument();
});

test("several users, no runner: the connect steps, the command and its token shown once", async () => {
  const command = "SPECTIO_RUNNER_TOKEN=sprt_secret spectio runner connect https://spectio.example.org";
  const mock = serve({
    ...CENTRAL,
    "/api/v1/computes": refused(409, "no-runner-connected"),
    "/api/v1/execution-profiles": refused(409, "no-runner-connected"),
    "/api/v1/runners": { runners: [] },
    "/api/v1/runners:register-token": () => json(201, { token: "sprt_secret", expires_at: "2026-11-17T07:55:00+00:00", command }),
  });
  const router = app("/compute");
  const steps = await card("Connect your runner");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(document.body).not.toHaveTextContent("sprt_secret");
  await userEvent.click(within(steps).getByRole("button", { name: "Get the command" }));
  const shown = await within(steps).findByText(command);
  expect(screen.getAllByText(/sprt_secret/)).toEqual([shown]);
  expect(within(steps).queryByRole("button", { name: "Get the command" })).toBeNull();
  expect(within(steps).getByRole("button", { name: "Copy the connect command" })).toBeInTheDocument();
  expect(within(steps).getByRole("status", { name: "Connect command" })).toHaveFocus();
  expect(within(steps).getByText("Waiting for the runner…")).toBeInTheDocument();
  const posts = mock.mock.calls.filter(([input]) => String(input).includes("register-token"));
  expect(posts).toHaveLength(1);
  expect(posts[0][1]?.method).toBe("POST");
  expect(mock.mock.calls.some(([input]) => String(input).includes("sprt_secret"))).toBe(false);
  expect(router.state.location.href).not.toContain("sprt_secret");
  expect(JSON.stringify(window.localStorage) + JSON.stringify(window.sessionStorage)).not.toContain("sprt_secret");
  const fold = within(steps).getByRole("button", { name: "Connect your runner" });
  await userEvent.click(fold);
  await userEvent.click(fold);
  expect(within(steps).getByText(command)).toBeInTheDocument();
});

test.each(["/compute", "/compute/cluster"])("several users, runner offline, %s: its last state and what to run", async (path) => {
  serve({
    ...CENTRAL,
    "/api/v1/computes": refused(503, "runner-offline"),
    "/api/v1/execution-profiles": refused(503, "runner-offline"),
    "/api/v1/runners": { runners: [runner({ online: false }), runner({ id: "rnr_0", host: "gone", status: "revoked" })] },
  });
  app(path);
  const yours = await card("Your runner");
  const alert = within(yours).getByRole("alert");
  expect(alert).toHaveTextContent("Your runner on login1 is offline.");
  expect(alert).toHaveTextContent("launches are refused");
  expect(alert).toHaveTextContent("spectio runner connect http");
  expect(yours).toHaveTextContent("version 0.0.2");
  expect(yours).not.toHaveTextContent("gone");
  expect(yours).not.toHaveTextContent(/wait/i);
  expect(screen.queryByText(/could not be read/)).toBeNull();
});

test("revoking a runner asks first", async () => {
  const mock = serve({ ...API, ...CENTRAL, "/api/v1/runners": { runners: [runner()] }, "/api/v1/runners/rnr_1:revoke": () => new Response(null, { status: 204 }) });
  app("/compute");
  await userEvent.click(await screen.findByRole("button", { name: "Revoke login1" }));
  const ask = await screen.findByRole("dialog", { name: "Revoke login1?" });
  expect(fetched(mock).some((u) => u.includes(":revoke"))).toBe(false);
  await userEvent.click(within(ask).getByRole("button", { name: "Revoke" }));
  await waitFor(() => expect(fetched(mock)).toContain("/api/v1/runners/rnr_1:revoke"));
});

test("a phone reads the idle nodes on the compute's tile", async () => {
  viewport(390);
  serve(API);
  app("/compute");
  const list = await screen.findByRole("list", { name: "All computes" });
  await waitFor(() => expect(list).toHaveTextContent("Idle nodes now standard 21"));
});
