// Config layers at Launch › Where & resources (contract launch:config-preview; board
// Proposal-ConfigSimple frames a, b, d, e, f): the result first, the detail, the Files view with this
// run's editor, a blocked launch, the resource helper; and no change at all on a server without them.
import { EditorView } from "@codemirror/view";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { configPreview, configRules, formatText, lintText } from "../../demo/config";
import { VERSION, app, json, pathField, serve, stubStream } from "../../testing";

// Each test walks the wizard step by step (userEvent, 2 to 3 s alone); with the suite running in parallel they pass 5 s without being wrong.
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => {
  stubStream();
  window.localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

const INSPECTED = {
  location: "/data/rnaseq",
  revision: null,
  engine: "nextflow",
  engine_files: ["main.nf"],
  main_scripts: ["main.nf"],
  name: "rnaseq",
  version: "3.14.0",
  engine_version: "26.10.4",
  engine_versions: { nextflow: "26.10.4", snakemake: "9.27.1" },
  schema: { type: "object", properties: { depth: { type: "integer", default: 3 } } },
  schema_source: "nextflow_schema.json",
  profiles: ["singularity"],
};
const COMPUTES = {
  items: [{ name: "embl", label: "EMBL cluster", executor: "slurm", slurm: { account: "demo-lab" }, local: null, software: ["apptainer"], apptainer_args: "", builtin: false, usable: true, unusable_reason: null, etag: '"c"' }],
  file: { path: "~/.spectio/computes.toml", state: "ok", detail: null },
};
const NOTHING = { partition: null, constraint: null, gres: null, time_min: null, mem_mib: null, cpus: null };
const PROFILES = {
  items: [{ name: "standard", label: "Standard", compute: "embl", resources: NOTHING, software: ["apptainer"], engine_profiles: { nextflow: null, snakemake: null }, builtin: false, etag: '"p"' }],
  default: "standard",
  file: { path: "~/.spectio/execution-profiles.toml", state: "ok", detail: null },
};

/** Launch on a server whose preview answers with the demo's fixtures (or `preview`); returns what was posted. */
function launchWith(preview?: (url: URL, init?: RequestInit) => Response) {
  const asked: Record<string, unknown>[] = [];
  const posted: Record<string, unknown>[] = [];
  serve({
    "/api/v1/version": { ...VERSION, executor: "slurm" },
    "/api/v1/execution-profiles": PROFILES,
    "/api/v1/computes/embl/rules/nextflow": configRules("nextflow"),
    "/api/v1/computes": COMPUTES,
    "/api/v1/workflows:inspect": INSPECTED,
    "/api/v1/launch:config-preview": (url: URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      asked.push(body);
      return preview ? preview(url, init) : json(200, configPreview(body, "EMBL cluster"));
    },
    "/api/v1/config:format": (_url: URL, init?: RequestInit) => {
      const { engine, text } = JSON.parse(String(init?.body));
      return json(200, formatText(engine, text));
    },
    "/api/v1/config:lint": (_url: URL, init?: RequestInit) => json(200, lintText(JSON.parse(String(init?.body)).text)),
    "/api/v1/runs?": { items: [], next: null },
    "/api/v1/runs": (_url: URL, init?: RequestInit) => {
      posted.push(JSON.parse(String(init?.body)));
      return json(201, { id: "run_1", name: "x", state: "queued" });
    },
  });
  app("/launch/where");
  return { asked, posted };
}

const go = async (title: string) => {
  if (!screen.queryByRole("group", { name: title })) await userEvent.click(screen.getByRole("button", { name: `${title === "Review & launch" ? "Open" : "Edit"} ${title}` }));
};
async function load() {
  await screen.findByRole("button", { name: "Edit Pipeline" });
  await go("Pipeline");
  fireEvent.change(await pathField(), { target: { value: "/data/rnaseq" } });
  await userEvent.click(screen.getByRole("button", { name: "Load" }));
  await screen.findByText(/· form (from|inferred)/);
  await go("Where & resources");
}
const config = () => screen.findByRole("region", { name: "Config" });
/** This run's editor (CodeMirror, loaded on first use): its text box, its text, a text typed over it. */
const runEditor = (card: HTMLElement) => within(card).findByRole("textbox", { name: "This run's config, 3-this-run.config" });
const textOf = (editor: HTMLElement) => EditorView.findFromDOM(editor)!.state.doc.toString();
function typeOver(editor: HTMLElement, text: string) {
  const view = EditorView.findFromDOM(editor)!;
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
}

test("a server without config layers (404): the Where step is as before, Run resources and the extra config file", async () => {
  const { asked } = launchWith(() => json(404, { title: "Not found" }));
  await load();
  await waitFor(() => expect(asked).toHaveLength(1));
  const where = screen.getByRole("region", { name: "Where it runs" });
  expect(within(where).getByRole("button", { name: /^Run resources/ })).toBeInTheDocument();
  expect(within(where).getByRole("button", { name: /^Extra config file/ })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Config" })).toBeNull();
});

test("(a) the result first: each line's level and lock, Checked, the conflict; Run resources give way", async () => {
  const { asked } = launchWith();
  await load();
  const card = await config();
  expect(asked[0]).toMatchObject({ execution_profile: "standard", pipeline: "/data/rnaseq", engine: "nextflow", run_settings: null, config_text: null });
  expect(within(card).getByText("Checked")).toBeInTheDocument();
  const line = within(card).getByText("Parallel jobs").closest("div")!;
  expect(line).toHaveTextContent("100");
  expect(within(line).getByRole("img", { name: "Parallel jobs: locked by your cluster admin" })).toBeInTheDocument();
  expect(within(line).getByText("Cluster")).toBeInTheDocument();
  expect(within(card).getByText("1 line of Run settings is replaced by the cluster: submit rate is locked at 10/s.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /^Run resources/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Extra config file/ })).toBeNull();

  // (b) the detail, folded per level, and back
  await userEvent.click(within(card).getByRole("button", { name: "See the detail" }));
  expect(within(card).getByRole("heading", { name: "The detail" })).toHaveFocus();
  expect(within(card).getAllByRole("region").map((r) => r.getAttribute("aria-label"))).toEqual(["This run", "Pipeline", "Cluster"]);
  const show = within(card).getByRole("button", { name: "Show the text of Pipeline" });
  await userEvent.click(show);
  // read-only: highlighted statically, no editor mounted
  const text = await within(card).findByLabelText("2-run-settings.config, read-only");
  expect(text.tagName).toBe("PRE");
  expect(text).toHaveTextContent("withName:'STAR_ALIGN'");
  expect(text.querySelector(".sp-tok-string")).toHaveTextContent("'STAR_ALIGN'");
  expect(within(card).getByRole("group", { name: "The command Spectio runs" })).toHaveTextContent("nextflow run nf-core/rnaseq");
  await userEvent.click(within(card).getByRole("button", { name: "Summary" }));
  expect(within(card).getByText("What the engine will use")).toBeInTheDocument();
});

test("(f) Files is remembered; this run's editor saves, the preview is asked again, and Launch sends the text", async () => {
  const { asked, posted } = launchWith();
  await load();
  const card = await config();
  // UX-19: the promise about files is said where the files are
  expect(within(card).queryByText(/Spectio never edits a file it does not own/)).not.toBeInTheDocument();
  await userEvent.click(within(card).getByRole("tab", { name: "Files" }));
  expect(within(card).getByRole("tab", { name: "Files" })).toHaveAttribute("aria-selected", "true");
  expect(window.localStorage.getItem("spectio-config-view")).toBe("files");
  const files = within(within(card).getByRole("list", { name: "Files for Nextflow, strongest on top" }).parentElement!).getAllByRole("listitem");
  expect(files[0]).toHaveTextContent("admin rules");
  expect(files[0]).toHaveTextContent("Read-only");
  expect(files[1]).toHaveTextContent("3-this-run.config");
  expect(files[1]).toHaveTextContent("Editable");
  expect(within(card).getByText(/Spectio never edits a file it does not own/)).toBeInTheDocument();

  const editor = await runEditor(card);
  // a typo is linted 400 ms after the edit: an underline and a line link
  typeOver(editor, "process { withName:'FASTQC' { memroy = 2.GB } }\n");
  const problems = await within(card).findByRole("list", { name: "Problems in This run's config, 3-this-run.config" }, { timeout: 3000 });
  expect(problems).toHaveTextContent("Line 1Unrecognized config option 'memroy'");
  expect(within(card).getByText("1 error")).toBeInTheDocument();
  // Format re-indents; with no error left, the text is replaced
  typeOver(editor, "process { withName:'FASTQC' { cpus = 2 } }\n");
  await userEvent.click(within(card).getByRole("button", { name: "Format" }));
  await waitFor(() => expect(textOf(editor)).toBe("process {\n    withName:'FASTQC' {\n        cpus = 2\n    }\n}\n"));
  expect(within(card).getByText("Valid")).toBeInTheDocument();
  await userEvent.click(within(card).getByRole("button", { name: "Save" }));
  const formatted = "process {\n    withName:'FASTQC' {\n        cpus = 2\n    }\n}\n";
  await waitFor(() => expect(asked.at(-1)?.config_text).toBe(formatted));
  await go("Review & launch");
  await userEvent.click(screen.getByRole("button", { name: /^Launch/ }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0].config_text).toBe(formatted);
  expect(posted[0]).not.toHaveProperty("default_resources");
});

test("(d) a rule broken: the banner quotes it, the line is struck, Next and Launch wait with the reason in view", async () => {
  launchWith();
  await load();
  const card = await config();
  await userEvent.click(within(card).getByRole("button", { name: "Change for this run" }));
  const editor = await runEditor(card);
  await waitFor(() => expect(editor).toHaveFocus());
  typeOver(editor, "process { queue = 'gpu' }\n");
  await userEvent.click(within(card).getByRole("button", { name: "Save" }));
  const banner = await within(card).findByRole("alert");
  expect(banner).toHaveTextContent("Launch blocked. Your text asks for partition gpu, which EMBL cluster does not allow.");
  expect(banner).toHaveTextContent("Allowed: htc-el8 or bigmem.");
  expect(within(card).getByRole("group", { name: "The line that breaks the rule" })).toHaveTextContent("not allowed");
  const next = screen.getByRole("button", { name: /^Next: review/ });
  expect(next).toHaveAttribute("aria-disabled", "true");
  expect(document.getElementById("launch-step-reason")).toHaveTextContent("Launch blocked: Your text asks for partition gpu");
  await userEvent.click(within(banner).getByRole("button", { name: "Show the line" }));
  expect(within(card).getByRole("tab", { name: "Files" })).toHaveAttribute("aria-selected", "true");
  expect(within(card).getByRole("button", { name: /^3-this-run\.config/ })).toHaveAttribute("aria-current", "true");
});

test("(e) the resource helper: only allowed values, locked ones greyed, a preview, one line inserted, focus back", async () => {
  launchWith();
  await load();
  const card = await config();
  await userEvent.click(within(card).getByRole("tab", { name: "Files" }));
  const opener = within(card).getByRole("button", { name: "Change a resource" });
  await userEvent.click(opener);
  const dialog = await screen.findByRole("dialog", { name: "Change a resource" });
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(within(dialog).getByRole("textbox", { name: "Process name" })).toHaveValue("STAR_ALIGN");
  await waitFor(() => expect(within(dialog).getByRole("radio", { name: /Submit rate/ })).toBeDisabled());
  expect(within(dialog).getByRole("radio", { name: /Account/ })).toBeDisabled();
  expect(within(dialog).getByRole("radio", { name: /Memory/ })).toBeChecked();
  const value = within(dialog).getByRole("textbox", { name: "Memory, GB" });
  fireEvent.change(value, { target: { value: "600" } });
  expect(within(dialog).getByText("At most 512 GB")).toBeInTheDocument();
  expect(within(dialog).getByRole("button", { name: "Insert into the text" })).toBeDisabled();
  fireEvent.change(value, { target: { value: "90" } });
  expect(within(dialog).getByRole("group", { name: "The line that will be written" })).toHaveTextContent("process { withName:'STAR_ALIGN' { memory = 90.GB } }");
  await userEvent.click(within(dialog).getByRole("button", { name: "Insert into the text" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(textOf(await runEditor(card))).toBe("process { withName:'STAR_ALIGN' { memory = 90.GB } }\n");
  await waitFor(() => expect(opener).toHaveFocus());
});

test("config.css writes no raw px for spacing, radius or font size, and no raw colour", async () => {
  const { readFileSync } = await import("node:fs");
  const { rawPx } = await import("../../rawPx");
  const css = readFileSync("src/launch/config/config.css", "utf8");
  // the 4 px rail of §3.1 beside a level's padding, and the phone's 44 px hit area (§4.11)
  expect(rawPx(css, ["+ 4px)", "min-height: 44px"])).toEqual([]);
  expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/#[0-9A-Fa-f]{3,8}\b|rgba?\(/);
});
