import type { JSONSchema } from "../api";

// The launch form from the pipeline's parameter schema (P1 Task 19; ui-spec §4.6): one section per
// nf-core group (`$defs` or `definitions`, in `allOf` order). Without groups (config.schema.yaml, or
// the schema inferred from config/config.yaml): one section of the top-level values, then one per
// nested map, whose fields have dotted keys (`ref.species`, UX-PAR-31). An inferred nested map has
// no `properties`, only its value as `default`: its keys are read from that value.

export type FieldType = "string" | "integer" | "number" | "boolean" | "enum" | "json";

export interface Field {
  /** The dotted path: the field's form key, and the name a 422 gives (`params.<key>`). */
  key: string;
  /** Where the value goes in the params: `["ref", "species"]`. */
  path: string[];
  label: string;
  type: FieldType;
  required: boolean;
  default: unknown;
  help: string | null;
  format: string | null;
  /** api §5.12: where the effective default came from, once the answer's `defaults` are applied. */
  source?: DefaultSource;
  options?: unknown[]; // the raw enum values: an integer enum sends integers (CR-P3T19-02)
  minimum?: number;
  maximum?: number;
  pattern?: string;
  /** nf-core's `mimetype` of a file parameter (`text/csv`): Browse shows it as a hint. */
  mimetype?: string;
}

export interface Section {
  title: string;
  description: string | null;
  /** The group's `fa_icon` (nf-core), mapped to a line icon by `groupIcon`. */
  icon: string | null;
  fields: Field[];
}

type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const SIMPLE = ["string", "integer", "number", "boolean"];
const text = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
/** Keys from the pipeline are data: these would reach `Object.prototype` (SEC-P3PARB-01). */
const UNSAFE = new Set(["__proto__", "constructor", "prototype"]);
/** A record's own value only: an inherited `toString` or `constructor` is not a value. */
export const own = <T>(record: Record<string, T>, key: string): T | undefined =>
  Object.hasOwn(record, key) ? record[key] : undefined;

/** A value's schema, as the server infers it from config/config.yaml (`workflows.py` `_type`). */
function inferred(value: unknown): Obj {
  const type =
    typeof value === "boolean" ? "boolean"
    : Number.isInteger(value) ? "integer"
    : typeof value === "number" ? "number"
    : typeof value === "string" ? "string"
    : Array.isArray(value) ? "array"
    : "object";
  return { type, default: value };
}

/** A map's own properties, or, for an inferred map, those of its default value. */
function propertiesOf(prop: Obj): Obj | null {
  if (isObj(prop.properties)) return prop.properties;
  if (prop.type === "object" && isObj(prop.default) && Object.keys(prop.default).length) {
    return Object.fromEntries(Object.entries(prop.default).map(([k, v]) => [k, inferred(v)]));
  }
  return null;
}

function field(path: string[], prop: Obj, required: boolean): Field {
  const enumValues = Array.isArray(prop.enum) ? prop.enum : null;
  const type = enumValues
    ? "enum"
    : SIMPLE.includes(prop.type as string)
      ? (prop.type as FieldType)
      : "json";
  const key = path.join(".");
  return {
    key,
    path,
    label: key,
    type,
    required,
    default: prop.default,
    help: text(prop.help_text) ?? text(prop.description),
    format: text(prop.format),
    ...(enumValues ? { options: enumValues } : {}),
    ...(num(prop.minimum) !== undefined ? { minimum: num(prop.minimum) } : {}),
    ...(num(prop.maximum) !== undefined ? { maximum: num(prop.maximum) } : {}),
    ...(typeof prop.pattern === "string" ? { pattern: prop.pattern } : {}),
    ...(typeof prop.mimetype === "string" ? { mimetype: prop.mimetype } : {}),
  };
}

/** The fields of a map, its nested maps flattened to dotted keys when `nest`. An unsafe key is
 * left out and its dotted path pushed to `skipped`, for the form to name. `also`: keys required
 * from outside the map (an nf-core schema's top-level `required`, which names grouped keys). */
