// Launch inputs (next-wave T4; board Proposal-LaunchInputs-J): Browse for a path parameter, a pasted
// path checked by the same route, and a samplesheet edited as a table, filled from a folder.
import { MantineProvider } from "@mantine/core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PathListing } from "../../api";
import type { SheetColumn } from "../../catalog/pipelineData";
import type { Field } from "../schemaFields";
import { LayoutContext } from "../../shell/layout";
import { ParamRows } from "./ParamForm";
import { PathBase } from "./PathPicker";

const HOME = "/home/me";
const listing = (path: string, entries: PathListing["entries"], over: Partial<PathListing> = {}): PathListing => ({
  path,
  type: "dir",
  size: null,
  root: HOME,
  parent: path === HOME ? null : path.slice(0, path.lastIndexOf("/")) || HOME,
  roots: [HOME, "/scratch/me"],
  entries,
  truncated: false,
  ...over,
});
const dir = (name: string) => ({ name, type: "dir" as const, size: null, mtime: 1765000000 });
const file = (name: string, size = 2150) => ({ name, type: "file" as const, size, mtime: 1765000000 });
const PATHS: Record<string, PathListing | number> = {
  "": listing(HOME, [dir("data"), file("notes.txt")]),
  [`${HOME}/data`]: listing(`${HOME}/data`, [dir("fastq"), file("sheet.csv"), file("README.md")]),
  [`${HOME}/data/fastq`]: listing(`${HOME}/data/fastq`, [file("S1_R1.fastq.gz"), file("S1_R2.fastq.gz"), file("S2_1.fq.gz"), file("S2_2.fq.gz")]),
  [`${HOME}/data/sheet.csv`]: { ...listing(`${HOME}/data/sheet.csv`, []), type: "file", size: 2150, parent: `${HOME}/data` },
  "/etc/passwd": 403,
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
}

const TREE = {
  path: `${HOME}/data`,
  root: HOME,
  truncated: false,
  entries: [
    { path: "A", type: "dir", size: null },
    { path: "A/bam", type: "dir", size: null },
    { path: "A/bam/c1.sort.mdup.bam", type: "file", size: 9 },
    { path: "A/bam/c1.sort.mdup.bam.bai", type: "file", size: 1 },
    { path: "A/bam/c2.sort.mdup.bam", type: "file", size: 9 },
  ],
};

beforeEach(() =>
  vi.stubGlobal("fetch", (url: RequestInfo | URL) => {
    const u = new URL(String(url), "http://x");
    if (u.pathname === "/api/v1/paths:recent") return Promise.resolve(json(200, { items: [{ path: `${HOME}/data`, pipeline: "mosaicatcher", at: "2026-12-07T10:00:00Z" }, { path: "/elsewhere", pipeline: "x", at: "2026-12-07T10:00:00Z" }] }));
    if (u.pathname === "/api/v1/paths:tree") return Promise.resolve(json(200, { ...TREE, path: u.searchParams.get("path") }));
    const found = PATHS[u.searchParams.get("path") ?? ""];
    if (u.pathname !== "/api/v1/paths" || found === undefined) return Promise.resolve(json(404, { title: "Not found", detail: "no such file or folder" }));
    if (typeof found === "number") return Promise.resolve(json(403, { type: "/problems/path-outside", title: "Path outside the roots", detail: "x" }));
    return Promise.resolve(json(200, found));
  }),
);
afterEach(() => vi.unstubAllGlobals());

const INPUT: Field = { key: "input", path: ["input"], label: "input", type: "string", required: true, default: undefined, help: null, format: "file-path", pattern: "^\\S+\\.csv$", mimetype: "text/csv" };
const COLUMNS: SheetColumn[] = [
  { name: "sample", type: "string", required: true, pattern: "^\\S+$", description: null, example: "S1" },
  { name: "fastq_1", type: "file-path", required: true, pattern: "^\\S+\\.f(ast)?q\\.gz$", description: null, example: "" },
  { name: "fastq_2", type: "file-path", required: false, pattern: "^\\S+\\.f(ast)?q\\.gz$", description: null, example: "" },
  { name: "strandedness", type: "one of", required: true, pattern: null, description: null, example: "auto", options: ["forward", "reverse", "unstranded", "auto"] },
];

