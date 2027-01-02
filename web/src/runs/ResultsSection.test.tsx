// The Summary's "Results and reports" section and the results browser (P1 Task 32 part two;
// ui-spec §4.4 run tools note; boards LiteRunDetail and LiteResults; api §5, Task 31's routes).
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DETAIL, app, fetched, json, run, serve, stubStream } from "../testing";

beforeEach(stubStream);
afterEach(() => vi.unstubAllGlobals());

const ID = "run_01JBC6Q4ZK7M8N2P3R5S7T9V1W";
const URL_ = `/api/v1/runs/${ID}`;
const ROOT = "/shared/demo-lab/rnaseq/2026-10-25";
const T = "2026-10-31T09:02:00+00:00";

const LISTING = {
  root: ROOT,
  path: "",
  exists: true,
  entries: [
    { name: "fastqc", type: "dir", size: null, mtime: T },
    { name: "multiqc", type: "dir", size: null, mtime: T },
    { name: "pipeline_info", type: "dir", size: null, mtime: T },
    { name: "notes.txt", type: "file", size: 84, mtime: T },
  ],
  truncated: false,
  reports: [
    { path: "multiqc/multiqc_report.html", title: "MultiQC report", group: "multiqc", size: 4404019, mtime: T },
    { path: "fastqc/S01_fastqc.html", title: "S01_fastqc", group: "fastqc", size: 1024, mtime: T },
    { path: "fastqc/S02_fastqc.html", title: "S02_fastqc", group: "fastqc", size: 2048, mtime: T },
    { path: "pipeline_info/execution_report.html", title: "execution_report", group: "pipeline_info", size: null, mtime: null },
    { path: "pipeline_info/execution_timeline.html", title: "execution_timeline", group: "pipeline_info", size: null, mtime: null },
  ],
  summary: {
    files: 1284,
    size: 52183536435,
    mtime: T,
    types: [
      { type: "bam", files: 400 },
      { type: "bai", files: 12 },
      { type: "tsv", files: 301 },
      { type: "html", files: 96 },
      { type: "vcf.gz", files: 48 },
      { type: "zarr", files: 2 },
    ],
    partial: false,
    folders: [
      { name: "fastqc", files: 48, size: 33554432, mtime: T, types: [{ type: "html", files: 24 }, { type: "zip", files: 24 }], first: ["zips/", "S01_fastqc.html", "S02_fastqc.html"] },
      { name: "multiqc", files: 212, size: 18874368, mtime: T, types: [{ type: "txt", files: 140 }, { type: "png", files: 60 }], first: ["multiqc_data/", "multiqc_report.html"] },
      { name: "pipeline_info", files: 5, size: 4096, mtime: T, types: [{ type: "html", files: 3 }], first: ["execution_report.html"] },
    ],
  },
};

const FASTQC = {
  ...LISTING,
  path: "fastqc",
  summary: null,
  entries: [
    { name: "zips", type: "dir", size: null, mtime: T },
    { name: "S01_fastqc.html", type: "file", size: 1024, mtime: T },
    { name: "counts.tsv", type: "file", size: 84, mtime: T },
  ],
};

function detail(over: Record<string, unknown> = {}, results: unknown = LISTING, provenance?: unknown) {
  return serve({
    ...(provenance === undefined ? {} : { [`${URL_}/provenance`]: provenance }),
    [`${URL_}/processes`]: { items: [] },
    [`${URL_}/stages`]: { items: [] },
    [`${URL_}/logs`]: () => new Response(""),
    [`${URL_}/results`]: results,
    [`${URL_}/results?path=fastqc`]: FASTQC,
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", name: "rnaseq-2026-10-25" }), results_dir: ROOT, ...over },
  });
}

const section = () => screen.findByRole("region", { name: "Results and reports" });
const reports = () => screen.findByRole("region", { name: "Reports" });
const folders = () => screen.findByRole("region", { name: "Output folders" });
const browser = () => screen.findByRole("region", { name: "Browse all results" });

