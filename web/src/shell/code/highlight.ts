import { type StreamParser, StringStream } from "@codemirror/language";
import { groovy } from "@codemirror/legacy-modes/mode/groovy";
import { json } from "@codemirror/legacy-modes/mode/javascript";
import { python } from "@codemirror/legacy-modes/mode/python";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";
import { type Tag, tagHighlighter, tags as t } from "@lezer/highlight";

// One syntax highlighting for every code text (the graph's process source, file previews, config
// layers and the config editor): CodeMirror's legacy stream modes, Nextflow and Snakemake words on
// top of Groovy and Python, read either by CodeMirror (the editor) or line by line here (read-only
// views, no editor mounted). Both end in the same `sp-tok-*` classes, through one @lezer/highlight
// tag highlighter, and code.css colours those classes from theme tokens, light and dark alike.

export type CodeLang = "nextflow" | "snakemake" | "python" | "shell" | "yaml" | "json" | "csv" | "tsv";

/** The token classes, one per kind of token; the palette is code.css. */
export const tokenHighlighter = tagHighlighter([
  { tag: t.keyword, class: "sp-tok-keyword" },
  { tag: [t.string, t.special(t.string)], class: "sp-tok-string" },
  { tag: t.comment, class: "sp-tok-comment" },
  { tag: t.number, class: "sp-tok-number" },
  { tag: [t.atom, t.bool], class: "sp-tok-atom" },
  { tag: [t.propertyName, t.definition(t.propertyName)], class: "sp-tok-property" },
  { tag: [t.definition(t.variableName), t.special(t.variableName)], class: "sp-tok-def" },
  { tag: [t.standard(t.variableName), t.attributeName], class: "sp-tok-builtin" },
  { tag: t.meta, class: "sp-tok-meta" },
  { tag: t.operator, class: "sp-tok-operator" },
]);

/** A stream mode's token names as CodeMirror's StreamLanguage reads them (its legacy table). */
const NAMED: Record<string, Tag> = {
  keyword: t.keyword,
  string: t.string,
  "string-2": t.special(t.string),
  comment: t.comment,
  number: t.number,
  atom: t.atom,
  property: t.propertyName,
  def: t.definition(t.variableName),
  "variable-2": t.special(t.variableName),
  builtin: t.standard(t.variableName),
  attribute: t.attributeName,
  meta: t.meta,
  operator: t.operator,
};

const classOf = (style: string): string | null => {
  const found = style.split(" ").flatMap((name) => (Object.hasOwn(NAMED, name) ? [NAMED[name]] : []));
  return found.length ? tokenHighlighter.style(found) : null;
};

const words = (text: string) => new Set(text.split(" "));

/** A mode whose token names `remap` may change, word by word. */
function remapped<S>(mode: StreamParser<S>, remap: (style: string | null, word: string, stream: StringStream) => string | null): StreamParser<S> {
  return { ...mode, token: (stream, state) => remap(mode.token(stream, state), stream.current(), stream) };
}

// Nextflow DSL2 on Groovy: its block words and the process directives (nextflow.io docs, Process
// and Workflow references); a "label:" section (input:, script:) reads as a keyword.
const NF_KEYWORDS = words("process workflow include from as emit take main input output script shell exec stub when val path file env tuple each stdin stdout topic");
const NF_DIRECTIVES = words(
  "accelerator afterScript arch array beforeScript cache clusterOptions conda container containerOptions cpus debug disk errorStrategy executor ext fair label machineType maxErrors maxForks maxRetries maxSubmitAwait memory module penv pod publishDir queue resourceLabels resourceLimits scratch secret spack stageInMode stageOutMode storeDir tag time params Channel channel",
);
const nextflow = remapped(groovy, (style, word, stream) => {
  if (stream.string[stream.start - 1] === ".") return style; // task.cpus: a field, not the directive
  if (style === "variable" && NF_KEYWORDS.has(word)) return "keyword";
  if (style === "variable" && NF_DIRECTIVES.has(word)) return "builtin";
  if (style === "property" && word.endsWith(":")) return "keyword";
  return style;
});

