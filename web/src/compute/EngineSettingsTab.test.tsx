// Compute › Engine settings (api §5.14 layer 1): one sub-tab per engine, a text in the CodeEditor or a
// path on the cluster with its last snapshot; Save over If-Match, a stale ETag, a 422 on its field.
import { EditorView } from "@codemirror/view";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, json, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const COMPUTE = { name: "embl", label: "EMBL cluster", executor: "slurm", slurm: { account: "demo-lab" }, local: null, software: ["apptainer"], apptainer_args: "", builtin: false, usable: true, unusable_reason: null, etag: '"c"' };
const NONE = { items: [], file: { path: "~/.spectio/execution-profiles.toml", state: "ok", detail: null } };
const TEXT = { mode: "text", text: "process {\n    queue = 'htc-el8'\n}\n", path: null, snapshot_sha: null, snapshot_at: null, etag: '"nf-1"' };
const SHA = "3f2a91c07e4b81d059c07e43f2a91b81d059c07e43f2a91b81d059c07e43f2a9";
const PATH = { mode: "path", text: "", path: "/g/lab/smk/config.yaml", snapshot_sha: SHA, snapshot_at: "2026-12-01T16:42:00Z", etag: '"smk-1"' };
const ROUTE = "/api/v1/computes/embl/engine-settings";

type Put = { body: Record<string, unknown>; ifMatch: string | null };
/** The compute's page with its engine settings answered by `nextflow` and `snakemake`; `put` answers a PUT. */
function page(answers: { nextflow?: unknown; snakemake?: unknown; put?: (body: Record<string, unknown>) => Response }) {
  const puts: Put[] = [];
  const layer = (stored: unknown) => (_url: URL, init?: RequestInit) => {
    if (init?.method !== "PUT") return typeof stored === "function" ? stored() : json(200, stored);
    const body = JSON.parse(String(init.body));
    puts.push({ body, ifMatch: new Headers(init.headers).get("if-match") });
    return answers.put ? answers.put(body) : json(200, { ...body, etag: '"nf-2"' });
  };
  serve({
    "/api/v1/version": { ...VERSION, executor: "slurm" },
    "/api/v1/computes": { items: [COMPUTE], file: { path: "~/.spectio/computes.toml", state: "ok", detail: null } },
    "/api/v1/computes/embl": COMPUTE,
    "/api/v1/execution-profiles": NONE,
    "/api/v1/config:lint": { diagnostics: [] },
    [`${ROUTE}/nextflow`]: layer(answers.nextflow ?? TEXT),
    [`${ROUTE}/snakemake`]: layer(answers.snakemake ?? PATH),
  });
  return puts;
}

const card = () => screen.findByRole("region", { name: /Engine settings · / });
const editor = (name = "Nextflow settings of EMBL cluster, 1-engine.config") => screen.findByRole("textbox", { name });
function typeOver(box: HTMLElement, text: string) {
  const view = EditorView.findFromDOM(box)!;
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
}