function fields(group: Obj, prefix: string[], nest: boolean, skipped: string[], also: unknown[] = []): Field[] {
  const required = [...(Array.isArray(group.required) ? group.required : []), ...also];
  const props = propertiesOf(group) ?? {};
  const parentDefault = isObj(group.default) ? group.default : {};
  return Object.entries(props).flatMap(([key, p]) => {
    const path = [...prefix, key];
    if (UNSAFE.has(key)) {
      skipped.push(path.join("."));
      return [];
    }
    if (!isObj(p) || p.hidden === true) return [];
    const prop = p.default === undefined && Object.hasOwn(parentDefault, key) ? { ...p, default: parentDefault[key] } : p;
    if (nest && propertiesOf(prop)) return fields(prop, path, true, skipped);
    return [field(path, prop, required.includes(key))];
  });
}

/** `nest` (Snakemake only, CR-P3PARB-02): a schema without groups gets one section per nested
 * map; otherwise a map stays one JSON field. Two fields with the same dotted key (`a.b` and `a`→`b`)
 * keep the first, and the second goes to `skipped` (SEC-P3PARB-03). */
export function schemaFields(schema: JSONSchema | null, skipped: string[] = [], nest = false): Section[] {
  const seen = new Set<string>();
  const unique = (list: Field[]) =>
    list.filter((f) => {
      if (!seen.has(f.key)) return seen.add(f.key);
      skipped.push(f.key);
      return false;
    });
  const section = (title: string, group: Obj, prefix: string[], nested: boolean, also: unknown[] = []): Section => ({
    title,
    description: text(group.description),
    icon: text(group.fa_icon),
    fields: unique(fields(group, prefix, nested, skipped, also)),
  });
  if (!schema) return [];
  const defs = isObj(schema.$defs) ? schema.$defs : isObj(schema.definitions) ? schema.definitions : null;
  const sections: Section[] = [];
  if (defs) {
    const refs = (Array.isArray(schema.allOf) ? schema.allOf : [])
      .map((a) => (isObj(a) && typeof a.$ref === "string" ? a.$ref.split("/").pop() : undefined))
      .filter((name): name is string => !!name && Object.hasOwn(defs, name));
    const names = [...new Set([...refs, ...Object.keys(defs)])];
    for (const name of names) {
      const group = defs[name];
      const top = Array.isArray(schema.required) ? schema.required : [];
      if (isObj(group)) sections.push(section(String(group.title ?? name), group, [], false, top));
    }
    if (isObj(schema.properties)) sections.push({ ...section("Other parameters", schema, [], false), description: null });
    return sections.filter((s) => s.fields.length > 0);
  }
  if (!isObj(schema.properties)) return [];
  const props = schema.properties;
  const maps = nest ? Object.keys(props).filter((k) => !UNSAFE.has(k) && isObj(props[k]) && propertiesOf(props[k] as Obj)) : [];
  const top = { ...schema, properties: Object.fromEntries(Object.entries(props).filter(([k]) => !maps.includes(k))) };
  sections.push({ ...section("Parameters", top, [], false), description: null, icon: null });
  for (const key of maps) {
    const map = props[key] as Obj;
    sections.push(section(key, map, [key], true));
  }
  return sections.filter((s) => s.fields.length > 0);
}

// --- The effective defaults (api §5.12): what each field shows before the user types ---------------

export type DefaultSource = "schema" | "config" | "profile" | "params_file";

/** One entry of the inspect answer's `defaults`: the value and the source it comes from. */
export interface EffectiveDefault {
  value: unknown;
  source: DefaultSource;
}

/** A field's effective default (api §5.12): the sources' value at the field's path inside its
 * top-level name, else the field's own schema default; null when no source and no default. */
export function effectiveDefault(field: Field, defaults: Record<string, EffectiveDefault> | null | undefined): EffectiveDefault | null {
  const entry = defaults ? own(defaults, field.path[0]) : undefined;
  if (entry) {
    let at: unknown = entry.value;
    for (const part of field.path.slice(1)) at = isObj(at) ? own(at, part) : undefined;
    if (at !== undefined) return { value: at, source: entry.source };
  }
  return field.default === undefined ? null : { value: field.default, source: "schema" };
}

