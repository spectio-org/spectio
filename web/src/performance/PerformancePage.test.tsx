// The Performance page (ui-spec §4.12): the across-runs routes of api §5.5.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, fetched, json, serve, stubStream, viewport } from "../testing";
import { performanceSearch, periodOf, queued } from "./across";
import { attemptsCsv } from "./cards";
import { ApiError, type PerfAttempt } from "../api";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const GIB = 1024 ** 3;
const RUN = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";

const stats = (median: number) => ({ n: 4, min: median / 2, q1: median * 0.8, median, q3: median * 1.1, max: median * 1.5, mean: median, min_task: { task_id: "tsk_lo", tag: "S01", run_id: RUN }, max_task: { task_id: "tsk_hi", tag: "S02", run_id: RUN } });
const VALUES: Record<string, number> = { peak_rss_bytes: 2 * GIB, mem_eff: 0.06, cpu_eff: 0.4, cpu_percent: 200 };

function summary(url: URL) {
  const by = url.searchParams.get("group_by")!;
  const wanted = url.searchParams.get("metrics")!.split(",");
  const group = (key: Record<string, string>, order: number | null) => ({
    key,
    runs: 2,
    n: 4,
    pipeline_order: order,
    sources: { trace: 4 },
    stats: Object.fromEntries(wanted.map((m) => [m, VALUES[m] === undefined ? null : stats(VALUES[m])])),
  });
  const groups =
    by === "partition"
      ? [group({ partition: "batch" }, null)]
      : by === "process"
        ? [group({ process_or_rule: "NF:STAR" }, 1), group({ process_or_rule: "NF:FASTQC" }, 0)]
        : [group({ process_or_rule: "NF:STAR", period_start: "2026-12-02T00:00:00+01:00" }, 1), group({ process_or_rule: "NF:STAR", period_start: "2026-12-01T00:00:00+01:00" }, 1)];
  return json(200, { totals: { jobs: 8, runs: 2 }, groups, truncated: false, scanned: 8 });
}

const attempt = (id: string, over: Partial<PerfAttempt> = {}) =>
  ({ attempt_id: id, run_id: RUN, run_name: "weekly", task_id: `tsk_${id}`, attempt: 1, tag: id, process_or_rule: "NF:STAR", pipeline: "p", pipeline_version: "1", environment: "another environment", state: "succeeded", ended_at: "2026-12-02T10:00:00", partition: "batch", source: "trace", cpus: 4, mem_bytes: 8 * GIB, time_limit_s: 3600, cpu_percent: null, cpu_eff: null, peak_rss_bytes: GIB, peak_vmem_bytes: null, mem_eff: 0.1, realtime_s: 60, time_eff: null, wait_s: null, rchar_bytes: null, wchar_bytes: null, read_bytes: null, write_bytes: null, ...over }) as PerfAttempt;

const FACETS = { pipeline: [{ value: "nf-core/demo", n: 8 }], pipeline_version: [], process_or_rule: [{ value: "NF:STAR", n: 4 }], partition: [{ value: "batch", n: 8 }], environment: [{ name: "another environment", n: 8 }], engine: [{ value: "nextflow", n: 8 }], truncated: false };

function served(over: Record<string, unknown> = {}) {
  return serve({
    "/api/v1/performance:summary": summary,
    "/api/v1/performance/attempts": (url: URL) => (url.searchParams.get("cursor") ? json(200, { items: [attempt("b")], next: null }) : json(200, { items: [attempt("a")], next: "c1" })),
    "/api/v1/performance/facets": FACETS,
    ...over,
  });
}

const perf = (mock: ReturnType<typeof serve>) => fetched(mock).filter((u) => u.includes("/performance"));

test("the requests go one after another, with the zone, the range and no user", async () => {
  let open = 0;
  let most = 0;
  const slow = (answer: (url: URL) => Response) => async (url: URL) => {
    most = Math.max(most, ++open);
    await new Promise((done) => setTimeout(done, 5));
    open--;
    return answer(url);
  };
  const mock = served({
    "/api/v1/performance:summary": slow(summary),
    "/api/v1/performance/attempts": slow(() => json(200, { items: [attempt("a")], next: null })),
    "/api/v1/performance/facets": slow(() => json(200, FACETS)),
  });
  app("/performance");
  expect(await screen.findByText("8 jobs in 2 runs")).toBeInTheDocument();
  await waitFor(() => expect(perf(mock)).toHaveLength(5));
  await screen.findByRole("table", { name: "Jobs" });
  expect(most).toBe(1);
  const urls = perf(mock);
  expect(urls[0]).toBe("/api/v1/performance/facets?range=30d");
  expect(urls[1]).toContain("group_by=process&metrics=peak_rss_bytes&tz=");
  expect(urls[2]).toContain("group_by=process,day");
  expect(urls[3]).toContain("group_by=partition&metrics=cpu_eff,mem_eff");
  expect(urls[4]).toBe("/api/v1/performance/attempts?range=30d&sort=-ended_at&limit=200");
  expect(urls.join()).not.toContain("user=");
});

