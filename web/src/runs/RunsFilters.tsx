import { Button, CloseButton, Popover, Radio, TextInput } from "@mantine/core";
import { type ReactNode, forwardRef, useEffect, useState } from "react";
import { type RunsFilter, type Summary, runsSummary } from "../api";
import { Icon } from "../icons";
import { classWord } from "./stateWord";

// The Runs list's filters (ui-spec §4.3, revised 2027-01-02): each one is asked of the server and
// kept in the URL, so it holds over every page, not the rows on screen. They live in one sheet behind
// one button (board Proposal-RunsList-A, option A); the chips under the toolbar say what is set.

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
type FilterKey = (typeof FILTER_KEYS)[number];

const TITLES: Record<FilterKey, string> = { started: "Created", engine: "Engine", source: "Catalog", target: "Scope", failure: "Failure", workflow: "Pipeline" };

/** A filter's value as the page writes it. */
function valueLabel(key: FilterKey, value: string): string {
  if (key === "engine") return ENGINES[value as keyof typeof ENGINES] ?? value;
  if (key === "source") return SOURCES[value as keyof typeof SOURCES] ?? value;
  if (key === "target") return SCOPES[value as keyof typeof SCOPES] ?? value;
  if (key === "started") return PERIODS[value]?.label ?? dayLabel(value);
  if (key === "failure") {
    const word = classWord(value);
    return word[0].toUpperCase() + word.slice(1);
  }
  return value;
}

/** The values each filter offers, counted under the search, the state and the other filters. */
function useFacets(values: RunsFilterValues, state?: string, q?: string): Partial<Record<Facet, Summary["groups"]>> {
  const [facets, setFacets] = useState<Partial<Record<Facet, Summary["groups"]>>>({});
  const key = JSON.stringify(values);
  useEffect(() => {
    const controller = new AbortController();
    const set = JSON.parse(key) as RunsFilterValues;
    for (const by of FACETS) {
      runsSummary({ group_by: by, state, q: q || undefined, ...serverFilters({ ...set, [by]: undefined }) }, controller.signal).then(
        (s) => setFacets((was) => ({ ...was, [by]: s.groups })),
        () => {}, // the filter keeps the choices it knows
      );
    }
    return () => controller.abort();
  }, [key, state, q]);
  return facets;
}

interface FieldsProps {
  values: RunsFilterValues;
  /** The state filter and the search, which the counts follow. */
  state?: string;
  q?: string;
  onChange: (change: RunsFilterValues) => void;
}

/** A pipeline in the narrow list: its own name first, then whose it is. */
function PipelineName({ whole }: { whole: string }) {
  const cut = /^[./~]/.test(whole) ? 0 : whole.lastIndexOf("/") + 1;
  return (
    <span title={whole}>
      {whole.slice(cut)}{" "}
      {cut > 0 && <span className="sp-facet-owner">{whole.slice(0, cut - 1)}</span>}
    </span>
  );
}

/** One filter: its name, Clear when it is set, and its values as radio buttons with their counts. */
function Choices({ name, value, options, onChange, children }: { name: FilterKey; value?: string; options: { value: string; count?: number }[]; onChange: FieldsProps["onChange"]; children?: ReactNode }) {
  const title = TITLES[name];
  return (
    <div className="sp-facet">
      {value && (
        <button type="button" className="sp-facet-clear" aria-label={`Clear ${title}`} onClick={() => onChange({ [name]: undefined })}>
          Clear
        </button>
      )}
      <Radio.Group label={title} value={value ?? ""} onChange={(v) => onChange({ [name]: v })} classNames={{ label: "sp-facet-title" }}>
        {children}
        <div className="sp-facet-values">
          {options.map((o) => (
            <Radio
              key={o.value}
              size="xs"
              value={o.value}
              className="sp-facet-value"
              data-none={o.count === 0 || undefined}
              label={
                <>
                  <span className="sp-facet-name">{name === "workflow" ? <PipelineName whole={o.value} /> : valueLabel(name, o.value)}</span>{" "}
                  {o.count !== undefined && <span className="sp-facet-count">{o.count}</span>}
                </>
              }
            />
          ))}
        </div>
      </Radio.Group>
    </div>
  );
}

const PIPELINES_SHOWN = 100;

