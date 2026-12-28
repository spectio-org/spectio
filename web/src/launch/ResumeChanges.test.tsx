// Resume with changes (next-wave T4): /launch?resume=<run> opens the wizard prefilled from the
// failed run, Review says which changes keep the cache, and Resume posts `:relaunch` with the
// changed parameters and resources only.
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, json, run, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const INSPECTED = {
  location: "/shared/demo-lab/pipelines/rnaseq",
  revision: null,
  engine: "nextflow",
  engine_files: ["main.nf"],
  main_scripts: ["main.nf"],
  name: "rnaseq",
  version: "3.27.0",
  engine_version: "26.10.4",
  engine_versions: { nextflow: "26.10.4" },
  engine_requirement: "!>=25.10.4",
  schema: { type: "object", properties: { input: { type: "string" }, depth: { type: "integer", default: 3 } } },
  schema_source: "nextflow_schema.json",
  profiles: [],
};
const TEMPLATE = {
  workflow: { location: "/shared/demo-lab/pipelines/rnaseq", revision: null, engine: "nextflow" },
  profiles: [],
  params: { input: "a.csv", depth: 3 },
  non_default: ["input"],
  code_loading: [],
  default_resources: null,
};

const go = async (step: string) => {
  await screen.findByRole("button", { name: `${step === "Review & launch" ? "Open" : "Edit"} ${step}` });
  if (!screen.queryByRole("group", { name: step })) await userEvent.click(screen.getByRole("button", { name: `${step === "Review & launch" ? "Open" : "Edit"} ${step}` }));
};

test("Resume with changes: prefilled from the run, Review names what the cache keeps, Resume sends the changes only", async () => {
  const posted: { url: string; body: Record<string, unknown> }[] = [];
  const mock = serve({
    [`${URL_}:launch-template`]: TEMPLATE,
    [`${URL_}:relaunch`]: (url: URL, init?: RequestInit) => (posted.push({ url: url.pathname, body: JSON.parse(String(init?.body)) }), json(201, { ...DETAIL, ...run({ id: "run_child" }) })),
    [URL_]: { ...DETAIL, ...run({ state: "failed", name: "wgs-cohort-12" }) },
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
  });
  app(`/launch?resume=${ID}`);
  expect(await screen.findByText(/^Resuming wgs-cohort-12 \(7T9V1W\) with changes/)).toBeInTheDocument();
  await go("Parameters");
  const depth = screen.getByRole("textbox", { name: "depth (optional)" });
  await userEvent.clear(depth);
  await userEvent.type(depth, "5");
  await go("Review & launch");
  const cache = screen.getByRole("table", { name: "Changes and the cache" });
  expect(within(cache).getByRole("rowheader", { name: "Changed parameter depth" })).toBeInTheDocument();
  expect(cache).toHaveTextContent("Partly rerun");
  await userEvent.click(screen.getByRole("button", { name: "Resume" }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].body).toEqual({ mode: "resume", params_patch: { depth: 5 } });
  expect(mock.mock.calls.some(([u, i]) => String(u).endsWith("/api/v1/runs") && i?.method === "POST")).toBe(false);
});
