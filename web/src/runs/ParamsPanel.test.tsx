// The run's Parameters tab (board Proposal-Params-I): typed values, the default beside a changed
// value, the Changed only switch, and the two copies.
import { MantineProvider } from "@mantine/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import type { RunDetail } from "../api";
import { schemaFields } from "../launch/schemaFields";
import { providerProps } from "../shell/theme";
import { DETAIL, run } from "../testing";
import { NOT_IN_SCHEMA, ParamsView, paramGroups, paramKind, paramsJson, paramsYaml } from "./ParamsPanel";
import { copyItems } from "./RunHeader";
import { paramCount } from "./usedParams";

const SCHEMA = {
  $defs: {
    io: { title: "Input/output options", fa_icon: "fas fa-terminal", properties: { input: { type: "string", format: "file-path" }, outdir: { type: "string", format: "directory-path" }, email: { type: "string" } } },
    align: {
      title: "Alignment options",
      properties: {
        aligner: { type: "string", enum: ["star_salmon", "star_rsem"], default: "star_salmon" },
        min_mapped_reads: { type: "integer", default: 5 },
        skip_markduplicates: { type: "boolean", default: false },
      },
    },
  },
  allOf: [{ $ref: "#/$defs/io" }, { $ref: "#/$defs/align" }],
};
const PARAMS = { input: "/scratch/batch7/samplesheet.csv", outdir: "results", aligner: "star_rsem", min_mapped_reads: 10, skip_markduplicates: true, star_twopass: true };
const sections = schemaFields(SCHEMA);

function show(params: Record<string, unknown> = PARAMS, withSchema = true, engine = "nextflow") {
  const detail = { ...DETAIL, ...run({ workflow: { ...run().workflow, engine } }), params } as unknown as RunDetail;
  render(
    <MantineProvider {...providerProps}>
      <ParamsView run={detail} sections={withSchema ? sections : []} defaults={{}} />
    </MantineProvider>,
  );
}

test("paramGroups: changed first in each group, the default kept, a value the schema lacks in its own group", () => {
  const groups = paramGroups(PARAMS, sections, {});
  expect(groups.map((g) => g.title)).toEqual(["Input/output options", "Alignment options", NOT_IN_SCHEMA]);
  expect(groups[0].rows.map((r) => [r.key, r.changed])).toEqual([["input", true], ["outdir", true], ["email", false]]);
  expect(groups[1].rows.find((r) => r.key === "min_mapped_reads")).toMatchObject({ value: 10, default: 5, changed: true, kind: "number" });
  expect(groups[2].rows).toEqual([{ key: "star_twopass", value: true, kind: "boolean", changed: false }]);
});

test("paramKind: booleans, numbers, enums, paths by format or by look, text, JSON, unset", () => {
  expect(paramKind(true)).toBe("boolean");
  expect(paramKind(3.5)).toBe("number");
  expect(paramKind("star", { type: "enum", format: null })).toBe("enum");
  expect(paramKind("results", { type: "string", format: "directory-path" })).toBe("path");
  expect(paramKind("s3://bucket/x")).toBe("path");
  expect(paramKind("GRCh38")).toBe("text");
  expect(paramKind({ a: 1 })).toBe("json");
  expect(paramKind(null)).toBe("unset");
});

test("the copies: params.json, and YAML that quotes only what YAML would misread", () => {
  const params = { input: "/data/s.csv", count: 5, flag: true, label: "yes", version: "1.10", note: "a: b", nested: { k: [1, "two"] }, none: null };
  expect(JSON.parse(paramsJson(params))).toEqual(params);
  expect(paramsYaml(params)).toBe(['input: /data/s.csv', "count: 5", "flag: true", 'label: "yes"', 'version: "1.10"', 'note: "a: b"', "nested:", "  k:", "    - 1", "    - two", "none: null", ""].join("\n"));
});

test("Changed only at first: the changed rows, typed, each default struck beside it; Show all brings the defaults back", async () => {
  show();
  const only = screen.getByRole("switch", { name: "Changed only" });
  expect(only).toHaveAttribute("aria-checked", "true");
  expect(screen.getByText("5 changed · 1 not in the schema · 1 default hidden")).toBeInTheDocument();
  const io = screen.getByRole("region", { name: "Input/output options" });
  expect(within(io).getAllByRole("term").map((t) => t.textContent)).toEqual(["input", "outdir"]);
  // a path: mono, with its own Copy
  expect(within(io).getByRole("button", { name: "Copy input" })).toBeInTheDocument();
  const align = screen.getByRole("region", { name: "Alignment options" });
  const row = (key: string) => within(align).getByText(key).parentElement as HTMLElement;
  expect(row("skip_markduplicates").querySelector(".sp-tag")).toHaveTextContent("on");
  expect(row("skip_markduplicates").querySelector("s")).toHaveTextContent("off");
  expect(row("min_mapped_reads").querySelector('[data-kind="number"]')).toHaveTextContent("10");
  expect(row("min_mapped_reads").querySelector("s")).toHaveTextContent("5");
  expect(row("aligner").querySelector(".sp-tag")).toHaveTextContent("star_rsem");
  expect(within(screen.getByRole("region", { name: NOT_IN_SCHEMA })).getByText("star_twopass")).toBeInTheDocument();

  await userEvent.click(only);
  expect(only).toHaveAttribute("aria-checked", "false");
  expect(within(io).getAllByRole("term").map((t) => t.textContent)).toEqual(["input", "outdir", "email"]);
});

