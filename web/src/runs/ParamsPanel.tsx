import { Button } from "@mantine/core";
import { useEffect, useId, useState } from "react";
import { type Inspected, type RunDetail, inspect } from "../api";
import { Icon, type IconName, groupIcon } from "../icons";
import { type Field, type Section, effectiveDefault, schemaFields } from "../launch/schemaFields";
import { EmptyState } from "../shell/States";
import { Toolbar, ToolbarSearch } from "../shell/Toolbar";
import { IconChip, Tag } from "../shell/ui";
import { CopyButton, useCopyStatus } from "./CopyMenu";
import { plural } from "./stateWord";
import "./params.css";

// The run's Parameters tab (ui-spec §12.6, §12.7; UI-10; board Proposal-Params-I): the schema's
// groups as folding sections, each with its icon and "n changed"; in a group the changed values
// first, their default beside them, struck. "Changed only" (a switch, on by default when anything
// changed) hides the defaults. Values are typed: on/off chips, an enum as a chip, a path in mono
// with Copy, a number right-aligned. A value no field holds goes to "Not in the schema".
// The values are those the run used (`params_resolved`), the ones changed at launch first; when
// none was recorded, those set at launch, and the reason.

export type ParamKind = "boolean" | "number" | "enum" | "path" | "text" | "json" | "unset";

/** One parameter: its dotted key, the value the run used, and, when the schema knows the field,
 * its default and whether the launch changed it. */
export interface ParamRow {
  key: string;
  value: unknown;
  kind: ParamKind;
  changed: boolean;
  /** The effective default; absent when the field has none, or the schema does not know it. */
  default?: unknown;
  /** A used value that the run's `--configfile` set, not the launch form. */
  fromFile?: boolean;
}

export interface ParamGroup {
  id: string;
  title: string;
  icon: IconName;
  rows: ParamRow[];
  /** Values the schema holds no field for (or every value, without a schema). */
  outside?: boolean;
}

export const NOT_IN_SCHEMA = "Not in the schema";

const PATH_FORMATS = new Set(["file-path", "directory-path", "path", "file-path-pattern"]);
const PATH_LIKE = /^(\/|~\/|\.\.?\/|[a-z][a-z0-9+.-]*:\/\/)/i;

const valueAt = (params: Record<string, unknown>, path: string[]): unknown =>
  path.reduce<unknown>((at, part) => (at !== null && typeof at === "object" && !Array.isArray(at) && Object.hasOwn(at, part) ? (at as Record<string, unknown>)[part] : undefined), params);

export const valueText = (value: unknown): string => (value === undefined || value === null ? "not set" : typeof value === "string" ? value : JSON.stringify(value));

/** How a value shows: by its JavaScript type first, then the field's type and format. */
export function paramKind(value: unknown, field?: Pick<Field, "type" | "format">): ParamKind {
  if (value === undefined || value === null || value === "") return "unset";
  if (typeof value === "boolean") return "boolean";
  if (typeof value === "number") return "number";
  if (field?.type === "enum" && typeof value !== "object") return "enum";
  if (typeof value === "string") return (field?.format && PATH_FORMATS.has(field.format)) || PATH_LIKE.test(value) ? "path" : "text";
  return "json";
}

const isMap = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The values of `value` under `path` that no field of `fields` holds, by dotted key. */
function unheld(value: unknown, path: string[], fields: Set<string>): [string, unknown][] {
  const key = path.join(".");
  if (fields.has(key)) return [];
  const prefix = `${key}.`;
  if (![...fields].some((f) => f.startsWith(prefix)) || !isMap(value)) return [[key, value]];
  return Object.entries(value).flatMap(([k, v]) => unheld(v, [...path, k], fields));
}

/** The run's parameters in the schema's groups (Launch's sections), changed values first in each.
 * A value no field holds goes to "Not in the schema"; without a schema, one group of every value.
 * `params` are those set at launch; `used`, when recorded, the whole configuration the run used. */