/** The source's words under the field, as the spec writes them ("from profile test", or "from
 * the chosen profile" with several profiles, api §5.12). */
export function sourceHint(source: DefaultSource, profiles: string[]): string {
  return source === "profile" ? (profiles.length === 1 ? `from profile ${profiles[0]}` : "from the chosen profile")
    : source === "config" ? "from the pipeline's config"
    : source === "params_file" ? "from the params file"
    : "schema default";
}

/** What a field's input shows when the form prefills the effective defaults: the user's value,
 * else the default as the input takes it (a string as it is, the rest as JSON). */
export function shownValue(field: Field, value: string | boolean | undefined): string | boolean | undefined {
  if (value !== undefined) return value;
  if (field.type === "boolean") return typeof field.default === "boolean" ? field.default : undefined;
  return field.default === undefined ? undefined : typeof field.default === "string" && field.type !== "json" ? field.default : JSON.stringify(field.default);
}

// --- The params a launch sends (UX-PAR-32: the preview and the request are built here, once) ---

export type Values = Record<string, string | boolean>;
export interface Row {
  key: string;
  value: string;
}

/** The value a field sends, or undefined: an empty field, or a checkbox left at its default. A
 * JSON field that does not parse throws; Launch refuses it first. */
export function paramValue(field: Field, value: string | boolean | undefined): unknown {
  if (field.type === "boolean") return value === undefined || value === (field.default === true) ? undefined : value;
  if (field.type === "enum") return value ? field.options?.find((o) => String(o) === value) : undefined;
  const typed = typeof value === "string" ? value.trim() : "";
  if (typed === "") return undefined;
  if (field.type === "integer" || field.type === "number") {
    return Number.isFinite(Number(typed)) ? Number(typed) : typed; // the server says what is wrong
  }
  if (field.type === "json") return JSON.parse(typed);
  return typed;
}

// --- The client check before Launch (Thomas, 2026-10-31, todo.md UI; P1 Task 32) ---------------

export const REQUIRED = "Required: give a value.";
const INTEGER = /^[+-]?\d+$/;
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** A JSON Schema `pattern` as a RegExp, unanchored as the spec reads it, without the `u` flag so
 * the identity escapes many schemas use (`\@`) still compile; null when the browser cannot compile
 * it (a Python- or PCRE-only form such as `(?i)`): the server checks it then. */
