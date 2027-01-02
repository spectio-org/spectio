// The run header's progress (board Proposal-Summary-A) and what sits at the bottom of a run's tabs.
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, run, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;

function served(state: "running" | "succeeded") {
  const done = state === "succeeded";
  return serve({
    [`${URL_}/processes`]: { items: [] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [], next: null },
    [`${URL_}/logs`]: () => new Response("INFO started\nWARN slow\n"),
    [URL_]: {
      ...DETAIL,
      ...run({
        state,
        ...(done ? { ended_at: "2026-10-31T09:00:00+00:00" } : {}),
        task_counts: done ? { succeeded: 32 } : { succeeded: 24, running: 3, pending: 5 },
        summary: { tasks: { done: done ? 32 : 24, total: 32, failed: 0, cached: 0 }, last_failure: null, stage_mode: "quarters" },
      }),
      params: {},
    },
  });
}
const header = async () => (await screen.findByRole("heading", { level: 1 })).closest("header")!;

test("the progress bar is there only while it says something; each fact once, and no key figures", async () => {
  served("running");
  app(`/runs/${ID}`);
  const live = await header();
  expect(live.querySelector(".sp-segbar")).not.toBeNull();
  expect(within(live).getByText("24 / 32 tasks")).toBeInTheDocument();
  expect(screen.queryByRole("list", { name: /Key figures|Stages/ })).toBeNull();
  cleanup();
  served("succeeded");
  app(`/runs/${ID}`);
  const ended = await header();
  expect(ended.querySelector(".sp-segbar")).toBeNull();
  expect(ended.textContent).toContain("32 tasks in ");
  expect(screen.queryByRole("list", { name: "Tasks by state" })).toBeNull();
});

test("no log dock sits at the bottom of any tab, active run or ended; the Logs tab keeps its viewer", async () => {
  served("running");
  app(`/runs/${ID}?tab=tasks`);
  await screen.findByRole("region", { name: "Tasks" });
  expect(screen.queryByRole("region", { name: "Run log" })).toBeNull();
  cleanup();
  served("succeeded");
  app(`/runs/${ID}?tab=summary`);
  await screen.findByRole("region", { name: "Facts" });
  expect(screen.queryByRole("region", { name: "Run log" })).toBeNull();
  cleanup();
  served("running");
  app(`/runs/${ID}?tab=logs`);
  expect(await screen.findByRole("region", { name: "Logs" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Run log" })).toBeNull();
});
