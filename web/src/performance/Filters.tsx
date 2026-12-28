// The Performance page's filters (ui-spec §4.12): native controls in one wrapping row, their values
// from GET /performance/facets; on the phone the same controls in a bottom sheet with Apply.
import { Icon } from "../icons";
import { Button } from "@mantine/core";
import { type ReactNode, useId, useState } from "react";
import type { PerfFacetValue, PerfFacets, RunState } from "../api";
import { Radios } from "../runs/PerformanceControls";
import { engineName, runWord } from "../runs/stateWord";
import { MAX_DAYS, MAX_PICKED, type PerfSearch, RANGES, RANGE_WORDS, type Range, timeZone, windowOf } from "./across";

const RUN_STATES: RunState[] = ["running", "awaiting_review", "paused", "succeeded", "failed", "cancelled"];
const count = (n: number) => n.toLocaleString("en-GB");

/** A `datetime-local` value: the instant in the browser's zone, to the minute. */
const local = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="sp-pf-field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
    </div>
  );
}

function Pick({ label, any, value, options, onChange }: { label: string; any: string; value: string | undefined; options: { value: string; label: string }[]; onChange: (v: string | undefined) => void }) {
  // a value of the URL the facets no longer list stays chosen
  const all = value && !options.some((o) => o.value === value) ? [...options, { value, label: value }] : options;
  return (
    <Field label={label}>
      {(id) => (
        <select id={id} className="sp-pf-input" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
          <option value="">{any}</option>
          {all.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** Several values of one filter: checkboxes behind a button that says how many are chosen. */
function Checks({ label, any, value = [], options, onChange }: { label: string; any: string; value?: string[]; options: PerfFacetValue[]; onChange: (v: string[] | undefined) => void }) {
  const all = [...options, ...value.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, n: 0 }))];
  const summary = value.length === 0 ? any : value.length === 1 ? value[0] : `${value.length} chosen`;
  const full = value.length >= MAX_PICKED;
  return (
    <div className="sp-pf-field">
      <span aria-hidden="true">{label}</span>
      <details
        className="sp-pf-checks"
        onKeyDown={(e) => {
          if (e.key !== "Escape" || !e.currentTarget.open) return;
          e.stopPropagation();
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }}
      >
        <summary className="sp-pf-input" aria-label={`${label}: ${summary}`}>
          {summary}
        <Icon name="chevronDown" />
      </summary>
        <fieldset>
          <legend className="sp-sr">{label}</legend>
          {all.length === 0 && <span className="sp-muted">None in this range</span>}
          {all.map((o) => (
            <label key={o.value}>
              <input
                type="checkbox"
                checked={value.includes(o.value)}
                disabled={full && !value.includes(o.value)}
                onChange={(e) => {
                  const next = e.target.checked ? [...value, o.value] : value.filter((v) => v !== o.value);
                  onChange(next.length ? next : undefined);
                }}
              />
              <span>{o.value}</span>
              <span className="sp-muted">{count(o.n)}</span>
            </label>
          ))}
          {full && <span className="sp-muted">At most {MAX_PICKED}</span>}
        </fieldset>
      </details>
    </div>
  );
}

/** The two instants of a custom range, sent on Apply once they make a window the server takes. */
function Custom({ search, onApply }: { search: PerfSearch; onApply: (since: string, until: string) => void }) {
  const now = windowOf(search);
  const [since, setSince] = useState(() => local(now.since));
  const [until, setUntil] = useState(() => local(now.until));
  const [error, setError] = useState<string | null>(null);
  const reason = useId();
  const apply = () => {
    const from = new Date(since);
    const to = new Date(until);
    const span = to.getTime() - from.getTime();
    if (Number.isNaN(span) || span <= 0) return setError("From must be before To.");
    if (span > MAX_DAYS * 86_400_000) return setError(`At most ${MAX_DAYS} days.`);
    setError(null);
    onApply(from.toISOString(), to.toISOString());
  };
  return (
    <div className="sp-pf-custom">
      {(
        [
          ["From", since, setSince, { max: until }],
          ["To", until, setUntil, { min: since }],
        ] as const
      ).map(([label, value, set, bounds]) => (
        <Field key={label} label={label}>
          {(id) => <input id={id} type="datetime-local" className="sp-pf-input" value={value} {...bounds} aria-invalid={!!error} aria-describedby={reason} onChange={(e) => set(e.target.value)} />}
        </Field>
      ))}
      <Button variant="default" onClick={apply}>
        Apply dates
      </Button>
      <span id={reason} className={error ? "sp-pf-error" : "sp-muted"} role={error ? "alert" : undefined}>
        {error ?? `Times in ${timeZone()}, at most ${MAX_DAYS} days`}
      </span>
    </div>
  );
}

export function FilterFields({ search, facets, onChange }: { search: PerfSearch; facets?: PerfFacets; onChange: (patch: Partial<PerfSearch>) => void }) {
  const [custom, setCustom] = useState(false);
  const dates = custom || !!search.since;
  const values = (list: PerfFacetValue[] = [], name: (v: string) => string = (v) => v) => list.map((o) => ({ value: o.value, label: `${name(o.value)} (${count(o.n)})` }));
  return (
    <div className="sp-pf">
      <Radios<Range | "custom">
        legend="Ended"
        value={dates ? "custom" : (search.range ?? "30d")}
        options={[...(Object.keys(RANGES) as Range[]).map((r) => ({ key: r, label: RANGE_WORDS[r] })), { key: "custom" as const, label: "Custom" }]}
        onChange={(r) => {
          setCustom(r === "custom");
          if (r !== "custom") onChange({ range: r === "30d" ? undefined : r, since: undefined, until: undefined });
        }}
      />
      {dates && <Custom key={`${search.since}:${search.until}`} search={search} onApply={(since, until) => onChange({ range: undefined, since, until })} />}
      <Pick label="Pipeline" any="Any pipeline" value={search.pipeline} options={values(facets?.pipeline)} onChange={(pipeline) => onChange({ pipeline, pipeline_version: undefined, process: undefined })} />
      {search.pipeline && <Pick label="Version" any="Any version" value={search.pipeline_version} options={values(facets?.pipeline_version)} onChange={(pipeline_version) => onChange({ pipeline_version })} />}
      {(search.pipeline || search.process) && <Checks label="Process or rule" any="Any process or rule" value={search.process} options={facets?.process_or_rule ?? []} onChange={(process) => onChange({ process })} />}
      <Checks label="Partition" any="Any partition" value={search.partition} options={facets?.partition ?? []} onChange={(partition) => onChange({ partition })} />
      <Checks label="Environment" any="Any environment" value={search.environment} options={(facets?.environment ?? []).map((e) => ({ value: e.name, n: e.n }))} onChange={(environment) => onChange({ environment })} />
      <Pick label="Engine" any="Any engine" value={search.engine} options={values(facets?.engine, engineName)} onChange={(engine) => onChange({ engine: engine as PerfSearch["engine"] })} />
      <Field label="Job state">
        {(id) => (
          <select id={id} className="sp-pf-input" value={search.state ?? ""} onChange={(e) => onChange({ state: (e.target.value || undefined) as PerfSearch["state"] })}>
            <option value="">Succeeded</option>
            <option value="failed">Failed</option>
            <option value="all">All</option>
          </select>
        )}
      </Field>
      <Pick label="Run state" any="Any run state" value={search.run_state} options={RUN_STATES.map((s) => ({ value: s, label: runWord(s) }))} onChange={(run_state) => onChange({ run_state })} />
    </div>
  );
}
