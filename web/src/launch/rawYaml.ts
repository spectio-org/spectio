import { type Field, type Values, isObj, own } from "./schemaFields";

// Raw YAML editing of a launch's config or params (inputs follow-ups, 2026-12-08): the YAML the
// Settings' raw view shows (`toYaml`) read back, and the form values it means. The reader takes the
// block YAML `toYaml` writes and what people type into it: maps and lists by indentation, plain,
// quoted and flow (JSON) values, comments; anchors, tags and multi-line strings are refused with
// their line. Scalars are read as PyYAML reads them (YAML 1.1: yes/no/on/off are booleans), so the
// file Snakemake gets means what the box showed.

export class YamlError extends Error {
  constructor(
    readonly reason: string,
    readonly line: number,
  ) {
    super(`line ${line}: ${reason}`);
  }
}

interface Line {
  no: number;
  indent: number;
  text: string;
}

const BOOL_TRUE = /^(true|yes|y|on)$/i;
const BOOL_FALSE = /^(false|no|n|off)$/i;
const NULL = /^(null|~)?$/i;
const INT = /^[-+]?(0|[1-9][0-9_]*)$/;
const FLOAT = /^[-+]?(\d[\d_]*)?\.\d+([eE][-+]?\d+)?$|^[-+]?\d[\d_]*(\.\d*)?[eE][-+]?\d+$|^[-+]?\d[\d_]*\.$/;

/** A value's text without a trailing ` # comment` that lies outside quotes. */
function uncomment(text: string): string {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\" && quote === '"') i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "#" && (i === 0 || /\s/.test(text[i - 1]))) return text.slice(0, i).trimEnd();
  }
  return text.trimEnd();
}

function scalar(raw: string, no: number): unknown {
  const t = raw.trim();
  if (t.startsWith('"')) {
    try {
      return JSON.parse(t);
    } catch {
      throw new YamlError("a double-quoted value that does not close", no);
    }
  }
  if (t.startsWith("'")) {
    if (t.length < 2 || !t.endsWith("'")) throw new YamlError("a single-quoted value that does not close", no);
    return t.slice(1, -1).replaceAll("''", "'");
  }
  if (t.startsWith("[") || t.startsWith("{")) {
    try {
      return JSON.parse(t);
    } catch {
      throw new YamlError("a [list] or {map} on one line is read as JSON: quote its strings", no);
    }
  }
  if (/^[&*!|>]/.test(t)) throw new YamlError("anchors, tags and multi-line strings are not read here", no);
  if (NULL.test(t)) return null;
  if (BOOL_TRUE.test(t)) return true;
  if (BOOL_FALSE.test(t)) return false;
  if (INT.test(t)) return Number(t.replaceAll("_", ""));
  if (FLOAT.test(t)) return Number(t.replaceAll("_", ""));
  if (/^[-+]?\.inf$/i.test(t)) return t.startsWith("-") ? -Infinity : Infinity;
  return t;
}

/** `key: rest` split at the first `: ` (or a final `:`) outside quotes; null when not a pair. */
function pair(text: string, no: number): [string, string] | null {
  let at = -1;
  if (text.startsWith('"') || text.startsWith("'")) {
    const end = text.indexOf(text[0], 1);
    if (end < 0) throw new YamlError("a quoted key that does not close", no);
    at = text[end + 1] === ":" ? end + 1 : -1;
  } else {
    const m = /:(\s|$)/.exec(text);
    at = m ? m.index : -1;
  }
  if (at < 0) return null;
  const key = text.slice(0, at).trim();
  return [String(key.startsWith('"') || key.startsWith("'") ? scalar(key, no) : key), text.slice(at + 1).trim()];
}