export function paramGroups(params: RunDetail["params"], sections: Section[], defaults?: Inspected["defaults"], used?: RunDetail["params_resolved"]): ParamGroup[] {
  const values: Record<string, unknown> = used?.values ?? params;
  const fromFile = (key: string) => (used?.origins[key.split(".")[0]] === "config_file" ? { fromFile: true } : {});
  const first = (rows: ParamRow[]) => [...rows.filter((r) => r.changed), ...rows.filter((r) => !r.changed)];
  // without a field, nothing is a default: "changed" is only what was set at launch among the used
  const loose = (key: string, value: unknown): ParamRow => ({ key, value, kind: paramKind(value), changed: !!used && valueAt(params, key.split(".")) !== undefined, ...fromFile(key) });
  const all = first(Object.entries(values).map(([key, value]) => loose(key, value)));
  if (!sections.length) return all.length ? [{ id: "set", title: "Parameters", icon: "sliders", rows: all, outside: true }] : [];
  const fields = new Set(sections.flatMap((s) => s.fields.map((f) => f.path.join("."))));
  const held = new Set(sections.flatMap((s) => s.fields.map((f) => f.path[0])));
  const groups: ParamGroup[] = sections.map((section, i) => {
    const rows = section.fields.map((field): ParamRow => {
      const set = valueAt(params, field.path);
      const value = used ? (valueAt(values, field.path) ?? set) : set;
      const fallback = effectiveDefault(field, defaults);
      const changed = set !== undefined && !same(set, fallback?.value);
      const shown = value === undefined ? fallback?.value : value;
      return { key: field.key, value: shown, kind: paramKind(shown, field), changed, ...(fallback ? { default: fallback.value } : {}), ...(value === undefined ? {} : fromFile(field.key)) };
    });
    return { id: `g${i}`, title: section.title, icon: groupIcon(section.icon), rows: first(rows) };
  });
  const outside = first(
    Object.entries(values).flatMap(([key, value]) => {
      if (!held.has(key)) return [loose(key, value)];
      return used ? unheld(value, [key], fields).map(([k, v]) => loose(k, v)) : [];
    }),
  );
  if (outside.length) groups.push({ id: "outside", title: NOT_IN_SCHEMA, icon: "alert", rows: outside, outside: true });
  return groups;
}

// --- Copies ---------------------------------------------------------------------------------

const PLAIN_KEY = /^[A-Za-z_][\w.-]*$/;
const PLAIN_TEXT = /^[A-Za-z0-9_/.~+-][\w /.,~+@=-]*$/;
const YAML_WORDS = /^(true|false|yes|no|on|off|y|n|null|~)$/i;
const NUMBERISH = /^[-+]?(\d[\d_]*)?\.?\d*([eE][-+]?\d+)?$|^0x|^\.(inf|nan)$/i;

const yamlKey = (key: string) => (PLAIN_KEY.test(key) && !YAML_WORDS.test(key) ? key : JSON.stringify(key));
function yamlScalar(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "string") return String(value);
  const plain = PLAIN_TEXT.test(value) && !value.endsWith(" ") && !YAML_WORDS.test(value) && !NUMBERISH.test(value);
  return plain ? value : JSON.stringify(value); // a JSON string is a YAML double-quoted scalar
}
const empty = (v: unknown) => (Array.isArray(v) ? v.length === 0 : isMap(v) && Object.keys(v).length === 0);

function yamlLines(value: unknown, pad: string): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((item) => ((isMap(item) || Array.isArray(item)) && !empty(item) ? [`${pad}-`, ...yamlLines(item, `${pad}  `)] : [`${pad}- ${empty(item) ? JSON.stringify(item) : yamlScalar(item)}`]));
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, v]) =>
    (isMap(v) || Array.isArray(v)) && !empty(v) ? [`${pad}${yamlKey(key)}:`, ...yamlLines(v, `${pad}  `)] : [`${pad}${yamlKey(key)}: ${empty(v) ? JSON.stringify(v) : yamlScalar(v)}`],
  );
}

/** The params as a YAML document (`-params-file`, `--configfile`): block style, a string quoted
 * only where YAML would read it as something else. */
export const paramsYaml = (params: Record<string, unknown>): string => `${yamlLines(params, "").join("\n")}\n`;
export const paramsJson = (params: Record<string, unknown>): string => `${JSON.stringify(params, null, 2)}\n`;

// --- Rows -----------------------------------------------------------------------------------

function Value({ row }: { row: ParamRow }) {
  switch (row.kind) {
    case "boolean":
      return <Tag tone={row.value ? "ok" : "neutral"}>{row.value ? "on" : "off"}</Tag>;
    case "enum":
      return <Tag tone="brand" className="sp-mono">{String(row.value)}</Tag>;
    case "unset":
      return <span className="sp-muted">not set</span>;
    default:
      return <span className="sp-mono">{valueText(row.value)}</span>;
  }
}

