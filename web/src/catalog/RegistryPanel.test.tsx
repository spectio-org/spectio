// Add from a registry (next-wave T4; board Proposal-Catalog-L).
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { afterEach, expect, test, vi } from "vitest";
import { serve } from "../testing";
import { RegistryPanel } from "./RegistryPanel";
import { readValues } from "./CatalogExtras";

afterEach(() => vi.unstubAllGlobals());

const ITEM = {
  name: "nf-core/rnaseq",
  location: "nf-core/rnaseq",
  engine: "nextflow",
  description: "RNA sequencing",
  topics: ["rna"],
  stars: 1200,
  releases: [{ tag: "3.28.0", published_at: "2026-11-12T00:00:00Z", engine_requirement: "!>=25.10.4" }],
  latest: "3.28.0",
  software: [],
  updated_at: null,
};
const list = (over: object) => ({ source: "nf-core", url: "https://nf-co.re/pipelines.json", state: "ok", fetched_at: "2026-12-08T20:00:00+00:00", detail: null, items: [ITEM], ...over });

test("the nf-core list as a table; Add hands the pipeline over; the tabs move with the arrows", async () => {
  serve({ "/api/v1/registries/nf-core": list({}), "/api/v1/registries/snakemake": list({ source: "snakemake", state: "offline", items: [], detail: "network unreachable" }) });
  const onAdd = vi.fn();
  render(<MantineProvider><RegistryPanel onAdd={onAdd} /></MantineProvider>);
  const table = await screen.findByRole("table", { name: /nf-core pipelines/ });
  expect(within(table).getByText("RNA sequencing")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Add nf-core/rnaseq" }));
  expect(onAdd).toHaveBeenCalledWith(ITEM);
  const tab = screen.getByRole("tab", { name: /nf-core/ });
  tab.focus();
  await userEvent.keyboard("{ArrowRight}");
  const smk = screen.getByRole("tab", { name: /Snakemake catalog/ });
  expect(smk).toHaveAttribute("aria-selected", "true");
  expect(smk).toHaveFocus();
  await waitFor(() => expect(screen.getByText(/could not read the Snakemake catalog list \(network unreachable\)/)).toBeInTheDocument());
});

test("a stale list says it is the last one read", async () => {
  serve({ "/api/v1/registries/nf-core": list({ state: "stale", detail: "timed out" }) });
  render(<MantineProvider><RegistryPanel onAdd={() => {}} /></MantineProvider>);
  expect(await screen.findByText(/could not be read again \(timed out\), so this is the last list read/)).toBeInTheDocument();
});

test("a preset's values: a JSON object of parameters, no null", () => {
  expect(readValues('{"input": "/d/a.csv", "n": 2}')).toEqual({ values: { input: "/d/a.csv", n: 2 }, error: null });
  expect(readValues("[1]").error).toBe("An object of parameters and their values");
  expect(readValues("{}").error).toBe("Set at least one value");
  expect(readValues('{"-x": 1}').error).toBe("-x is not a parameter name");
  expect(readValues('{"a": [null]}').error).toMatch(/cannot be null/);
  expect(readValues("{").error).toMatch(/^Not JSON/);
});