/** The block of `lines` from `i` at `indent`: a map, a list, or one scalar. */
function block(lines: Line[], i: number, indent: number): [unknown, number] {
  const first = lines[i];
  if (first.text.startsWith("- ") || first.text === "-") {
    const list: unknown[] = [];
    while (i < lines.length && lines[i].indent === indent && (lines[i].text.startsWith("- ") || lines[i].text === "-")) {
      const rest = lines[i].text.slice(1).trim();
      if (rest && pair(rest, lines[i].no) && !/^["'[{]/.test(rest)) {
        throw new YamlError("a map inside a list: write it on one line, as {\"key\": value}", lines[i].no);
      }
      if (rest) {
        list.push(scalar(rest, lines[i].no));
        i++;
      } else if (i + 1 < lines.length && lines[i + 1].indent > indent) {
        const [v, next] = block(lines, i + 1, lines[i + 1].indent);
        list.push(v);
        i = next;
      } else {
        list.push(null);
        i++;
      }
    }
    return [list, i];
  }
  const map: Record<string, unknown> = Object.create(null);
  while (i < lines.length && lines[i].indent === indent) {
    const line = lines[i];
    if (line.text.startsWith("- ")) throw new YamlError("a list item where a key was expected", line.no);
    const kv = pair(line.text, line.no);
    if (!kv) {
      if (Object.keys(map).length === 0 && i === lines.length - 1) return [scalar(line.text, line.no), i + 1];
      throw new YamlError("expected key: value", line.no);
    }
    const [key, rest] = kv;
    if (Object.hasOwn(map, key)) throw new YamlError(`${key} is given twice`, line.no);
    if (rest) {
      map[key] = scalar(rest, line.no);
      i++;
    } else if (i + 1 < lines.length && (lines[i + 1].indent > indent || (lines[i + 1].indent === indent && lines[i + 1].text.startsWith("- ")))) {
      const [v, next] = block(lines, i + 1, lines[i + 1].indent);
      map[key] = v;
      i = next;
    } else {
      map[key] = null;
      i++;
    }
  }
  if (i < lines.length && lines[i].indent > indent) throw new YamlError("indented more than the key above it", lines[i].no);
  return [map, i];
}

/** The YAML text as a value; a YamlError names the first line it cannot read. */
export function readYaml(text: string): unknown {
  const lines: Line[] = [];
  text.split(/\r?\n/).forEach((raw, n) => {
    if (/^\s*\t/.test(raw)) throw new YamlError("a tab in the indentation: use spaces", n + 1);
    const body = uncomment(raw.trimStart());
    if (body === "" || body === "---") return;
    lines.push({ no: n + 1, indent: raw.length - raw.trimStart().length, text: body });
  });
  if (!lines.length) return {};
  const [value, end] = block(lines, 0, lines[0].indent);
  if (end < lines.length) throw new YamlError("indented less than the first key", lines[end].no);
  return value;
}

/** What the raw YAML means for the form: each field's value (unset where it equals the field's
 * default, is gone, or is null outside a JSON field), and the paths no field takes (not applied). */
export function valuesFromYaml(fields: Field[], parsed: unknown): { values: Values; unknown: string[] } {
  if (!isObj(parsed)) return { values: {}, unknown: ["(the top level is not a map)"] };
  const values: Values = {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  for (const field of fields) {
    let at: unknown = parsed;
    for (const part of field.path) at = isObj(at) ? own(at, part) : undefined;
    // gone, at its source's value, or null in a field that is not JSON: unset (the source's value)
    if (at === undefined || same(at, field.default) || (at === null && field.type !== "json")) continue;
    if (field.type === "boolean" && typeof at === "boolean") values[field.key] = at;
    else values[field.key] = typeof at === "string" && field.type !== "json" ? at : JSON.stringify(at);
  }
  const taken = new Set(fields.map((f) => f.path.join("\u0000")));
  const unknown: string[] = [];
  const walk = (value: unknown, path: string[]) => {
    if (path.length && taken.has(path.join("\u0000"))) return;
    if (isObj(value) && Object.keys(value).length) for (const [k, v] of Object.entries(value)) walk(v, [...path, k]);
    else if (path.length) unknown.push(path.join("."));
  };
  walk(parsed, []);
  return { values, unknown };
}