/** Every filter, in columns. A filter that offers nothing to choose is left out, unless it is set. */
export function RunsFilterFields({ values, state, q, onChange }: FieldsProps) {
  const facets = useFacets(values, state, q);
  const [find, setFind] = useState("");
  const options = (by: Facet) => {
    const groups = facets[by] ?? [];
    const chosen = values[by];
    return (chosen && !groups.some((g) => g.key === chosen) ? [{ key: chosen, count: 0 }, ...groups] : groups).map((g) => ({ value: g.key, count: g.count }));
  };
  const offered = (by: Facet, least = 1) => !!values[by] || (facets[by]?.length ?? 0) > least;
  const pipelines = options("workflow").sort((a, b) => b.count - a.count);
  const found = pipelines.filter((o) => o.value.toLowerCase().includes(find.trim().toLowerCase()));
  // "Single steps" is both kinds together: offered when both exist, or when a link set it
  const steps = options("target");
  const both = steps.some((o) => o.value === "module") && steps.some((o) => o.value === "rule");
  const scope = values.target === "any" || !both ? steps : [...steps, { value: "any", count: steps.filter((o) => o.value !== "none").reduce((n, o) => n + o.count, 0) }];
  const day = values.started && DAY.test(values.started) ? [{ value: values.started }] : [];
  return (
    <div className="sp-facets" role="group" aria-label="Run filters">
      <div className="sp-facet-col">
        <Choices name="started" value={values.started} options={[...Object.keys(PERIODS).map((value) => ({ value })), ...day]} onChange={onChange} />
        {offered("engine") && <Choices name="engine" value={values.engine} options={options("engine")} onChange={onChange} />}
      </div>
      {(offered("source") || offered("target")) && (
        <div className="sp-facet-col">
          {offered("source") && <Choices name="source" value={values.source} options={options("source").sort((a, b) => b.count - a.count)} onChange={onChange} />}
          {offered("target") && <Choices name="target" value={values.target} options={scope} onChange={onChange} />}
        </div>
      )}
      {offered("failure", 0) && (
        <div className="sp-facet-col">
          <Choices name="failure" value={values.failure} options={options("failure").sort((a, b) => b.count - a.count)} onChange={onChange} />
        </div>
      )}
      {offered("workflow") && (
        <div className="sp-facet-col sp-facet-wide">
          <Choices name="workflow" value={values.workflow} options={found.slice(0, PIPELINES_SHOWN)} onChange={onChange}>
            {pipelines.length > 8 && (
              <TextInput size="xs" type="search" aria-label="Find a pipeline" placeholder={`Find among ${pipelines.length} pipelines`} leftSection={<Icon name="search" />} value={find} onChange={(e) => setFind(e.currentTarget.value)} />
            )}
            {!found.length && <p className="sp-facet-none">No pipeline has this name.</p>}
            {found.length > PIPELINES_SHOWN && <p className="sp-facet-none">The first {PIPELINES_SHOWN}: type to find the others.</p>}
          </Choices>
        </div>
      )}
    </div>
  );
}

/** How many filters are set, as the button's badge. */
export const filtersSet = (values: RunsFilterValues): number => FILTER_KEYS.filter((k) => values[k]).length;

const NO_FILTERS: RunsFilterValues = Object.fromEntries(FILTER_KEYS.map((k) => [k, undefined]));

/** The "Filter" button, with how many are set; the sheet is placed from its ref. */
const FilterButton = forwardRef<HTMLButtonElement, { set: number; opened: boolean; onClick: () => void }>(function FilterButton({ set, opened, onClick, ...rest }, ref) {
  return (
    <Button
      ref={ref}
      variant={set ? "light" : "default"}
      className="sp-filter-button"
      aria-label={set ? `Filter, ${set} set` : undefined}
      aria-haspopup="dialog"
      aria-expanded={opened}
      leftSection={<Icon name="filter" size="button" />}
      rightSection={set ? <span className="sp-filter-set">{set}</span> : undefined}
      {...rest}
      onClick={onClick}
    >
      Filter
    </Button>
  );
});

/** The filters' sheet under its button; the list follows each choice. On the phone only the button:
 * the page opens its bottom sheet. */
export function RunsFilterMenu({ values, state, q, onChange, matching, phone, opened, onOpened }: FieldsProps & { matching: string; phone: boolean; opened: boolean; onOpened: (open: boolean) => void }) {
  const set = filtersSet(values);
  const button = <FilterButton set={set} opened={opened} onClick={() => onOpened(!opened)} />;
  if (phone) return button;
  return (
    <Popover opened={opened} onChange={onOpened} position="bottom-start" trapFocus returnFocus shadow="lg" withinPortal>
      <Popover.Target>{button}</Popover.Target>
      <Popover.Dropdown className="sp-filter-sheet">
        <RunsFilterFields values={values} state={state} q={q} onChange={onChange} />
        <div className="sp-filter-foot">
          <strong role="status">{matching}</strong>
          {set > 0 && (
            <Button variant="subtle" size="xs" onClick={() => onChange(NO_FILTERS)}>
              Clear all
            </Button>
          )}
          <Button variant="filled" size="xs" onClick={() => onOpened(false)}>
            Done
          </Button>
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

/** What is set, one chip a filter, each removable; nothing when none is. */
export function FilterChips({ values, onChange }: Pick<FieldsProps, "values" | "onChange">) {
  const set = FILTER_KEYS.filter((k) => values[k]);
  if (!set.length) return null;
  return (
    <div className="sp-filter-chips" role="group" aria-label="Filters set">
      {set.map((k) => (
        <span key={k} className="sp-filter-chip">
          <span>{TITLES[k]}</span>
          <b title={valueLabel(k, values[k]!)}>{valueLabel(k, values[k]!)}</b>
          <CloseButton size="sm" iconSize={16} aria-label={`Remove ${TITLES[k]}: ${valueLabel(k, values[k]!)}`} onClick={() => onChange({ [k]: undefined })} />
        </span>
      ))}
      <Button variant="subtle" size="xs" onClick={() => onChange(NO_FILTERS)}>
        Clear all
      </Button>
    </div>
  );
}
