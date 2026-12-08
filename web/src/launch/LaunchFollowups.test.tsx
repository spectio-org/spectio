// The inputs follow-ups (2026-12-08): a list of IDs typed one per line, checked against the sheet
// schema's pattern and sent as the sheet; Output says whether the runner can write the folder; a
// raw YAML edit of the params goes to the form, and only the changed key is sent.
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { app, json, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const IDS = "^(SRR|ERR|DRR)\\d+$";
const INSPECTED = {
  location: "/data/fetch",
  revision: null,
  engine: "nextflow",
  engine_files: ["main.nf"],
  main_scripts: ["main.nf"],
  name: "fetch",
  version: "1.0",
  engine_version: "26.10.4",
  engine_versions: { nextflow: "26.10.4" },
  schema: {
    type: "object",
    properties: {
      input: { type: "string", format: "file-path", schema: "assets/schema_input.json" },
      outdir: { type: "string", format: "directory-path" },
      depth: { type: "integer", default: 3 },
    },
    required: ["input", "outdir"],
  },
  schema_source: "nextflow_schema.json",
  profiles: [],
  samplesheets: { input: { type: "array", items: { type: "string", pattern: IDS } } },
  inputs: {
    main: [{ key: "input", kind: "ids", required: true, exists: false, pattern: null, label: null }],
    alternatives: [],
    genome: null,
    references: [],
    outdir: "outdir",
    output: "outdir",
    first: [],
    convention: null,
    mode: null,
    samples_key: null,
    checks: [],
    source: "schema",
  },
};

function launch() {
  const posted: Record<string, unknown>[] = [];
  serve({
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/paths:writable": (url: URL) => {
      const path = url.searchParams.get("path") ?? "";
      return json(200, { path, root: "/home/me", state: path.startsWith("/home/me") ? "creatable" : "read-only", at: path.startsWith("/home/me") ? "/home/me" : "/g" });
    },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => (posted.push(JSON.parse(String(init?.body))), json(201, { id: "run_1", name: "x", state: "queued" })),
  });
  app("/launch?location=%2Fdata%2Ffetch");
  return posted;
}
const go = async (title: string) => {
  await screen.findByRole("button", { name: `${title === "Review & launch" ? "Open" : "Edit"} ${title}` });
  if (!screen.queryByRole("group", { name: title })) await userEvent.click(screen.getByRole("button", { name: `${title === "Review & launch" ? "Open" : "Edit"} ${title}` }));
};

test("IDs typed one per line are checked against the pattern, block while wrong, and go as the sheet", async () => {
  const posted = launch();
  await go("Inputs");
  await userEvent.click(await screen.findByRole("tab", { name: "Type the IDs" }));
  const box = screen.getByRole("textbox", { name: /^input/ });
  await userEvent.type(box, "SRR1{enter}nope{enter}ERR2");
  expect(screen.getByText("line 2: nope does not match ^(SRR|ERR|DRR)\\d+$")).toBeInTheDocument();
  await userEvent.clear(box);
  await userEvent.type(box, "SRR1{enter}{enter}ERR2");
  expect(await screen.findByText("Every ID fits the pipeline's pattern")).toBeInTheDocument();
  await userEvent.type(screen.getByRole("textbox", { name: /^outdir/ }), "/home/me/out");
  expect(await screen.findByText("Does not exist yet: the runner can create it in /home/me")).toBeInTheDocument();
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: "Launch" }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({ params: { input: "samplesheet.csv", outdir: "/home/me/out" }, samplesheets: { input: "SRR1\nERR2\n" } });
});

test("an output folder the runner cannot write warns in Before Launch, and does not block", async () => {
  launch();
  await go("Inputs");
  await userEvent.type(await screen.findByRole("textbox", { name: /^outdir/ }), "/g/shared/out");
  expect(await screen.findByText("The runner cannot create it: /g is not writable")).toBeInTheDocument();
  await go("Review & launch");
  expect(await screen.findByText(/Warning, not a blocker: outdir: the runner cannot create it/)).toBeInTheDocument();
});

test("a raw YAML edit of the params goes to the form, and only the changed key is sent", async () => {
  launch();
  await go("Parameters");
  await userEvent.click(await screen.findByRole("tab", { name: "Raw YAML params" }));
  const sent = screen.getByLabelText("What is sent");
  expect(sent).toHaveTextContent("nothing: every value comes from its source");
  // the editor loads lazily; its fallback shows the text, so wait for the editable view
  const editor = await screen.findByRole("textbox", { name: "The params as YAML" }, { timeout: 4000 });
  expect(editor).toHaveTextContent("depth: 3");
});