function Form({ sheets, edit }: { sheets?: Record<string, SheetColumn[]>; edit?: (key: string, csv: string | null) => void }) {
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [texts, setTexts] = useState<Record<string, string>>({});
  const tables = {
    texts,
    edit: (key: string, csv: string | null) => {
      edit?.(key, csv);
      setTexts((old) => (csv === null ? {} : { ...old, [key]: csv }));
    },
  };
  return (
    <>
      <ParamRows fields={[INPUT]} values={values} errors={{}} tried={false} sheets={sheets} tables={tables} onChange={(k, v) => setValues((old) => ({ ...old, [k]: v }))} />
      <output aria-label="value">{String(values.input ?? "")}</output>
    </>
  );
}

const ui = (node: React.ReactNode) =>
  render(
    <MantineProvider>
      <LayoutContext.Provider value={{ phone: false, titleRow: null }}>{node}</LayoutContext.Provider>
    </MantineProvider>,
  );

test("with no path typed, Browse opens on the pipeline's folder, and says what choosing does", async () => {
  ui(
    <PathBase.Provider value={`${HOME}/data`}>
      <Form />
    </PathBase.Provider>,
  );
  await userEvent.click(screen.getByRole("button", { name: "Browse for input" }));
  const sheet = await screen.findByRole("dialog", { name: "Choose a file for input" });
  expect(await within(sheet).findByRole("listbox", { name: `${HOME}/data, folders first` })).toBeInTheDocument();
  expect(within(sheet).getByText(/nothing is copied or uploaded/)).toBeInTheDocument();
});

test("Browse opens a modal sheet of the runner's folders; the keyboard picks a file; focus returns to Browse", async () => {
  ui(<Form />);
  const browse = screen.getByRole("button", { name: "Browse for input" });
  await userEvent.click(browse);
  const sheet = await screen.findByRole("dialog", { name: "Choose a file for input" });
  expect(sheet).toHaveAttribute("aria-modal", "true");
  // the hint, the roots, the breadcrumb at home
  expect(within(sheet).getByText("text/csv · ^\\S+\\.csv$")).toBeInTheDocument();
  expect(within(sheet).getByRole("button", { name: "/scratch/me" })).toHaveAttribute("aria-pressed", "false");
  const list = await within(sheet).findByRole("listbox", { name: `${HOME}, folders first` });
  // Enter on the folder opens it; then down to the file, Enter chooses it
  list.focus();
  await userEvent.keyboard("{Enter}");
  const data = await within(sheet).findByRole("listbox", { name: `${HOME}/data, folders first` });
  expect(within(data).getAllByRole("option").map((o) => o.querySelector(".launch-picker-name")?.textContent)).toEqual(["fastq/", "README.md", "sheet.csv"]); // folders first, then by name
  // the pattern does not match README.md: muted, still there
  expect(within(data).getByRole("option", { name: /README/ })).toHaveAttribute("data-dim", "true");
  data.focus();
  await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByLabelText("value")).toHaveTextContent(`${HOME}/data/sheet.csv`);
  await waitFor(() => expect(browse).toHaveFocus());
});

test("a pasted path is checked by the same route: a readable file, or outside the roots", async () => {
  ui(<Form />);
  const input = screen.getByRole("textbox", { name: /input/ });
  await userEvent.type(input, `${HOME}/data/sheet.csv`);
  expect(await screen.findByText("A file the runner can read · 2.1 KB")).toBeInTheDocument();
  await userEvent.clear(input);
  await userEvent.type(input, "/etc/passwd");
  expect(await screen.findByText(/Outside the folders the runner lists/)).toBeInTheDocument();
});