test("the filter matches a key or a value, across the switch", async () => {
  show();
  await userEvent.click(screen.getByRole("switch", { name: "Changed only" }));
  await userEvent.type(screen.getByRole("searchbox", { name: "Filter the parameters" }), "rsem");
  expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["aligner"]);
  expect(screen.getByText("1 of 7")).toBeInTheDocument();
});

test("nothing changed: the switch starts off and every group shows, folded", () => {
  show({}, true);
  expect(screen.getByRole("switch", { name: "Changed only" })).toHaveAttribute("aria-checked", "false");
  expect(screen.getByRole("button", { name: /^Input\/output options/ })).toHaveAttribute("aria-expanded", "false");
});

test("without a schema: one list as set at launch, no switch", () => {
  show({ outdir: "results", depth: 3 }, false);
  expect(screen.queryByRole("switch")).toBeNull();
  expect(screen.getByText("2 set at launch")).toBeInTheDocument();
  expect(screen.getAllByRole("term").map((t) => t.textContent)).toEqual(["outdir", "depth"]);
});

test("Copy as params.json and as -params-file YAML", async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole("button", { name: "Copy as -params-file YAML" }));
  expect(await navigator.clipboard.readText()).toContain("skip_markduplicates: true\n");
  expect(await screen.findByText("Copied the parameters as -params-file YAML")).toHaveAttribute("role", "status");
  await user.click(screen.getByRole("button", { name: "Copy as params.json" }));
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual(PARAMS);
});

test("a copy leaves out a value that was too large to record", async () => {
  const user = userEvent.setup();
  const used = { source: "engine" as const, values: { outdir: "results", genomes: "(not recorded: too large)" }, origins: {} };
  const detail = { ...DETAIL, ...run(), params: {}, params_resolved: used } as unknown as RunDetail;
  render(
    <MantineProvider {...providerProps}>
      <ParamsView run={detail} sections={[]} defaults={{}} />
    </MantineProvider>,
  );
  await user.click(screen.getByRole("button", { name: "Copy as params.json" }));
  expect(JSON.parse(await navigator.clipboard.readText())).toEqual({ outdir: "results" });
});

test("a Snakemake run copies as config.json and --configfile YAML", () => {
  show(PARAMS, true, "snakemake");
  expect(screen.getByRole("button", { name: "Copy as --configfile YAML" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Copy as config.json" })).toBeInTheDocument();
});

test("the values the run used: launch changes first, a config file's marked, a key the schema lacks listed", () => {
  const used = { source: "engine" as const, values: { min_mapped_reads: 10, aligner: "star_rsem", ref: { release: 114 } }, origins: { aligner: "config_file" as const } };
  const groups = paramGroups({ min_mapped_reads: 10 }, sections, {}, used);
  expect(groups[0].rows).toMatchObject([{ key: "min_mapped_reads", changed: true }, { key: "aligner", value: "star_rsem", changed: false, fromFile: true }]);
  expect(groups.at(-1)?.rows).toMatchObject([{ key: "ref.release", value: 114, changed: false }]);
});

test("without a schema, the used values with those set at launch first", () => {
  const used = { source: "engine" as const, values: { a: 1, b: 2 }, origins: {} };
  expect(paramGroups({ b: 2 }, [], {}, used)[0].rows.map((r) => [r.key, r.changed])).toEqual([["b", true], ["a", false]]);
});

test("no recorded values: the reason is said, never an empty box", () => {
  const detail = { ...DETAIL, ...run(), params: {}, params_resolved: null, params_reason: "Not recorded: an old run." } as unknown as RunDetail;
  render(
    <MantineProvider {...providerProps}>
      <ParamsView run={detail} sections={[]} />
    </MantineProvider>,
  );
  expect(screen.getByText(/Not recorded: an old run\./)).toBeInTheDocument();
});

test("rebuilt values say they were merged from the files", () => {
  const detail = { ...DETAIL, ...run(), params: {}, params_resolved: { source: "files", values: { genome: "hg38" }, origins: {} } } as unknown as RunDetail;
  render(
    <MantineProvider {...providerProps}>
      <ParamsView run={detail} sections={[]} />
    </MantineProvider>,
  );
  expect(screen.getByText(/Merged from the run's config files/)).toBeInTheDocument();
  expect(screen.getByText("genome")).toBeInTheDocument();
});

test("a masked value says so", () => {
  const detail = { ...DETAIL, ...run(), params: {}, params_resolved: { source: "engine", values: { email: "***" }, origins: {} } } as unknown as RunDetail;
  render(
    <MantineProvider {...providerProps}>
      <ParamsView run={detail} sections={[]} />
    </MantineProvider>,
  );
  expect(screen.getByText("*** masked")).toBeInTheDocument();
});

test("the tab's label, the Summary and Copy config count and copy the values used", () => {
  const detail = { ...DETAIL, ...run(), params: { ref: { release: 114 } }, params_resolved: { source: "engine", values: { ref: { release: 114, species: "h" }, genome: "g" }, origins: {} } } as unknown as RunDetail;
  expect(paramCount(detail)).toBe("3 used · 1 changed at launch");
  expect(copyItems(detail, null).find((i) => i.label.startsWith("Copy config"))?.text).toContain("genome");
  expect(paramCount({ ...detail, params_resolved: null })).toBe("1 set at launch");
});