test("the filters go to the URL; a sort starts again from the first page", async () => {
  const mock = served();
  const router = app("/performance");
  await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Download CSV of 2 rows" })).toBeInTheDocument());
  await userEvent.click(screen.getByRole("button", { name: "Memory efficiency: sort, lowest first" }));
  await screen.findByRole("button", { name: "Download CSV of 1 rows" });
  expect(router.state.location.search).toMatchObject({ sort: "mem_eff" });
  expect(perf(mock).filter((u) => u.includes("sort=mem_eff"))).toEqual(["/api/v1/performance/attempts?range=30d&sort=mem_eff&limit=200"]);
  await userEvent.selectOptions(screen.getByRole("combobox", { name: "Pipeline" }), "nf-core/demo");
  await userEvent.click(screen.getByRole("radio", { name: "7 days" }));
  await waitFor(() => expect(perf(mock).some((u) => u.includes("range=7d&pipeline=nf-core/demo") && u.includes("group_by=partition"))).toBe(true));
});

test("a box picked in the table sets the process filter; a job links to its run", async () => {
  served();
  const router = app("/performance?view=table");
  const table = await screen.findByRole("table", { name: /per process or rule|Peak memory per/ });
  await userEvent.click(within(table).getByRole("button", { name: "Filter on NF:STAR" }));
  expect(router.state.location.search).toMatchObject({ process: ["NF:STAR"] });
  const link = await screen.findByRole("link", { name: "Open job NF:STAR a of weekly" });
  expect(link.getAttribute("href")).toContain(`/runs/${RUN}?tab=tasks&t=tsk_a`);
});

test("too wide keeps the filters and asks to narrow them", async () => {
  served({ "/api/v1/performance:summary": () => json(422, { type: "/problems/range-too-wide", title: "Range too wide" }) });
  app("/performance");
  expect(await screen.findByRole("alert")).toHaveTextContent("Too many jobs in this range: narrow the dates or pick a process or rule.");
  expect(screen.getByRole("combobox", { name: "Pipeline" })).toBeInTheDocument();
});

test("no job in the range offers to widen it", async () => {
  served({ "/api/v1/performance:summary": () => json(200, { totals: { jobs: 0, runs: 0 }, groups: [], truncated: false, scanned: 0 }) });
  const router = app("/performance?range=7d");
  await userEvent.click(await screen.findByRole("button", { name: "Last 90 days" }));
  expect(router.state.location.search).toMatchObject({ range: "90d" });
});

test("a 429 is waited out a bounded number of times", async () => {
  let asked = 0;
  const busy = () => Promise.reject(new ApiError(429, "busy", [], null, "rate-limited", 0));
  const waits: number[] = [];
  await expect(queued(() => (asked++, busy()), () => false, (s) => waits.push(s))).rejects.toThrow("busy");
  expect([asked, waits.length]).toEqual([4, 3]);
});

test("on the phone the filters are a sheet with Apply, and a job's card is folded", async () => {
  viewport(390);
  const mock = served();
  const router = app("/performance");
  await userEvent.click(await screen.findByRole("button", { name: "Filters" }));
  const sheet = await screen.findByRole("dialog", { name: "Filters" });
  await userEvent.click(within(sheet).getByRole("radio", { name: "7 days" }));
  expect(router.state.location.search).not.toHaveProperty("range");
  await userEvent.click(within(sheet).getByRole("button", { name: "Apply" }));
  expect(router.state.location.search).toMatchObject({ range: "7d" });
  const jobs = await screen.findByRole("list", { name: "Jobs" });
  expect(within(jobs).queryByText("Requested")).toBeNull();
  await userEvent.click(within(jobs).getByRole("button", { name: "All measures of NF:STAR a of weekly" }));
  expect(within(jobs).getByText("Requested")).toBeInTheDocument();
  expect(perf(mock).some((u) => u.includes("limit=20"))).toBe(true);
});

test("the URL keeps only what the routes take; hours up to two days, weeks past sixty", () => {
  expect(performanceSearch({ range: "1y", group_by: "x", process: "a", sort: "-run_id", since: "2026-01-01T00:00:00Z" })).toEqual({ process: ["a"] });
  expect(periodOf({ range: "24h" })).toBe("hour");
  expect(periodOf({ range: "90d" })).toBe("week");
  expect(periodOf({ since: "2026-01-01T00:00:00Z", until: "2026-01-10T00:00:00Z" })).toBe("day");
});

test("the jobs' CSV leaves a missing measure empty", () => {
  expect(attemptsCsv([attempt("=x", { cpu_eff: null })]).split("\n")[1]).toContain(",'=x,1,batch,another environment,p,1,succeeded,trace,4,");
});