test("the header strip: the directory with Copy, Browse all results, the figures and the files by type", async () => {
  detail();
  app(`/runs/${ID}?tab=results`);
  const results = await section();
  expect(within(results).getByText(ROOT)).toBeInTheDocument();
  expect(within(results).getByRole("button", { name: "Copy the results directory" })).toBeInTheDocument();
  expect(within(results).getByRole("button", { name: "Browse all results" })).toBeInTheDocument();
  const figs = await within(results).findByText("Files");
  expect(figs.nextElementSibling).toHaveTextContent("1,284");
  expect(within(results).getByText("Total size").nextElementSibling).toHaveTextContent("48.6 GiB");
  expect(within(results).getByText("Reports").nextElementSibling).toHaveTextContent("5");
  const chips = within(within(results).getByRole("list", { name: "Files by type" }))
    .getAllByRole("listitem")
    .map((li) => li.textContent);
  // bam and bai are one family; the 425 files past the six types are "other"
  expect(chips).toEqual(["412 bam / cram", "301 tsv / csv", "96 html", "48 vcf", "2 zarr", "425 other"]);
});

test("a cut count says its figures are a lower bound", async () => {
  detail({}, { ...LISTING, summary: { ...LISTING.summary, partial: true } });
  app(`/runs/${ID}?tab=results`);
  const results = await section();
  expect(await within(results).findByText("Spectio counts the first 10,000 entries of the directory: the figures are a lower bound.")).toBeInTheDocument();
  expect(within(results).getByText("Files").nextElementSibling).toHaveTextContent("at least 1,284");
});

test("reports are cards: MultiQC first and wide, Nextflow's own by kind, a folder of plain reports as one card", async () => {
  const user = userEvent.setup();
  detail();
  app(`/runs/${ID}?tab=results`);
  const part = await reports();
  const multiqc = await within(part).findByRole("link", { name: "Open the MultiQC report" });
  expect(multiqc.getAttribute("href")).toBe(`/runs/${ID}/report?path=${encodeURIComponent("multiqc/multiqc_report.html")}`);
  const cards = within(part).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
  expect(cards).toEqual(["MultiQC report", "fastqc · 2 reports", "Execution report", "Execution timeline"]);
  expect(multiqc.closest("li")).toHaveAttribute("data-wide");
  // each tool's own mark in the tile: MultiQC's (black, or orange on dark), Nextflow's for its reports
  const tile = (li: Element) => [...li.querySelectorAll(".sp-report-icon img")].map((i) => i.getAttribute("src"));
  expect(tile(multiqc.closest("li")!)).toEqual([expect.stringContaining("logo-multiqc.svg"), expect.stringContaining("logo-multiqc-dark.svg")]);
  // the logo's terms: a link back to MultiQC's site
  expect(within(multiqc.closest("li")!).getByRole("link", { name: "multiqc.info" })).toHaveAttribute("href", "https://multiqc.info");
  const timeline = within(part).getByRole("link", { name: "Open the report Execution timeline" }).closest("li")!;
  expect(tile(timeline)).toEqual([expect.stringContaining("logo-nextflow")]);
  expect(within(multiqc.closest("li")!).getByText("4.2 MiB · modified", { exact: false })).toBeInTheDocument();
  const tab = within(part).getByRole("link", { name: "Open the MultiQC report in a new tab" });
  expect(tab).toHaveAttribute("target", "_blank");
  expect(tab.getAttribute("rel")).toContain("noopener");
  expect(within(part).getByRole("link", { name: "Open the report Execution timeline" })).toBeInTheDocument();
  // the group unfolds to one row per report, each with Open and New tab
  const show = within(part).getByRole("button", { name: "Show the 2 reports in fastqc/" });
  expect(show).toHaveAttribute("aria-expanded", "false");
  expect(within(part).queryByRole("link", { name: "Open the report S01_fastqc" })).toBeNull();
  await user.click(show);
  expect(within(part).getByRole("button", { name: "Hide the 2 reports in fastqc/" })).toHaveAttribute("aria-expanded", "true");
  expect(within(part).getByRole("link", { name: "Open the report S01_fastqc" })).toBeInTheDocument();
  expect(within(part).getByRole("link", { name: "Open the report S02_fastqc in a new tab" })).toBeInTheDocument();
});

