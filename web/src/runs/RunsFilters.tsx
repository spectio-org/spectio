import { Button, NativeSelect, Select } from "@mantine/core";
import { useEffect, useState } from "react";
import { type RunsFilter, type Summary, runsSummary } from "../api";
import { Icon } from "../icons";
import { classWord } from "./stateWord";

// The Runs list's filters (ui-spec §4.3, revised 2027-01-02): each one is asked of the server and
// kept in the URL, so it holds over every page, not the rows on screen.

/** The filters of the URL (`/runs?engine=…`), but for the state and the search box. */
export interface RunsFilterValues {
  engine?: "nextflow" | "snakemake";
  source?: NonNullable<RunsFilter["source"]>;
  workflow?: string;
  target?: NonNullable<RunsFilter["target"]>;
  failure?: string;
  /** A period, or one local day (`2027-01-02`), as Home's Activity links to it. */
  started?: string;
}

const ENGINES = { nextflow: "Nextflow", snakemake: "Snakemake" };
const SOURCES = {
  "nf-core": "nf-core",
  "snakemake-workflows": "snakemake-workflows",
  "module-registry": "Nextflow module registry",
  git: "Other Git repository",
  local: "Local directory",
};
const SCOPES = { none: "Whole pipelines", any: "Single steps", module: "Modules", rule: "Rules" };
const HOUR = 3600_000;
const PERIODS: Record<string, { label: string; ms: number }> = {
  hour: { label: "Last hour", ms: HOUR },
  day: { label: "Last 24 hours", ms: 24 * HOUR },
  week: { label: "Last 7 days", ms: 7 * 24 * HOUR },
  month: { label: "Last 30 days", ms: 30 * 24 * HOUR },
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const midnight = (day: string, plus = 0) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d + plus);
};

export const FILTER_KEYS = ["engine", "source", "workflow", "target", "failure", "started"] as const;

/** The known filters of a URL's search; an unknown value is dropped. */
export function readFilters(search: Record<string, unknown>): RunsFilterValues {
  const { engine, source, workflow, target, failure, started } = search;
  const text = (v: unknown): v is string => typeof v === "string" && v !== "";
  const has = (table: object, v: unknown): v is string => typeof v === "string" && Object.hasOwn(table, v);
  return {
    ...(has(ENGINES, engine) && { engine: engine as RunsFilterValues["engine"] }),
    ...(has(SOURCES, source) && { source: source as RunsFilterValues["source"] }),
    ...(text(workflow) && { workflow }),
    ...(has(SCOPES, target) && { target: target as RunsFilterValues["target"] }),
    ...(text(failure) && { failure }),
    ...((has(PERIODS, started) || (text(started) && DAY.test(started) && !Number.isNaN(+midnight(started)))) && { started: started as string }),
  };
}

/** The filters as `GET /runs` takes them: `started` becomes `since` and `until`. */
export function serverFilters({ started, ...rest }: RunsFilterValues, now = Date.now()): RunsFilter {
  if (!started) return rest;
  if (DAY.test(started)) return { ...rest, since: midnight(started).toISOString(), until: midnight(started, 1).toISOString() };
  return { ...rest, since: new Date(now - PERIODS[started].ms).toISOString() };
}

const dayLabel = (day: string) => midnight(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

type Facet = "engine" | "source" | "workflow" | "target" | "failure";
const FACETS: Facet[] = ["engine", "source", "workflow", "target", "failure"];

/** The values each filter offers, with their counts over every run: read once the filters show. */
function useFacets(): Partial<Record<Facet, Summary["groups"]>> {
  const [facets, setFacets] = useState<Partial<Record<Facet, Summary["groups"]>>>({});
  useEffect(() => {
    const controller = new AbortController();
    for (const by of FACETS) {
      runsSummary({ group_by: by }, controller.signal).then(
        (s) => setFacets((was) => ({ ...was, [by]: s.groups })),
        () => {}, // the filter keeps the choices it knows
      );
    }
    return () => controller.abort();
  }, []);
  return facets;
}

/** The filter fields. `scoped`: runs of one step can exist here. A filter with a single value is not
 * offered, unless it is set. */
export function RunsFilters({
  values,
  scoped,
  onChange,
  onClear,
}: {
  values: RunsFilterValues;
  scoped: boolean;
  onChange: (change: RunsFilterValues) => void;
  onClear?: () => void;
}) {
  const facets = useFacets();
  const options = (by: Facet, label: (key: string) => string) => {
    const groups = facets[by] ?? [];
    const chosen = values[by];
    const known = chosen && !groups.some((g) => g.key === chosen) ? [{ key: chosen, count: 0 }, ...groups] : groups;
    return known.map((g) => ({ value: g.key, label: facets[by] ? `${label(g.key)} (${g.count})` : label(g.key) }));
  };
  const offered = (by: Facet) => !!values[by] || (facets[by]?.length ?? 0) > 1;
  const select = (key: "engine" | "source" | "failure", label: string, all: string, name: (k: string) => string) =>
    (offered(key) || (key === "failure" && !!facets.failure?.length)) && (
      <NativeSelect
        size="xs"
        label={label}
        value={values[key] ?? ""}
        onChange={(e) => onChange({ [key]: e.currentTarget.value || undefined })}
        data={[{ value: "", label: all }, ...options(key, name)]}
      />
    );
  return (
    <div className="sp-runs-filters" role="group" aria-label="Run filters">
      {select("engine", "Engine", "Any engine", (k) => ENGINES[k as keyof typeof ENGINES] ?? k)}
      {select("source", "Catalog", "Any catalog", (k) => SOURCES[k as keyof typeof SOURCES] ?? k)}
      {offered("workflow") && (
        <Select
          size="xs"
          label="Pipeline"
          className="sp-runs-filter-wide"
          placeholder="Any pipeline"
          searchable
          clearable
          limit={100}
          nothingFoundMessage="No pipeline has this name"
          value={values.workflow ?? null}
          onChange={(value) => onChange({ workflow: value ?? undefined })}
          data={options("workflow", (k) => k)}
          comboboxProps={{ width: 380, position: "bottom-start" }}
        />
      )}
      {(scoped || values.target || facets.target?.some((g) => g.key !== "none")) && (
        <NativeSelect
          size="xs"
          label="Scope"
          value={values.target ?? ""}
          onChange={(e) => onChange({ target: (e.currentTarget.value || undefined) as RunsFilterValues["target"] })}
          data={[{ value: "", label: "Any scope" }, ...Object.entries(SCOPES).map(([value, label]) => ({ value, label }))]}
        />
      )}
      {select("failure", "Failure", "Any failure", (k) => {
        const word = classWord(k);
        return word[0].toUpperCase() + word.slice(1);
      })}
      <NativeSelect
        size="xs"
        label="Created"
        value={values.started ?? ""}
        onChange={(e) => onChange({ started: e.currentTarget.value || undefined })}
        data={[
          { value: "", label: "Any time" },
          ...Object.entries(PERIODS).map(([value, p]) => ({ value, label: p.label })),
          ...(values.started && DAY.test(values.started) ? [{ value: values.started, label: dayLabel(values.started) }] : []),
        ]}
      />
      {onClear && FILTER_KEYS.some((k) => values[k]) && (
        <Button variant="subtle" size="xs" leftSection={<Icon name="cross" size="button" />} onClick={onClear}>
          Clear filters
        </Button>
      )}
    </div>
  );
}
