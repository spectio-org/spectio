// The Graph tab's default view: stages, then the open stage's steps (ui-spec §4.14).
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, run, serve, stubStream, viewport } from "../../testing";
import { resetFeatures } from "./features";
import { DOC } from "./fixture";
import type { GraphDocument } from "./types";

beforeEach(stubStream);
beforeEach(resetFeatures);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const P = "NFCORE_DEMO:DEMO:";

/** The fixture's six steps and enough more in QC to have an overview. */
const BIG: GraphDocument = { ...DOC, nodes: [...DOC.nodes, ...Array.from({ length: 8 }, (_, i) => ({ ...DOC.nodes[0], id: `extra${i}`, name: `EXTRA_${i}`, status: "done" as const }))] };

function mocks(doc: GraphDocument = BIG) {
  return serve({
    "/api/v1/features": { features: ["graph_view"] },
    [`${URL_}/processes`]: { items: [] },
    [`${URL_}/processes/`]: { items: [] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/tasks`]: { items: [], next: null },
    [`${URL_}/graph`]: doc,
    [URL_]: { ...DETAIL, ...run(), params: { genome: "GRCh38" } },
  });
}

const stages = () => screen.findByRole("group", { name: "Stages" });
const pressed = (name: RegExp, group: HTMLElement) => within(group).getByRole("button", { name }).getAttribute("aria-pressed");

test("opens on the running stage, shows its steps, and another stage on demand", async () => {
  mocks();
  app(`/runs/${ID}?tab=graph`);
  const overview = await stages();
  expect(pressed(/^Align, Running, 2 steps/, overview)).toBe("true");
  expect(screen.getByRole("button", { name: /^BWA, process, Running, 2 of 4 jobs done/ })).toBeInTheDocument();
  await userEvent.click(within(overview).getByRole("button", { name: /^QC, / }));
  expect(screen.getByRole("button", { name: /^FASTQC, process, Done/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^BWA, process/ })).toBeNull();
});

test("choosing a step keeps ?node=, lights its direct links and opens its details", async () => {
  mocks();
  const router = app(`/runs/${ID}?tab=graph`);
  const bwa = await screen.findByRole("button", { name: /^BWA, process/ });
  await userEvent.click(bwa);
  await waitFor(() => expect(router.state.location.search).toMatchObject({ node: `${P}ALIGN:BWA` }));
  expect(bwa).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: /^TRIM, process/ })).toHaveAttribute("data-ring", "near");
  const panel = await screen.findByRole("complementary", { name: "BWA (process)" });
  expect(within(panel).queryByRole("button", { name: /^Hide/ })).toBeNull();
  await userEvent.keyboard("{Escape}");
  await waitFor(() => expect(router.state.location.search.node).toBeUndefined());
});

test("search counts the matches and Enter opens the next one in its stage", async () => {
  mocks();
  app(`/runs/${ID}?tab=graph`);
  await stages();
  const box = screen.getByRole("textbox", { name: "Search" });
  await userEvent.type(box, "fastqc");
  expect(screen.getByText("1 match")).toBeInTheDocument();
  await userEvent.type(box, "{Enter}");
  expect(screen.getByText("1 of 1")).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: /^FASTQC, process/ })).toHaveFocus());
});

test("All steps is kept in the URL and shows every stage", async () => {
  mocks();
  const router = app(`/runs/${ID}?tab=graph`);
  await stages();
  await userEvent.click(screen.getByRole("button", { name: "All steps" }));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ view: "all" }));
  expect(screen.getByRole("button", { name: /^BWA, process/ })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /^FASTQC, process/ })).toBeInTheDocument();
});

test("the List and the free map are in the More menu, and lead back", async () => {
  mocks();
  const router = app(`/runs/${ID}?tab=graph`);
  await stages();
  await userEvent.click(screen.getByRole("button", { name: "More" }));
  await userEvent.click(await screen.findByRole("menuitem", { name: "List" }));
  expect(await screen.findByRole("table", { name: "Graph as a list" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Stages" }));
  expect(await stages()).toBeInTheDocument();
  expect(router.state.location.search).toEqual({ tab: "graph" });
});

test("12 steps or fewer: no overview; no link known: one sentence says so", async () => {
  mocks({ ...DOC, edges: [] });
  app(`/runs/${ID}?tab=graph`);
  expect(await screen.findByText(/does not say how its steps are linked/)).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Stages" })).toBeNull();
  expect(screen.getByRole("button", { name: /^BWA, process/ })).toBeInTheDocument();
});

test("on the phone the stages are a list and a step opens a sheet", async () => {
  viewport(390);
  mocks();
  app(`/runs/${ID}?tab=graph`);
  await userEvent.click(await screen.findByRole("button", { name: /^BWA, process/ }));
  expect(await screen.findByRole("dialog", { name: "BWA" })).toBeInTheDocument();
});
