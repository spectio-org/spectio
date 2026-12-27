// "Can it run here?" (ui-spec §4.7): the card of the pipeline page and its one line at Launch.
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, json, serve, stubStream, viewport } from "../testing";

beforeEach(() => {
  stubStream();
  viewport(1440);
});
afterEach(() => vi.unstubAllGlobals());

const ENTRY = { name: "qc", label: null, engine: "snakemake", location: "owner/qc", revision: "v1.0.0", profile: null, params_file: null, etag: '"qc-1"' };
const REPORT = {
  schema: 1,
  engine: "snakemake",
  capabilities: { rules: 14, global_container: false, profiles: [], brand_new_key: ["a", "b"], checkpoints: 2 },
  launch_values: [{ what: "--cores N beside --jobs", why: "a rule reads workflow.cores" }],
  overlay: [{ what: "a container image", why: "no rule names an image", detail: "plot in qc.smk" }],
  unsupported: ["the pipeline needs snakemake 99.0, the engine is 9.27.1"],
  notes: ["needs pandas"],
  verdict: "unsupported",
};
const inspected = (check: unknown) => ({
  location: "owner/qc",
  revision: "v1.0.0",
  engine: "snakemake",
  engine_files: ["Snakefile"],
  main_scripts: [],
  name: "qc",
  version: "v1.0.0",
  engine_version: "9.27.1",
  engine_versions: { snakemake: "9.27.1" },
  schema: null,
  schema_source: "none",
  profiles: [],
  params_file: null,
  ...(check === undefined ? {} : { check }),
});
const answers = (inspect: unknown) => ({
  "/api/v1/catalog/qc": ENTRY,
  "/api/v1/catalog": { items: [ENTRY], file: { path: "c.toml", state: "ok", detail: null } },
  "/api/v1/runs": { items: [], next: null },
  "/api/v1/workflows:inspect": inspect,
});
const card = () => screen.findByRole("region", { name: "Can it run here?" });

test("the card: three counts, each list with its reason, and an unknown capability in words", async () => {
  serve(answers(inspected(REPORT)));
  app("/catalog/qc");
  const region = await card();
  await within(region).findByText("1 set at launch");
  expect(within(region).getByText("1 overlay")).toBeInTheDocument();
  expect(within(region).getByText("1 blocker")).toBeInTheDocument();
  expect(within(region).getByRole("list", { name: "Needs an overlay" })).toHaveTextContent("a container imageno rule names an image: plot in qc.smk");
  expect(within(region).getByRole("list", { name: "Cannot run here" })).toHaveTextContent("the pipeline needs snakemake 99.0");
  expect(region).toHaveTextContent("Snakemake capabilities");
  expect(region).toHaveTextContent("Brand new key2 · a, b");
  expect(region).toHaveTextContent("Global containerNo");
  expect(within(region).queryByRole("button", { name: /overlay/i })).toBeNull();
});

test.each([["null", null], ["absent", undefined]])("a %s report: not checked, and Check this version reads again", async (_, check) => {
  const mock = serve(answers(inspected(check)));
  app("/catalog/qc");
  const region = await card();
  await within(region).findByText("This version was not checked.");
  expect(region).toHaveTextContent("spectio check owner/qc --rev v1.0.0");
  const reads = () => mock.mock.calls.filter(([url]) => String(url).includes("workflows:inspect")).length;
  const before = reads();
  await userEvent.click(within(region).getByRole("button", { name: "Check this version" }));
  await vi.waitFor(() => expect(reads()).toBe(before + 1));
});

test("an inspect that fails is said in the card", async () => {
  serve(answers(() => json(422, { title: "x", detail: "git clone timed out" })));
  app("/catalog/qc");
  const region = await card();
  expect(await within(region).findByRole("alert")).toHaveTextContent("git clone timed out");
});

test("Launch has one line linking to the card, and stays enabled by the report", async () => {
  serve(answers(inspected(REPORT)));
  app("/launch?pipeline=qc");
  const link = await screen.findByRole("link", { name: "Can it run here? 1 blocker, 1 overlay needed" });
  expect(link).toHaveAttribute("href", "/catalog/qc#can-it-run");
  await userEvent.click(link);
  const region = await card();
  await vi.waitFor(() => expect(region.parentElement).toHaveFocus());
});