test("the sandbox note does not promise working reports: MultiQC's scripts stop there (CR-P3T32B-02)", async () => {
  detail();
  app(`/runs/${ID}?tab=results`);
  const part = await reports();
  await within(part).findByRole("link", { name: "Open the MultiQC report" });
  expect(within(part).queryByText(/their scripts run/)).toBeNull();
  // one short line; the rest behind a disclosure
  expect(within(part).getByText("Plots need Download")).toBeInTheDocument();
  expect(within(part).queryByText(/sandboxed report viewer/)).toBeNull();
  await userEvent.click(within(part).getByRole("button", { name: "About the report viewer" }));
  expect(
    within(part).getByText(
      "Reports open in Spectio's sandboxed report viewer, where they cannot reach Spectio. MultiQC's scripts stop there: its tables show, its plots and toolbox do not. To see all of a report you trust, use Download in the viewer: the report then runs outside Spectio's sandbox.",
    ),
  ).toBeInTheDocument();
});

test("with no MultiQC report listed, the note says nothing of MultiQC or Download (CR-P3T32B-04, SEC-P3T32B-04)", async () => {
  detail({}, { ...LISTING, reports: LISTING.reports.filter((r) => !r.path.endsWith("multiqc_report.html")) });
  app(`/runs/${ID}?tab=results`);
  const part = await reports();
  await within(part).findByRole("link", { name: "Open the report Execution report" });
  await userEvent.click(within(part).getByRole("button", { name: "About the report viewer" }));
  expect(within(part).getByText("Reports open in Spectio's sandboxed report viewer, where they cannot reach Spectio.")).toBeInTheDocument();
  expect(within(part).queryByText(/MultiQC's scripts/)).toBeNull();
  expect(within(part).queryByText(/Download/)).toBeNull();
});

test("a failed nf-core run with no MultiQC report says so; a running one says it comes at the end", async () => {
  detail({ state: "failed" }, { ...LISTING, reports: [] });
  app(`/runs/${ID}?tab=results`);
  expect(await within(await reports()).findByText("No MultiQC report: the run failed before it")).toBeInTheDocument();
});

test("a running nf-core run: MultiQC is written at the end of the run", async () => {
  detail({ state: "running" }, { ...LISTING, reports: [] });
  app(`/runs/${ID}?tab=results`);
  expect(await within(await reports()).findByText("written at the end of the run")).toBeInTheDocument();
});

test("a results directory that does not exist yet says so, with no reports nor folders", async () => {
  detail({ state: "running" }, { ...LISTING, exists: false, entries: [], reports: [], summary: null });
  app(`/runs/${ID}?tab=results`);
  expect(await within(await section()).findByText("The results directory does not exist yet")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Reports" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Output folders" })).toBeNull();
});

test("output folders are cards: counts, size, main types and first names; in the tab one opens the explorer there", async () => {
  const user = userEvent.setup();
  const mock = detail();
  app(`/runs/${ID}?tab=results`);
  const part = await folders();
  const card = await within(part).findByRole("button", { name: /^Browse fastqc\/, 48 files · 32 MiB · modified / });
  expect(card).toHaveTextContent("24 html");
  expect(card).toHaveTextContent("24 zip");
  expect(card).toHaveTextContent("zips/");
  await user.click(card);
  const explorer = await browser();
  const crumbs = within(explorer).getByRole("navigation", { name: "Folder" });
  expect(await within(crumbs).findByText("fastqc")).toHaveAttribute("aria-current", "page");
  expect(fetched(mock)).toContain(`${URL_}/results?path=fastqc`);
  const table = await within(explorer).findByRole("grid", { name: "fastqc" });
  expect(within(table).getByRole("link", { name: "counts.tsv" }).getAttribute("href")).toBe(`/runs/${ID}/results/file?path=${encodeURIComponent("fastqc/counts.tsv")}`);
  expect(within(explorer).getByText(`${ROOT}/fastqc`)).toBeInTheDocument();
  await waitFor(() => expect(document.activeElement).toBe(within(explorer).getByRole("button", { name: "Browse all results" })));
  // the breadcrumb goes back up, in place
  await user.click(within(crumbs).getByRole("button", { name: "results" }));
  expect(await within(explorer).findByRole("grid", { name: "results" })).toBeInTheDocument();
});

