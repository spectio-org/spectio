import type { Engine } from "../../api";

// The resource helper of config layers (contract "Resource helper (client side, pure)"): one change
// to a process, label or rule written into a config text in the engine's own language. Only the
// line that holds the change is added or replaced; comments and every other line stay as they were,
// and writing the same change twice gives the same text.
//   Nextflow:  process { withName:'STAR_ALIGN' { memory = 60.GB } }   (or withLabel:)
//   Snakemake: set-resources: / set-threads: of a profile's config.yaml, one rule per line.

export interface ResourceChange {
  /** A process name or a label (Nextflow), a rule name (Snakemake). */
  target: string;
  /** Nextflow: `withLabel:` instead of `withName:`. */
  byLabel?: boolean;
  memory_mb?: number;
  time_min?: number;
  cpus?: number;
  partition?: string;
}

/** A line the change wrote, 1-based, as it reads in the new text. */
export interface ChangedLine {
  line: number;
  text: string;
}

/** The text with the change written in. */
export function insertResource(engine: Engine, text: string, change: ResourceChange): string {
  const lines = toLines(text);
  if (engine === "nextflow") nextflow(lines, change);
  else snakemake(lines, change);
  // the text always ends with a newline once it has a line
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** The lines `insertResource` writes, for the helper's preview. */
export function previewResource(engine: Engine, text: string, change: ResourceChange): ChangedLine[] {
  const before = toLines(text);
  const after = toLines(insertResource(engine, text, change));
  return after.flatMap((line, i) => (line !== before[i] && !before.includes(line) ? [{ line: i + 1, text: line }] : []));
}

function toLines(text: string): string[] {
  if (!text.trim()) return [];
  const lines = text.split("\n");
  if (text.endsWith("\n")) lines.pop();
  return lines;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ---- Nextflow ------------------------------------------------------------------------------

const nfMemory = (mb: number) => (mb % 1024 === 0 ? `${mb / 1024}.GB` : `${mb}.MB`);
// whole hours as a number, the rest as a duration string [to be validated: Nextflow's `.min` suffix]
const nfTime = (min: number) => (min % 60 === 0 ? `${min / 60}.h` : `'${min}m'`);

function nfSettings(c: ResourceChange): [string, string][] {
  const out: [string, string][] = [];
  if (c.memory_mb != null) out.push(["memory", nfMemory(c.memory_mb)]);
  if (c.time_min != null) out.push(["time", nfTime(c.time_min)]);
  if (c.cpus != null) out.push(["cpus", String(c.cpus)]);
  if (c.partition != null) out.push(["queue", `'${c.partition}'`]);
  return out;
}

/** `memory = 60.GB; cpus = 8` with each setting replaced or added, in the line's own order. */
function mergeAssignments(body: string, settings: [string, string][]): string {
  const parts = body.split(";").map((p) => p.trim()).filter(Boolean);
  for (const [key, value] of settings) {
    const at = parts.findIndex((p) => new RegExp(`^${key}\\s*=`).test(p));
    if (at >= 0) parts[at] = `${key} = ${value}`;
    else parts.push(`${key} = ${value}`);
  }
  return parts.join("; ");
}

/** Braces opened minus closed on a line, outside strings and `//` comments. */
function depthOf(line: string): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === "'" || c === '"') quote = c;
    else if (c === "/" && line[i + 1] === "/") break;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
  }
  return depth;
}