function compiled(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

/** What is wrong with a field's value, in words, or null. An empty optional field is valid; the
 * server still checks every value (this check only helps). */
export function checkValue(field: Field, value: string | boolean | undefined): string | null {
  if (field.type === "boolean") return value === undefined || typeof value === "boolean" ? null : "Must be true or false.";
  const typed = typeof value === "string" ? value.trim() : "";
  if (typed === "") return field.required ? REQUIRED : null;
  if (field.type === "json") {
    try {
      JSON.parse(typed);
    } catch {
      return "Not valid JSON.";
    }
    return null;
  }
  if (field.type === "enum") {
    const options = field.options ?? [];
    return options.some((o) => String(o) === typed) ? null : `Must be one of: ${options.map(String).join(", ")}.`;
  }
  if (field.type === "integer" && !INTEGER.test(typed)) return "Must be a whole number, such as 10.";
  if (field.type === "number" && !NUMBER.test(typed)) return "Must be a number, such as 0.5.";
  if (field.type === "integer" || field.type === "number") {
    const n = Number(typed);
    if (field.minimum !== undefined && n < field.minimum) return `Must be at least ${field.minimum}.`;
    if (field.maximum !== undefined && n > field.maximum) return `Must be at most ${field.maximum}.`;
  }
  if (field.type === "string" && field.pattern !== undefined && compiled(field.pattern)?.test(typed) === false) {
    return `Must match the pattern ${field.pattern}.`;
  }
  return null;
}

/** True when the field sends a value that differs from its default ("changed"). */
export function isChanged(field: Field, value: string | boolean | undefined): boolean {
  try {
    const sent = paramValue(field, value);
    return sent !== undefined && JSON.stringify(sent) !== JSON.stringify(field.default);
  } catch {
    return true; // JSON that does not parse yet: not the default
  }
}

/** The params of `POST /runs`: only the values set, nested maps rebuilt from dotted keys, then the
 * name and value rows of a pipeline with no schema. A nested map with one value set is sent whole,
 * its other keys at their defaults: whether Snakemake merges a `--configfile` map key by key into
 * the workflow's own is not checked (CR-P3PARB-04 r2), and a whole map is right either way.
 * `leaves`: only the keys set, for a Snakemake run with an extra config file, whose other keys
 * the map would put back to the pipeline's defaults (api §5.7, CR-P3FU110-SPEC-01). */
export function buildParams(fields: Field[], values: Values, rows: Row[], leaves = false): Record<string, unknown> {
  // null-prototype maps: a key named `__proto__` is an own key, never Object.prototype
  const params: Record<string, unknown> = Object.create(null);
  const sent = new Map(fields.map((f) => [f, paramValue(f, own(values, f.key))]));
  const touched = new Set(fields.filter((f) => !leaves && f.path.length > 1 && sent.get(f) !== undefined).map((f) => f.path[0]));
  for (const field of fields) {
    const set = sent.get(field); // a JSON null typed in is a value, not "unset"
    const value = set !== undefined ? set : touched.has(field.path[0]) && field.path.length > 1 ? field.default : undefined;
    if (value === undefined) continue;
    let at = params;
    for (const part of field.path.slice(0, -1)) at = (at[part] ??= Object.create(null)) as Record<string, unknown>;
    at[field.path[field.path.length - 1]] = value;
  }
  for (const row of rows) if (row.key.trim()) params[row.key.trim()] = row.value;
  return params;
}

// A string YAML reads back as itself, unquoted: no number, boolean or null look-alike (YAML 1.1,
// as PyYAML reads it: yes, no, on, off too), no indicator or space.
const PLAIN = /^[A-Za-z_/][\w./@+-]*$/; // no leading '.': PyYAML reads ".5" as a float (CR-P3PARB-03)
const RESERVED = /^(true|false|yes|no|y|n|on|off|null|~|\.inf|\.nan)$/i;
const scalar = (v: unknown) =>
  typeof v === "string" ? (PLAIN.test(v) && !RESERVED.test(v) ? v : JSON.stringify(v)) : JSON.stringify(v ?? null);

/** The params as YAML, for the Snakemake preview: block maps and lists, two spaces a level. */
export function toYaml(value: unknown, indent = ""): string {
  if (Array.isArray(value)) {
    if (!value.length) return "[]\n";
    // an item that is itself a map or a list stays in flow style: JSON is YAML
    return value.map((v) => `${indent}- ${isObj(v) || Array.isArray(v) ? JSON.stringify(v) : scalar(v)}\n`).join("");
  }
  if (isObj(value)) {
    if (!Object.keys(value).length) return "{}\n";
    return Object.entries(value)
      .map(([k, v]) => {
        const nested = (isObj(v) && Object.keys(v).length) || (Array.isArray(v) && v.length);
        return nested ? `${indent}${scalar(k)}:\n${toYaml(v, `${indent}  `)}` : `${indent}${scalar(k)}: ${toYaml(v, "").trimEnd()}\n`;
      })
      .join("");
  }
  return `${scalar(value)}\n`;
}

/** The form's values for `params` (Copy to a new launch): each field's value at its path, as the
 * field holds it, and the top-level keys no field takes. */
export function valuesFrom(fields: Field[], params: Record<string, unknown>): { values: Values; left: string[] } {
  const values: Values = {};
  for (const field of fields) {
    let at: unknown = params;
    for (const part of field.path) at = isObj(at) ? own(at, part) : undefined;
    if (at === undefined) continue;
    if (field.type === "boolean") {
      if (typeof at === "boolean") values[field.key] = at;
    } else {
      values[field.key] = typeof at === "string" && field.type !== "json" ? at : JSON.stringify(at);
    }
  }
  const taken = new Set(fields.map((f) => f.path[0]));
  return { values, left: Object.keys(params).filter((key) => !taken.has(key)) };
}
