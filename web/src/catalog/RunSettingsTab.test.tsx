// Pipeline › Run settings (api §5.14 layer 2): a section per compute, its variants as a table with
// Edit, Duplicate, Make default and Delete, the editor, Add variant stopped at five with its reason;
// Save over If-Match, a stale ETag, a 422 on its field.
import { EditorView } from "@codemirror/view";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { VERSION, app, json, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ENTRY = { name: "rnaseq", label: "RNA-seq", engine: "nextflow", location: "nf-core/rnaseq", revision: "3.14.0", profile: null, params_file: null, etag: '"e"' };
const compute = (name: string, label: string) => ({ name, label, executor: "slurm", slurm: { account: "lab" }, local: null, software: ["apptainer"], apptainer_args: "", builtin: false, usable: true, unusable_reason: null, etag: `"${name}"` });
const COMPUTES = { items: [compute("embl", "EMBL cluster"), compute("gpu", "GPU box")], file: { path: "~/.spectio/computes.toml", state: "ok", detail: null } };
const variant = (name: string, label: string | null, text: string, dflt = false) => ({ name, label, text, default: dflt });
const TWO = { variants: [variant("default", "Standard", "process.memory = 8.GB\n", true), variant("large-references", "Large references", "process.queue = 'bigmem'\n")], etag: '"rs-1"' };
const EMPTY = { variants: [variant("default", null, "", true)], etag: '"rs-0"' };
const ROUTE = "/api/v1/catalog/rnaseq/run-settings";

type Put = { compute: string | null; body: { variants: ReturnType<typeof variant>[] }; ifMatch: string | null };
function page({ embl = TWO as unknown, gpu = EMPTY as unknown, put }: { embl?: unknown; gpu?: unknown; put?: () => Response } = {}) {
  const puts: Put[] = [];
  const layer = (stored: unknown) => (url: URL, init?: RequestInit) => {
    if (init?.method !== "PUT") return typeof stored === "function" ? stored() : json(200, stored);
    const body = JSON.parse(String(init.body));
    puts.push({ compute: url.searchParams.get("compute"), body, ifMatch: new Headers(init.headers).get("if-match") });
    return put ? put() : json(200, { ...body, etag: '"rs-2"' });
  };
  serve({
    "/api/v1/version": { ...VERSION, executor: "slurm" },
    "/api/v1/catalog": { items: [ENTRY], file: { path: "~/.spectio/catalog.toml", state: "ok", detail: null } },
    "/api/v1/catalog/rnaseq": ENTRY,
    "/api/v1/runs": { items: [], next: null },
    "/api/v1/workflows:inspect": () => json(404, { title: "Not found" }),
    "/api/v1/computes": COMPUTES,
    "/api/v1/config:lint": { diagnostics: [] },
    [`${ROUTE}?compute=embl`]: layer(embl),
    [`${ROUTE}?compute=gpu`]: layer(gpu),
  });
  return puts;
}

const section = (name: string) => screen.findByRole("region", { name });
const rowOf = async (region: HTMLElement, name: string) => (await within(region).findByRole("rowheader", { name })).closest("tr")!;
/** Opens a row's "…" menu, once the last one has closed. */
const menuOf = async (row: HTMLElement, name: string) => {
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  await userEvent.click(within(row).getByRole("button", { name: `Actions for variant ${name} on EMBL cluster` }));
};
function typeOver(box: HTMLElement, text: string) {
  const view = EditorView.findFromDOM(box)!;
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
}

test("load: the Run settings tab, the level line, a section per compute with its variants and the default", async () => {
  page();
  app("/catalog/rnaseq");
  await userEvent.click(await screen.findByRole("tab", { name: "Run settings" }));
  expect(await screen.findByText(/level: overrides the cluster's Engine settings for this pipeline/)).toBeInTheDocument();
  const embl = await section("EMBL cluster");
  expect(await within(embl).findByRole("table", { name: "Run settings variants on EMBL cluster" })).toBeInTheDocument();
  const first = await rowOf(embl, "default");
  expect(within(first).getByText("Standard")).toBeInTheDocument();
  expect(within(first).getByText("Default")).toBeInTheDocument();
  expect(within(embl).getByText("2 variants, default: default")).toBeInTheDocument();
  // nothing stored on the GPU box: the empty default, and how to write it
  const gpu = await section("GPU box");
  await userEvent.click(within(gpu).getByRole("button", { name: "GPU box" }));
  expect(await within(gpu).findByText(/No run settings on GPU box yet/)).toBeInTheDocument();
  expect(within(gpu).getByRole("button", { name: "Write the default" })).toBeInTheDocument();
});

test("edit and save: the whole list goes over If-Match for that compute", async () => {
  const puts = page();
  app("/catalog/rnaseq?tab=run-settings");
  const embl = await section("EMBL cluster");
  await userEvent.click(within(await rowOf(embl, "large-references")).getByRole("button", { name: "Edit variant large-references on EMBL cluster" }));
  const form = await within(embl).findByRole("form", { name: "Edit large-references on EMBL cluster" });
  const box = await within(form).findByRole("textbox", { name: "Run settings large-references on EMBL cluster, Nextflow" });
  await waitFor(() => expect(EditorView.findFromDOM(box)).toBeTruthy());
  typeOver(box, "process.queue = 'htc-el8'\n");
  await userEvent.clear(within(form).getByRole("textbox", { name: "Label" }));
  await userEvent.click(within(form).getByRole("button", { name: "Save variant" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0]).toEqual({
    compute: "embl",
    ifMatch: '"rs-1"',
    body: { variants: [TWO.variants[0], variant("large-references", null, "process.queue = 'htc-el8'\n")] },
  });
  expect(await screen.findByText("Saved large-references on EMBL cluster")).toBeInTheDocument();
  expect(within(embl).queryByRole("form")).toBeNull();
});

test("make default and duplicate", async () => {
  const puts = page();
  app("/catalog/rnaseq?tab=run-settings");
  const embl = await section("EMBL cluster");
  await menuOf(await rowOf(embl, "large-references"), "large-references");
  await userEvent.click(await screen.findByRole("menuitem", { name: "Make default" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].body.variants.map((v) => [v.name, v.default])).toEqual([["default", false], ["large-references", true]]);
  await menuOf(await rowOf(embl, "default"), "default");
  await userEvent.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
  const form = await within(embl).findByRole("form", { name: "New variant on EMBL cluster" });
  expect(within(form).getByRole("textbox", { name: "Name" })).toHaveValue("default-copy");
  await userEvent.click(within(form).getByRole("button", { name: "Save variant" }));
  await waitFor(() => expect(puts).toHaveLength(2));
  expect(puts[1].body.variants.map((v) => v.name)).toEqual(["default", "large-references", "default-copy"]);
  expect(puts[1].ifMatch).toBe('"rs-2"');
});

test("delete asks first, then writes the list without it; the default has no Delete", async () => {
  const puts = page();
  app("/catalog/rnaseq?tab=run-settings");
  const embl = await section("EMBL cluster");
  await menuOf(await rowOf(embl, "default"), "default");
  expect(screen.queryByRole("menuitem", { name: "Delete" })).toBeNull();
  await userEvent.click(within(await rowOf(embl, "default")).getByRole("button", { name: "Actions for variant default on EMBL cluster" }));
  await menuOf(await rowOf(embl, "large-references"), "large-references");
  await userEvent.click(await screen.findByRole("menuitem", { name: "Delete" }));
  const dialog = await screen.findByRole("dialog", { name: "Delete large-references?" });
  await userEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(puts).toHaveLength(1));
  expect(puts[0].body.variants.map((v) => v.name)).toEqual(["default"]);
});

test("Add variant at five: it waits and says why, and so does Duplicate", async () => {
  const five = { variants: ["default", "a", "b", "c", "d"].map((n, i) => variant(n, null, "", i === 0)), etag: '"five"' };
  const puts = page({ embl: five });
  app("/catalog/rnaseq?tab=run-settings");
  const embl = await section("EMBL cluster");
  await rowOf(embl, "d");
  const add = within(embl).getByRole("button", { name: "Add variant on EMBL cluster" });
  expect(add).toHaveAttribute("aria-disabled", "true");
  expect(within(embl).getByText("At most 5 variants: delete one to add another")).toBeVisible();
  expect(add).toHaveAccessibleDescription("At most 5 variants: delete one to add another");
  await userEvent.click(add);
  expect(within(embl).queryByRole("form")).toBeNull();
  await menuOf(await rowOf(embl, "a"), "a");
  expect(await screen.findByRole("menuitem", { name: "Duplicate" })).toHaveAttribute("aria-disabled", "true");
  expect(puts).toHaveLength(0);
});

test("Add variant below five: a new one, its name checked before it is sent", async () => {
  const puts = page();
  app("/catalog/rnaseq?tab=run-settings");
  const again = await section("EMBL cluster");
  await rowOf(again, "default");
  await userEvent.click(within(again).getByRole("button", { name: "Add variant on EMBL cluster" }));
  const form = await within(again).findByRole("form", { name: "New variant on EMBL cluster" });
  await userEvent.click(within(form).getByRole("button", { name: "Save variant" }));
  expect(within(form).getByText("Give the variant a name")).toBeInTheDocument();
  await userEvent.type(within(form).getByRole("textbox", { name: "Name" }), "default");
  expect(within(form).getByText("default is already a variant here")).toBeInTheDocument();
  expect(puts).toHaveLength(0);
});

test("a read that fails has Retry", async () => {
  let fail = true;
  page({ embl: () => (fail ? json(500, { title: "Boom", detail: "boom" }) : json(200, TWO)) });
  app("/catalog/rnaseq?tab=run-settings");
  const embl = await section("EMBL cluster");
  const alert = await within(embl).findByRole("alert");
  expect(alert).toHaveTextContent("The run settings on EMBL cluster could not be read. boom");
  fail = false;
  await userEvent.click(within(alert).getByRole("button", { name: "Retry" }));
  expect(await rowOf(embl, "default")).toBeInTheDocument();
});

test("a stale ETag (412) says someone changed it, and Reload reads the list again", async () => {
  page({ put: () => json(412, { type: "/problems/etag-mismatch", title: "ETag mismatch", detail: "The run settings changed since they were read: read them again." }) });
  app("/catalog/rnaseq?tab=run-settings");
  const embl = await section("EMBL cluster");
  await menuOf(await rowOf(embl, "large-references"), "large-references");
  await userEvent.click(await screen.findByRole("menuitem", { name: "Make default" }));
  const alert = await within(embl).findByRole("alert");
  expect(alert).toHaveTextContent("Someone changed this; reload.");
  await userEvent.click(within(alert).getByRole("button", { name: "Reload" }));
  await waitFor(() => expect(within(embl).queryByRole("alert")).toBeNull());
});

test("a 422 on the edited variant lands on its field", async () => {
  page({ put: () => json(422, { type: "/problems/validation-failed", title: "Validation failed", errors: [{ field: "variants.1.label", message: "a label is 1 to 80 characters, with no control or format character" }] }) });
  app("/catalog/rnaseq?tab=run-settings");
  const embl = await section("EMBL cluster");
  await userEvent.click(within(await rowOf(embl, "large-references")).getByRole("button", { name: "Edit variant large-references on EMBL cluster" }));
  const form = await within(embl).findByRole("form", { name: "Edit large-references on EMBL cluster" });
  await userEvent.click(within(form).getByRole("button", { name: "Save variant" }));
  expect(await within(form).findByText("a label is 1 to 80 characters, with no control or format character")).toBeInTheDocument();
  expect(within(form).getByRole("textbox", { name: "Label" })).toHaveAttribute("aria-invalid", "true");
});