test("load: the Engine settings tab, Nextflow first, its text in the editor and the level it applies at", async () => {
  page({});
  app("/compute/embl");
  await userEvent.click(await screen.findByRole("tab", { name: "Engine settings" }));
  const region = await card();
  expect(within(region).getByRole("heading", { name: "Engine settings · Nextflow" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Nextflow" })).toHaveAttribute("aria-selected", "true");
  expect(region).toHaveTextContent("Cluster level: applies to every pipeline run on this compute");
  await waitFor(async () => expect(EditorView.findFromDOM(await editor())!.state.doc.toString()).toBe(TEXT.text));
  expect(within(region).getByRole("button", { name: "Save Nextflow settings" })).toBeDisabled();
});

test("save: the whole layer goes over If-Match with the ETag read, and the answer replaces it", async () => {
  const puts = page({});
  app("/compute/embl?tab=engine");
  const box = await editor();
  await waitFor(() => expect(EditorView.findFromDOM(box)).toBeTruthy());
  typeOver(box, "process.queue = 'bigmem'\n");
  await userEvent.click(screen.getByRole("button", { name: "Save Nextflow settings" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0]).toEqual({ ifMatch: '"nf-1"', body: { mode: "text", text: "process.queue = 'bigmem'\n", path: null, snapshot_sha: null, snapshot_at: null } });
  expect(await screen.findByText("Saved the Nextflow settings")).toBeInTheDocument();
});

test("path on the cluster: the path, its last snapshot and when, the file read-only; a new path drops the old snapshot", async () => {
  const puts = page({});
  app("/compute/embl?tab=engine&engine=snakemake");
  const region = await card();
  expect(within(region).getByRole("heading", { name: "Engine settings · Snakemake" })).toBeInTheDocument();
  const input = await within(region).findByRole("textbox", { name: "Path on the cluster" });
  expect(input).toHaveValue("/g/lab/smk/config.yaml");
  expect(region).toHaveTextContent(SHA.slice(0, 12));
  expect(region).toHaveTextContent("Spectio reads it at each launch and warns you when it changed.");
  expect(region).toHaveTextContent("The file itself is read-only here");
  await userEvent.clear(input);
  await userEvent.type(input, "g/relative");
  expect(within(region).getByText("An absolute path starts with /")).toBeInTheDocument();
  await userEvent.clear(input);
  await userEvent.type(input, "/g/lab/smk/v2.yaml");
  await userEvent.click(within(region).getByRole("button", { name: "Save Snakemake settings" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0]).toEqual({ ifMatch: '"smk-1"', body: { mode: "path", text: "", path: "/g/lab/smk/v2.yaml", snapshot_sha: null, snapshot_at: null } });
});

test("empty: nothing stored answers the empty default, and the card says the engine's own defaults apply", async () => {
  page({ nextflow: { mode: "text", text: "", path: null, snapshot_sha: null, snapshot_at: null, etag: '"empty"' } });
  app("/compute/embl?tab=engine");
  expect(await within(await card()).findByText(/Empty: nothing is set at the cluster level yet/)).toBeInTheDocument();
});

test("a read that fails says so, and Retry reads again", async () => {
  let fail = true;
  page({ nextflow: () => (fail ? json(503, { title: "Unavailable", detail: "the engine settings file is unreachable" }) : json(200, TEXT)) });
  app("/compute/embl?tab=engine");
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("The Nextflow settings could not be read. the engine settings file is unreachable");
  fail = false;
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  expect(await editor()).toBeInTheDocument();
});

test.each([
  [412, "etag-mismatch"],
  [409, "conflict"],
])("a stale ETag (%i) says someone changed it, and Reload reads it again", async (status, slug) => {
  const puts = page({ put: () => json(status, { type: `/problems/${slug}`, title: "Changed", detail: "The engine settings changed since they were read." }) });
  app("/compute/embl?tab=engine");
  const box = await editor();
  await waitFor(() => expect(EditorView.findFromDOM(box)).toBeTruthy());
  typeOver(box, "x = 1\n");
  await userEvent.click(screen.getByRole("button", { name: "Save Nextflow settings" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Someone changed this; reload.");
  await userEvent.click(within(alert).getByRole("button", { name: "Reload" }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(puts).toHaveLength(1);
});

test("a 422 lands on its field: the path's rule under the path", async () => {
  page({ snakemake: { ...PATH }, put: () => json(422, { type: "/problems/validation-failed", title: "Validation failed", errors: [{ field: "path", message: "a path on the cluster is at most 4096 characters" }] }) });
  app("/compute/embl?tab=engine&engine=snakemake");
  const input = await screen.findByRole("textbox", { name: "Path on the cluster" });
  await userEvent.type(input, "x");
  await userEvent.click(screen.getByRole("button", { name: "Save Snakemake settings" }));
  expect(await screen.findByText("a path on the cluster is at most 4096 characters")).toBeInTheDocument();
  expect(input).toHaveAttribute("aria-invalid", "true");
});