test("a samplesheet edited as a table: typed cells checked live, filled from a folder, used as samplesheet.csv", async () => {
  const edit = vi.fn();
  ui(<Form sheets={{ input: COLUMNS }} edit={edit} />);
  await userEvent.click(screen.getByRole("button", { name: "Edit input as a table" }));
  const editor = await screen.findByRole("dialog", { name: /input · samplesheet/ });
  expect(within(editor).getByRole("columnheader", { name: /^sample\W*\(required\)/ })).toBeInTheDocument();
  // a pattern checked as the cell changes
  await userEvent.type(within(editor).getByRole("textbox", { name: "sample, row 1" }), "LIVER S03");
  expect(within(editor).getByText(/sample: does not match/)).toBeInTheDocument();
  expect(within(editor).getByRole("button", { name: "Use this sheet" })).toBeDisabled();
  await userEvent.click(within(editor).getByRole("button", { name: "Remove row 1" }));
  // fill from a folder: Browse, open data, open fastq, choose it
  await userEvent.click(within(editor).getByRole("button", { name: "Fill from a folder" }));
  const picker = await screen.findByRole("dialog", { name: "Choose the folder of the files" });
  await userEvent.click(await within(picker).findByRole("option", { name: /data/ }));
  await userEvent.click(await within(picker).findByRole("option", { name: /fastq/ }));
  await within(picker).findByRole("listbox", { name: `${HOME}/data/fastq, folders first` });
  await userEvent.click(within(picker).getByRole("button", { name: "Choose this folder" }));
  const found = await within(editor).findByRole("region", { name: "Fill from a folder" });
  expect(found).toHaveTextContent(`${HOME}/data/fastq: 2 rows found`); // neutral: rows, not samples
  await userEvent.click(within(found).getByRole("button", { name: "Replace the rows" }));
  expect(within(editor).getByRole("textbox", { name: "fastq_2, row 2" })).toHaveValue(`${HOME}/data/fastq/S2_2.fq.gz`);
  // the enum is a select; required, so the sheet waits for it
  for (const row of [1, 2]) await userEvent.selectOptions(within(editor).getByRole("combobox", { name: `strandedness, row ${row}` }), "auto");
  await userEvent.click(within(editor).getByRole("button", { name: "Use this sheet" }));
  expect(edit).toHaveBeenCalledWith(
    "input",
    `sample,fastq_1,fastq_2,strandedness\nS1,${HOME}/data/fastq/S1_R1.fastq.gz,${HOME}/data/fastq/S1_R2.fastq.gz,auto\nS2,${HOME}/data/fastq/S2_1.fq.gz,${HOME}/data/fastq/S2_2.fq.gz,auto\n`,
  );
  expect(screen.getByLabelText("value")).toHaveTextContent("samplesheet.csv");
  expect(screen.getByText("A table of 2 rows, written as samplesheet.csv at launch")).toBeInTheDocument();
});

test("the large picker: Places with the recent folders inside the roots, a sortable list, a folder's details by the convention", async () => {
  const { PathPicker, PickerDetails } = await import("./PathPicker");
  const BAM = { value: false, label: "BAM, aligned", folder: "bam", suffix: ".sort.mdup.bam", index: ".bai", pairs: false };
  const info = { convention: { convention: "{sample}/{mode}/{cell}.*", mode: BAM, modes: [BAM], checks: [] } };
  ui(
    <PickerDetails.Provider value={() => info}>
      <PathPicker opened onClose={() => {}} onPick={() => {}} start={`${HOME}/data`} kind="dir" title="Choose the data folder" info={info} />
    </PickerDetails.Provider>,
  );
  const sheet = await screen.findByRole("dialog", { name: "Choose the data folder" });
  const places = within(sheet).getByRole("navigation", { name: "Places" });
  // a recent folder outside the runner's roots is left out
  expect(await within(places).findByRole("button", { name: `${HOME}/data, from mosaicatcher` })).toBeInTheDocument();
  expect(within(places).queryByRole("button", { name: /elsewhere/ })).toBeNull();
  const list = await within(sheet).findByRole("listbox", { name: `${HOME}/data, folders first` });
  // sort by size: largest first, then smallest on a second press; folders stay first
  const size = within(sheet).getByRole("button", { name: "Size" });
  await userEvent.click(size);
  expect(size.closest("[role=columnheader]")).toHaveAttribute("aria-sort", "descending");
  await userEvent.click(size);
  expect(size.closest("[role=columnheader]")).toHaveAttribute("aria-sort", "ascending");
  expect(within(list).getAllByRole("option")[0]).toHaveAttribute("data-type", "dir");
  // the highlighted folder's details: its files two levels down and the samples the convention finds
  const details = await within(sheet).findByRole("complementary", { name: "Selection: fastq" });
  expect(await within(details).findByText("By the convention · BAM, aligned")).toBeInTheDocument();
  expect(within(details).getByLabelText("Files inside, two levels down")).toHaveTextContent("3files2.bam1.bai"); // no declared kinds: counted by extension
  expect(within(details).getByText("A: 1 without index (c2.sort.mdup.bam)")).toBeInTheDocument();
});