test("the explorer: a folder row opens in place, the type filter and the column sort", async () => {
  const user = userEvent.setup();
  detail();
  app(`/runs/${ID}?tab=results`);
  const explorer = await browser();
  const table = await within(explorer).findByRole("grid", { name: "results" });
  // the grid's Name cells, in row order (AG Grid, ui-spec §4.13)
  const names = () => Array.from(table.querySelectorAll('[role="gridcell"][col-id="name"]'), (c) => c.textContent);
  await waitFor(() => expect(names()).toEqual(["fastqc", "multiqc", "pipeline_info", "notes.txt"]));
  const types = within(explorer).getByRole("group", { name: "Filter by type" });
  await user.click(within(types).getByRole("button", { name: /^Text/ }));
  expect(within(types).getByRole("button", { name: /^Text/ })).toHaveAttribute("aria-pressed", "true");
  expect(names()).toEqual(["notes.txt"]);
  await user.click(within(types).getByRole("button", { name: /^All/ }));
  act(() => within(table).getByRole("columnheader", { name: "Name" }).focus());
  await user.keyboard("{Enter}");
  await waitFor(() => expect(within(table).getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "descending"));
  await waitFor(() => expect(names()).toEqual(["pipeline_info", "multiqc", "fastqc", "notes.txt"]));
  await user.click(within(table).getByRole("button", { name: "fastqc" }));
  expect(await within(explorer).findByRole("grid", { name: "fastqc" })).toBeInTheDocument();
});

test("Browse all results opens the explorer at the root and moves the focus there", async () => {
  const user = userEvent.setup();
  detail();
  app(`/runs/${ID}?tab=results`);
  const results = await section();
  await user.click(within(results).getByRole("button", { name: "Browse all results" }));
  const explorer = await browser();
  await waitFor(() => expect(document.activeElement).toBe(within(explorer).getByRole("button", { name: "Browse all results" })));
  expect(within(explorer).getByRole("grid", { name: "results" })).toBeInTheDocument();
});