/** A changed value's default, struck: "default 5", "default off", "no default". */
function Default({ row }: { row: ParamRow }) {
  if (!row.changed) return row.fromFile ? <span className="sp-muted">from a config file</span> : null;
  if (row.default === undefined || row.default === null || row.default === "") return <span className="sp-muted">no default</span>;
  return (
    <>
      <span className="sp-muted">default</span>{" "}
      <s className="sp-mono">{typeof row.default === "boolean" ? (row.default ? "on" : "off") : valueText(row.default)}</s>
    </>
  );
}

function ParamRows({ rows, schema }: { rows: ParamRow[]; schema: boolean }) {
  return (
    <dl className="sp-prm-rows" data-schema={schema || undefined}>
      {rows.map((row) => (
        <div key={row.key} className="sp-prm-row" data-changed={row.changed || undefined} data-default={(schema && !row.changed) || undefined}>
          <dt className="sp-mono">{row.key}</dt>
          <dd className="sp-prm-value" data-kind={row.kind}>
            {row.changed && <span className="sp-sr">changed: </span>}
            <Value row={row} />
          </dd>
          {schema && (
            <dd className="sp-prm-default">
              <Default row={row} />
            </dd>
          )}
          <dd className="sp-prm-act">{row.kind === "path" && <CopyButton text={String(row.value)} label="Copy" name={`Copy ${row.key}`} />}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One group, a folding section: its icon, title and "n changed"; open by default when it holds a
 * change, or while filtering. */
function Group({ group, open, onToggle, schema, used }: { group: ParamGroup; open: boolean; onToggle: () => void; schema: boolean; used: boolean }) {
  const id = useId();
  const changed = group.rows.filter((r) => r.changed).length;
  const rest = group.rows.length - changed;
  return (
    <section className="sp-prm-group" aria-labelledby={`${id}-title`} data-outside={group.outside || undefined}>
      <h4 className="sp-prm-head">
        <button type="button" className="sp-prm-fold" aria-expanded={open} aria-controls={`${id}-body`} onClick={onToggle}>
          <IconChip icon={group.icon} size="sm" section="runs" />
          <span id={`${id}-title`} className="sp-prm-title">
            {group.title}
          </span>{" "}
          <span className="sp-prm-count">
            {group.outside ? (
              used ? plural(group.rows.length, "value", "values") : `${rest} set at launch`
            ) : (
              <>
                {changed > 0 ? <Tag tone="brand">{changed} changed</Tag> : <span>0 changed</span>}
                {rest > 0 && <span>{used ? plural(rest, "other", "others") : plural(rest, "default", "defaults")}</span>}
              </>
            )}
          </span>
          <span className="sp-prm-chev" aria-hidden="true">
            <Icon name="chevronDown" />
          </span>
        </button>
      </h4>
      <div id={`${id}-body`} hidden={!open}>
        {open && <ParamRows rows={group.rows} schema={schema && !group.outside} />}
      </div>
    </section>
  );
}

/** The copies: params.json, and the YAML for `-params-file` (Nextflow) or `--configfile`. */
function Copies({ run }: { run: RunDetail }) {
  const [said, copy] = useCopyStatus();
  const snake = run.workflow.engine === "snakemake";
  const values = run.params_resolved?.values ?? run.params;
  const json = snake ? "config.json" : "params.json";
  const yaml = snake ? "--configfile YAML" : "-params-file YAML";
  return (
    <span className="sp-actions">
      <Button variant="default" size="xs" leftSection={<Icon name="copy" size="button" />} onClick={() => copy({ label: json, what: `the parameters as ${json}`, text: paramsJson(values) })}>
        Copy as {json}
      </Button>
      <Button variant="default" size="xs" leftSection={<Icon name="copy" size="button" />} onClick={() => copy({ label: yaml, what: `the parameters as ${yaml}`, text: paramsYaml(values) })}>
        Copy as {yaml}
      </Button>
      <span role="status" className="sp-muted">
        {said}
      </span>
    </span>
  );
}

const matches = (row: ParamRow, needle: string) => `${row.key} ${valueText(row.value)}`.toLowerCase().includes(needle);

/** The panel from the run and its schema's sections (null: no schema). */
export function ParamsView({ run, sections, defaults }: { run: RunDetail; sections: Section[]; defaults?: Inspected["defaults"] }) {
  const [query, setQuery] = useState("");
  const [changedOnly, setChangedOnly] = useState<boolean | null>(null);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const resolved = run.params_resolved;
  const used = !!resolved;
  const groups = paramGroups(run.params, sections, defaults, resolved);
  const note =
    resolved?.source === "files"
      ? "Merged from the run's config files when the index was rebuilt: what the Snakefile changes in code is not included."
      : used
        ? null
        : run.params_reason;
  if (groups.length === 0)
    return (
      <EmptyState icon="sliders">
        {used ? "The run used no parameter." : "No parameters were set at launch."} {note}
      </EmptyState>
    );

  const schema = sections.length > 0;
  const rows = groups.flatMap((g) => g.rows);
  const changed = rows.filter((r) => r.changed).length;
  const outsideRows = groups.find((g) => g.outside && schema)?.rows ?? [];
  const outside = outsideRows.length;
  const defaultsCount = rows.length - changed - outsideRows.filter((r) => !r.changed).length;
  const others = (n: number) => (used ? plural(n, "other value", "other values") : plural(n, "default", "defaults"));
  const onlyChanged = schema && (changedOnly ?? changed > 0);
  const needle = query.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, rows: g.rows.filter((r) => (!onlyChanged || r.changed || g.outside) && (!needle || matches(r, needle))) }))
    .filter((g) => g.rows.length > 0);
  const hiddenGroups = groups.length - shown.length;
  const count = shown.reduce((n, g) => n + g.rows.length, 0);
  const meta = needle
    ? `${count} of ${rows.length}`
    : !schema
      ? used
        ? `${plural(rows.length, "value", "values")} used · ${changed} set at launch`
        : `${rows.length} set at launch`
      : [`${changed} changed`, outside ? `${outside} not in the schema` : null, `${others(defaultsCount)}${onlyChanged ? " hidden" : ""}`].filter(Boolean).join(" · ");
  const isOpen = (g: ParamGroup) => opened[g.id] ?? (!!needle || onlyChanged || !schema || g.outside || g.rows.some((r) => r.changed));

  return (
    <section className="sp-runs" aria-label="Parameters">
      <Toolbar
        label="Parameters tools"
        search={<ToolbarSearch label="Filter the parameters" value={query} onChange={setQuery} />}
        filters={
          schema && (
            <button type="button" role="switch" aria-checked={onlyChanged} className="sp-prm-switch" onClick={() => setChangedOnly(!onlyChanged)}>
              <span className="sp-prm-track" aria-hidden="true" />
              Changed only
            </button>
          )
        }
        actions={<Copies run={run} />}
      />
      <div className="sp-card sp-params-card">
        <header className="sp-panel-head">
          <span className="sp-panel-title">
            <IconChip icon="sliders" size="sm" section="runs" />
            <h3>Parameters</h3>
          </span>
          <span className="sp-muted">{meta}</span>
        </header>
        {note && <p className="sp-prm-hidden sp-muted">{note}</p>}
        {shown.length === 0 ? (
          <EmptyState icon="search">{needle ? "No parameter matches this filter." : used ? "Nothing was changed at launch." : "Nothing changed: every value is the pipeline's default."}</EmptyState>
        ) : schema ? (
          shown.map((g) => <Group key={g.id} group={g} used={used} schema open={isOpen(g)} onToggle={() => setOpened({ ...opened, [g.id]: !isOpen(g) })} />)
        ) : (
          <ParamRows rows={shown[0].rows} schema={false} />
        )}
        {onlyChanged && !needle && hiddenGroups + defaultsCount > 0 && (
          <p className="sp-prm-hidden sp-muted">
            {hiddenGroups > 0 ? `${plural(hiddenGroups, "group", "groups")} with nothing changed and ` : ""}
            {others(defaultsCount)} are hidden.{" "}
            <button type="button" className="sp-link-button" onClick={() => setChangedOnly(false)}>
              Show all
            </button>
          </p>
        )}
      </div>
    </section>
  );
}

/** The panel for a run: reads the schema of the revision the run launched (`workflows:inspect`). */
export function ParamsPanel({ run }: { run: RunDetail }) {
  const [schema, setSchema] = useState<{ sections: Section[]; defaults?: Inspected["defaults"] } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    // the schema of the revision the run launched, not the pipeline's current one
    inspect(run.workflow.location, run.workflow.revision ?? null, controller.signal, null, undefined, run.profiles.join(",") || null)
      .then((found) => setSchema({ sections: schemaFields(found.schema, [], run.workflow.engine === "snakemake"), defaults: found.defaults }))
      .catch(() => controller.signal.aborted || setSchema(null)); // no schema: one group of what was set
    return () => controller.abort();
  }, [run.workflow.location, run.workflow.revision, run.workflow.engine, run.profiles.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps
  return <ParamsView run={run} sections={schema?.sections ?? []} defaults={schema?.defaults} />;
}