function nextflow(lines: string[], change: ResourceChange) {
  const settings = nfSettings(change);
  if (!settings.length) return;
  const selector = change.byLabel ? "withLabel" : "withName";
  // a one-line selector block for this target, alone or wrapped in its own `process { … }`
  const one = new RegExp(`^(\\s*(?:process\\s*\\{\\s*)?${selector}\\s*:\\s*(['"]?)${escape(change.target)}\\2\\s*\\{)(.*?)(\\}(?:\\s*\\})?)(\\s*//.*)?$`);
  const found = lines.findIndex((l) => one.test(l));
  if (found >= 0) {
    const [, head, , body, tail, comment = ""] = one.exec(lines[found])!;
    lines[found] = `${head.trimEnd()} ${mergeAssignments(body, settings)} ${tail}${comment}`;
    return;
  }
  const block = `${selector}:'${change.target}' { ${mergeAssignments("", settings)} }`;
  // inside the text's own `process {` block, before its closing brace
  const open = lines.findIndex((l) => /^\s*process\s*\{\s*(\/\/.*)?$/.test(l));
  if (open >= 0) {
    let depth = 0;
    for (let i = open; i < lines.length; i++) {
      depth += depthOf(lines[i]);
      if (depth === 0) {
        const indent = /^\s*/.exec(lines[open])![0];
        lines.splice(i, 0, `${indent}  ${block}`);
        return;
      }
    }
  }
  lines.push(`process { ${block} }`);
}

// ---- Snakemake -----------------------------------------------------------------------------

type Flow = [string, string | Flow][];

/** A YAML flow mapping of scalars and mappings, `{a: 1, b: {c: x}}`; null when it is anything else. */
function parseFlow(text: string): Flow | null {
  let i = 0;
  const space = () => {
    while (text[i] === " " || text[i] === "\t") i++;
  };
  const scalar = (stops: string): string => {
    space();
    if (text[i] === '"' || text[i] === "'") {
      const q = text[i];
      const start = i++;
      while (i < text.length && text[i] !== q) i++;
      i++;
      return text.slice(start, i);
    }
    const start = i;
    while (i < text.length && !stops.includes(text[i])) i++;
    return text.slice(start, i).trim();
  };
  const map = (): Flow | null => {
    space();
    if (text[i] !== "{") return null;
    i++;
    const out: Flow = [];
    for (;;) {
      space();
      if (text[i] === "}") return (i++, out);
      const key = scalar(":,}");
      if (text[i] !== ":" || !key) return null;
      i++;
      space();
      const value = text[i] === "{" ? map() : scalar(",}");
      if (value === null) return null;
      out.push([key, value]);
      space();
      if (text[i] === ",") i++;
      else if (text[i] !== "}") return null;
    }
  };
  const found = map();
  space();
  return found && i === text.length ? found : null;
}

const showFlow = (f: Flow): string => `{${f.map(([k, v]) => `${k}: ${typeof v === "string" ? v : showFlow(v)}`).join(", ")}}`;

function setFlow(f: Flow, key: string, value: string | Flow) {
  const at = f.findIndex(([k]) => k === key);
  if (at >= 0) f[at] = [key, value];
  else f.push([key, value]);
}

const yamlScalar = (s: string) => (/^[A-Za-z0-9._/-]+$/.test(s) ? s : JSON.stringify(s));

function snakemake(lines: string[], c: ResourceChange) {
  const resources: [string, string][] = [];
  if (c.memory_mb != null) resources.push(["mem_mb", String(c.memory_mb)]);
  if (c.time_min != null) resources.push(["runtime", String(c.time_min)]);
  // [to be validated: a string resource of a profile's set-resources needs no extra quoting]
  if (c.partition != null) resources.push(["slurm_partition", yamlScalar(c.partition)]);
  if (resources.length) section(lines, "set-resources", c.target, resources);
  if (c.cpus != null) section(lines, "set-threads", c.target, [["", String(c.cpus)]]);
}

const COMMENT = /(\s+#.*)?$/;

/** Sets a rule's `[key, value]` entries in one top-level section; a scalar section (set-threads)
 * has one entry with the key "". */
function section(lines: string[], name: string, rule: string, entries: [string, string][]) {
  const scalar = entries.length === 1 && entries[0][0] === "";
  const asFlow = (): string | Flow => (scalar ? entries[0][1] : entries.map(([k, v]) => [k, v] as [string, string]));
  const show = (v: string | Flow) => (typeof v === "string" ? v : showFlow(v));
  const head = lines.findIndex((l) => new RegExp(`^${escape(name)}:(\\s|$)`).test(l));
  if (head < 0) {
    lines.push(`${name}:`, `  ${rule}: ${show(asFlow())}`);
    return;
  }
  const [, inline = "", comment = ""] = new RegExp(`^${escape(name)}:\\s*(.*?)(\\s+#.*)?$`).exec(lines[head])!;
  if (inline) {
    // the whole section as one flow mapping
    const flow = parseFlow(inline);
    if (!flow) throw new Error(`${name} is not a mapping Spectio can edit: change it by hand`);
    const own = flow.find(([k]) => k === rule)?.[1];
    if (scalar) setFlow(flow, rule, entries[0][1]);
    else {
      const merged: Flow = typeof own === "object" ? own : [];
      for (const [k, v] of entries) setFlow(merged, k, v);
      setFlow(flow, rule, merged);
    }
    lines[head] = `${name}: ${showFlow(flow)}${comment}`;
    return;
  }
  // the section's block: indented, blank and comment lines up to the next top-level key
  let end = head + 1;
  while (end < lines.length && (/^\s/.test(lines[end]) || !lines[end].trim() || /^#/.test(lines[end]))) end++;
  const body = Array.from({ length: end - head - 1 }, (_, k) => head + 1 + k);
  const items = body.filter((i) => lines[i].trim() && !/^\s*#/.test(lines[i]));
  const indent = items.length ? /^\s*/.exec(lines[items[0]])![0] : "  ";
  const lastItem = items.length ? items[items.length - 1] : head;
  if (items.length && /^\s*-\s/.test(lines[items[0]])) {
    // the list form: `- rule:mem_mb=1000`, `- rule=8`
    for (const [k, v] of entries) {
      const item = scalar ? `${rule}=` : `${rule}:${k}=`;
      const re = new RegExp(`^(\\s*-\\s*)(['"]?)${escape(item)}[^'"\\s#]*\\2${COMMENT.source}`);
      const at = items.find((i) => re.test(lines[i]));
      if (at !== undefined) {
        const [, dash, q, note = ""] = re.exec(lines[at])!;
        lines[at] = `${dash}${q}${item}${v}${q}${note}`;
      } else lines.splice(lastItem + 1, 0, `${indent}- ${item}${v}`);
    }
    return;
  }
  const own = new RegExp(`^${escape(indent)}(['"]?)${escape(rule)}\\1:\\s*(.*?)${COMMENT.source}`);
  const at = items.find((i) => own.test(lines[i]));
  if (at === undefined) {
    lines.splice(lastItem + 1, 0, `${indent}${rule}: ${show(asFlow())}`);
    return;
  }
  const [, q, value, note = ""] = own.exec(lines[at])!;
  const key = `${indent}${q}${rule}${q}:`;
  if (scalar) {
    lines[at] = `${key} ${entries[0][1]}${note}`;
    return;
  }
  if (value) {
    const flow = parseFlow(value);
    if (!flow) throw new Error(`${name} of ${rule} is not a mapping Spectio can edit: change it by hand`);
    for (const [k, v] of entries) setFlow(flow, k, v);
    lines[at] = `${key} ${showFlow(flow)}${note}`;
    return;
  }
  // the rule's own block: one `key: value` line per resource
  const run: number[] = [];
  for (const i of items.slice(items.indexOf(at) + 1)) {
    if (/^\s*/.exec(lines[i])![0].length <= indent.length) break;
    run.push(i);
  }
  const inner = run.length ? /^\s*/.exec(lines[run[0]])![0] : `${indent}  `;
  for (const [k, v] of entries) {
    const re = new RegExp(`^${escape(inner)}${escape(k)}:\\s*.*?${COMMENT.source}`);
    const hit = run.find((i) => re.test(lines[i]));
    if (hit !== undefined) lines[hit] = `${inner}${k}: ${v}${re.exec(lines[hit])![1] ?? ""}`;
    else {
      const after = run.length ? run[run.length - 1] : at;
      lines.splice(after + 1, 0, `${inner}${k}: ${v}`);
      run.push(after + 1);
    }
  }
}