// Snakemake on Python: its declarations, and a rule's directives where a colon follows them.
const SMK_KEYWORDS = words("rule checkpoint include configfile localrules ruleorder onstart onsuccess onerror wildcard_constraints module use envvars workdir pepfile pepschema subworkflow");
const SMK_DIRECTIVES = words("input output params threads resources log benchmark message shell run script notebook wrapper conda container envmodules priority group cache retries default_target handover shadow localrule");
const snakemake = remapped(python, (style, word, stream) => {
  if ((style === "variable" || style === "builtin") && SMK_KEYWORDS.has(word)) return "keyword";
  if ((style === "variable" || style === "builtin") && SMK_DIRECTIVES.has(word) && stream.match(/^\s*:/, false)) return "builtin";
  return style;
});

/** YAML's mode calls a key an atom: here it is a property. */
const yamlKeys = remapped(yaml, (style) => (style === "atom" ? "property" : style));

/** JSON's keys are "string property": a property. */
const jsonKeys = remapped(json, (style) => (style?.includes("property") ? "property" : style));

/** A CSV or TSV line: the header's cells as properties, numbers as numbers, the separators muted. */
function delimited(sep: string): StreamParser<{ line: number }> {
  return {
    name: sep === "," ? "csv" : "tsv",
    startState: () => ({ line: 0 }),
    token(stream, state) {
      if (stream.pos === 0) state.line += 1;
      if (stream.eat(sep)) return "meta";
      stream.eatWhile((c) => c !== sep);
      const cell = stream.current().trim();
      return state.line === 1 ? "property" : /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(cell) ? "number" : null;
    },
  };
}

export const MODES: Record<CodeLang, StreamParser<unknown>> = {
  nextflow: nextflow as StreamParser<unknown>,
  snakemake: snakemake as StreamParser<unknown>,
  python: python as StreamParser<unknown>,
  shell: shell as StreamParser<unknown>,
  yaml: yamlKeys as StreamParser<unknown>,
  json: jsonKeys as StreamParser<unknown>,
  csv: delimited(",") as StreamParser<unknown>,
  tsv: delimited("\t") as StreamParser<unknown>,
};

/** The language of a file by its name; else the engine's (Nextflow's Groovy, Snakemake's
 * Python); null for a file of no known language. */
export function langFor(file: string | null | undefined, engine?: string | null): CodeLang | null {
  const name = (file?.split("/").pop() ?? "").toLowerCase();
  if (name) {
    if (name === "snakefile" || name.endsWith(".smk")) return "snakemake";
    if (/\.(nf|config|groovy)$/.test(name)) return "nextflow";
    if (name.endsWith(".py")) return "python";
    if (/\.(sh|bash)$/.test(name) || /^\.command\.(sh|run)$/.test(name)) return "shell";
    if (/\.ya?ml$/.test(name)) return "yaml";
    if (/\.(json|jsonl)$/.test(name)) return "json";
    if (name.endsWith(".csv")) return "csv";
    if (/\.(tsv|tab)$/.test(name)) return "tsv";
    return null;
  }
  return engine === "nextflow" ? "nextflow" : engine === "snakemake" ? "snakemake" : null;
}

/** One highlighted stretch of a line: [from, to) and its token class. */
export interface Span {
  from: number;
  to: number;
  cls: string;
}

/** The text's lines (split on "\n"), each as its highlighted stretches, in order; the stretches
 * between them are plain. A token that spans lines (a block comment, a here-doc) keeps its class
 * on each, since the mode's state carries over. */
export function highlightLines(text: string, lang: CodeLang): Span[][] {
  const mode = MODES[lang];
  const state = mode.startState ? mode.startState(2) : ({} as unknown);
  return text.split("\n").map((line) => {
    const spans: Span[] = [];
    if (!line) {
      mode.blankLine?.(state, 2);
      return spans;
    }
    const stream = new StringStream(line, 4, 2);
    while (!stream.eol()) {
      const style = mode.token(stream, state);
      if (stream.pos === stream.start) stream.next(); // a mode that consumed nothing must not stall
      const cls = style ? classOf(style) : null;
      if (cls) {
        const last = spans[spans.length - 1];
        if (last && last.cls === cls && last.to === stream.start) last.to = stream.pos;
        else spans.push({ from: stream.start, to: stream.pos, cls });
      }
      stream.start = stream.pos;
    }
    return spans;
  });
}