test("before a run has succeeded, the Summary's section links to the results page instead", async () => {
  detail({ state: "running" });
  app(`/runs/${ID}?tab=results`);
  const results = await section();
  expect(within(results).getByRole("link", { name: "Browse all results" }).getAttribute("href")).toBe(`/runs/${ID}/results`);
  const card = await within(await folders()).findByRole("link", { name: /^Browse fastqc\// });
  expect(card.getAttribute("href")).toBe(`/runs/${ID}/results?path=fastqc`);
  expect(within(await reports()).getByRole("link", { name: "Browse fastqc/" }).getAttribute("href")).toBe(`/runs/${ID}/results?path=fastqc`);
  expect(screen.queryByRole("region", { name: "Browse all results" })).toBeNull();
});

test("a listing without a summary still shows the folders, from the listing", async () => {
  detail({}, { ...LISTING, summary: null });
  app(`/runs/${ID}?tab=results`);
  const part = await folders();
  expect(await within(part).findByRole("button", { name: /^Browse pipeline_info\/, modified / })).toBeInTheDocument();
  expect(within(await section()).queryByText("Files")).toBeNull();
});

test("no results directory to show: the word for an outdir Spectio refuses or none (CR-P3T31-09 r3)", async () => {
  const mock = detail({ results_dir: null });
  app(`/runs/${ID}?tab=results`);
  const results = await section();
  expect(results).toHaveTextContent(
    "No results directory to show: the run sets no outdir, or one Spectio does not show (one that holds the runs or your home directory, a hidden or engine folder, or a path with ..).",
  );
  expect(fetched(mock).some((u) => u.includes("/results"))).toBe(false);
});

test("a run started from a terminal has no Results section", async () => {
  detail({ origin: "cli-observed" });
  app(`/runs/${ID}?tab=results`);
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByRole("region", { name: "Results and reports" })).toBeNull();
});

test("the results browser shows one folder: path bar, Copy path, and each kind of entry", async () => {
  const mock = serve({
    [`${URL_}/results`]: {
      ...LISTING,
      path: "fastqc",
      entries: [
        { name: "zips", type: "dir", size: null, mtime: T },
        { name: "S01_fastqc.html", type: "file", size: 626688, mtime: T },
        { name: "versions.yml", type: "file", size: 84, mtime: T },
        { name: "latest", type: "link_outside", size: null, mtime: T },
      ],
    },
    [URL_]: { ...DETAIL, ...run({ state: "succeeded", name: "rnaseq-2026-10-25" }), results_dir: ROOT },
  });
  app(`/runs/${ID}/results?path=fastqc`);
  expect(await screen.findByRole("heading", { level: 1, name: "Results" })).toBeInTheDocument();
  expect(fetched(mock)).toContain(`${URL_}/results?path=fastqc`);
  const bar = screen.getByRole("navigation", { name: "Folder" });
  expect(within(bar).getByRole("link", { name: "results" }).getAttribute("href")).toBe(`/runs/${ID}/results`);
  expect(within(bar).getByText("fastqc")).toHaveAttribute("aria-current", "page");
  expect(screen.getByText(`${ROOT}/fastqc`)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Copy path" })).toBeInTheDocument();
  const table = await screen.findByRole("grid", { name: "fastqc" });
  expect(within(table).getByRole("link", { name: "zips" }).getAttribute("href")).toBe(`/runs/${ID}/results?path=${encodeURIComponent("fastqc/zips")}`);
  expect(within(table).getByRole("link", { name: "S01_fastqc.html" }).getAttribute("href")).toBe(
    `/runs/${ID}/report?path=${encodeURIComponent("fastqc/S01_fastqc.html")}&from=results`,
  );
  // a file opens its preview (FU-P3-85d); Download is its own icon button
  const file = within(table).getByRole("link", { name: "versions.yml" });
  expect(file.getAttribute("href")).toBe(`/runs/${ID}/results/file?path=${encodeURIComponent("fastqc/versions.yml")}`);
  expect(within(table).getByRole("link", { name: "Download versions.yml" }).getAttribute("href")).toBe(`${URL_}/results/raw/fastqc/versions.yml?download=true`);
  expect(within(table).queryByRole("link", { name: "latest" })).toBeNull();
  expect(within(table).getByText("Link outside")).toBeInTheDocument();
  expect(within(table).getByText("612 KiB")).toBeInTheDocument();
  const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
  expect(within(crumbs).getByText("Results")).toHaveAttribute("aria-current", "page");
});

test("the results browser says when a folder is cut at 1,000 entries, or missing", async () => {
  serve({
    [`${URL_}/results?path=big`]: { ...LISTING, path: "big", truncated: true },
    [`${URL_}/results?path=gone`]: () => json(404, { title: "Not found", detail: "no such folder" }),
    [URL_]: { ...DETAIL, ...run({ state: "succeeded" }), results_dir: ROOT },
  });
  const router = app(`/runs/${ID}/results?path=big`);
  expect(
    await screen.findByText("This folder has more than 1,000 entries. Spectio lists 1,000 of them, in no particular order; sort and filter see only those."),
  ).toBeInTheDocument();
  await router.navigate({ to: "/runs/$id/results", params: { id: ID }, search: { path: "gone" } });
  await waitFor(() => expect(screen.getByText("No such folder in this run's results.")).toBeInTheDocument());
});

test("a folder the server does not confirm is not shown in the path bar (SEC-P3T32B-02)", async () => {
  const text = "Session expired, call 555 1234";
  serve({
    [`${URL_}/results`]: () => json(404, { title: "Not found", detail: "no such folder" }),
    [URL_]: { ...DETAIL, ...run({ state: "succeeded" }), results_dir: ROOT },
  });
  app(`/runs/${ID}/results?path=${encodeURIComponent(text)}`);
  expect(await screen.findByText("No such folder in this run's results.")).toBeInTheDocument();
  expect(screen.queryByText(text)).toBeNull();
  expect(screen.queryByText(new RegExp(text))).toBeNull();
});

test.each(["a\u202eb", "a\u200fb", "a\u2066b", "a\u061cb", "a\u200bb", "a\u2028b", "a\ufeffb"])("a path with a bidi or format character is not asked for (SEC-P3T32B-02): %j", async (path) => {
  const mock = serve({ [URL_]: { ...DETAIL, ...run({ state: "succeeded" }), results_dir: ROOT } });
  app(`/runs/${ID}/results?path=${encodeURIComponent(path)}`);
  expect(await screen.findByText("Not a folder of this run's results.")).toBeInTheDocument();
  expect(fetched(mock).some((u) => u.includes("/results"))).toBe(false);
});

test("a path with a dot part or an empty part is not asked for (SEC-P3T31-10 r4)", async () => {
  const mock = serve({ [URL_]: { ...DETAIL, ...run({ state: "succeeded" }), results_dir: ROOT } });
  app(`/runs/${ID}/results?path=${encodeURIComponent("a/../b")}`);
  expect(await screen.findByText("Not a folder of this run's results.")).toBeInTheDocument();
  expect(fetched(mock).some((u) => u.includes("/results"))).toBe(false);
});

test("Back from the browser goes to the run's Summary", async () => {
  serve({ [`${URL_}/results`]: LISTING, [URL_]: { ...DETAIL, ...run({ state: "succeeded", name: "rnaseq-2026-10-25" }), results_dir: ROOT } });
  app(`/runs/${ID}/results`);
  const back = await screen.findByRole("link", { name: /rnaseq-2026-10-25 · Summary/ });
  expect(back.getAttribute("href")).toBe(`/runs/${ID}`);
  const folder = await within(await screen.findByRole("grid", { name: "results" })).findByRole("link", { name: "fastqc" });
  expect(folder.getAttribute("href")).toBe(`/runs/${ID}/results?path=fastqc`);
});

test("Send to depictio is hidden until #361 (Thomas, 2026-12-08)", async () => {
  detail();
  app(`/runs/${ID}?tab=results`);
  const results = await section();
  expect(within(results).queryByRole("button", { name: "Send to depictio" })).toBeNull();
});

const SAMPLE = {
  sample: "HG00733",
  last_invocation: {
    run_id: "r1",
    invocation_id: "i2",
    status: "success",
    started: T,
    ended: T,
    pipeline: { version: "2.1.0", commit: "0123456789abcdef" },
    container: { image: "docker://mosaicatcher:2.1", digest: "sha256:abc123" },
  },
  invocations: 2,
  outputs: [
    { path: "counts/HG00733.txt.gz", role: "counts", size: 2048 },
    { path: "plots/summary.pdf", role: null, size: null },
  ],
};

test("a sample's provenance is one row, with a copyable digest and its outputs behind a button", async () => {
  const user = userEvent.setup();
  detail({}, LISTING, { samples: [SAMPLE], warnings: ["HG00733/config/x: line 3 not read"] });
  app(`/runs/${ID}?tab=results`);
  const results = await screen.findByRole("region", { name: "Provenance" });
  expect(await within(results).findByRole("heading", { name: "Provenance" })).toBeInTheDocument();
  expect(within(results).getByText("HG00733")).toBeInTheDocument();
  expect(within(results).getByText("2.1.0 0123456 · 2 invocations · success")).toBeInTheDocument();
  expect(within(results).getByText(/docker:\/\/mosaicatcher:2.1/)).toBeInTheDocument();
  expect(within(results).getByText("HG00733/config/x: line 3 not read")).toBeInTheDocument();
  expect(within(results).getByRole("button", { name: "Copy the container digest of HG00733" })).toBeInTheDocument();
  const toggle = within(results).getByRole("button", { name: "Show 2 outputs of HG00733" });
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(within(results).queryByText("counts/HG00733.txt.gz")).toBeNull();
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(within(results).getByText("counts/HG00733.txt.gz")).toBeInTheDocument();
  expect(within(results).getByText("counts · 2.0 KiB")).toBeInTheDocument();
  expect(within(results).getByText("no role")).toBeInTheDocument();
});

test.each([
  ["no samples", { samples: [] }],
  ["a 404", undefined],
])("no Provenance block with %s", async (_name, provenance) => {
  const mock = detail({}, LISTING, provenance);
  app(`/runs/${ID}?tab=results`);
  await within(await reports()).findByRole("link", { name: "Open the MultiQC report" });
  await waitFor(() => expect(fetched(mock)).toContain(`${URL_}/provenance`));
  expect(screen.queryByRole("heading", { name: "Provenance" })).toBeNull();
});
