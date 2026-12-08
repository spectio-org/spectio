import type { Engine, FieldError, Inspected, LaunchTemplate } from "../../api";

// The launch form's shared vocabulary: its error keys, the "Before Launch" reasons, the field a
// reason's link focuses, and how a 422 of `POST /runs` or of inspect lands on a form key.

export const SHORT_NAME = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;
export const SOURCES: Record<Inspected["schema_source"], string> = {
  "nextflow_schema.json": "form from nextflow_schema.json",
  "config.schema.yaml": "form from config.schema.yaml",
  inferred: "form inferred from config/config.yaml (its types are not checked)",
  none: "no parameter schema: add parameters as name and value",
};

export type Errors = Record<string, string>; // by form key: location, revision, engine, name, profile, environment, resources(.cpus|.mem|.time), config_file, params.<key>, form

/** One line of "Before Launch" (ui-spec §4.6 layout note, FU-P3-86h): its words, and the form key
 * (location, engine, environment, params.<key>) of the field its link moves focus to. */
export interface Reason {
  text: string;
  to?: string;
}

/** The id of a parameter's input: keys are data, so encoded (no space in an id). */
export const paramId = (key: string) => `param-${encodeURIComponent(key)}`;

/** The element a reason's link focuses, or whose first control it focuses. */
export function targetId(to: string): string {
  if (to === "location") return "launch-location";
  if (to === "engine") return "engine-buttons";
  if (to === "environment") return "launch-where-body";
  if (to === "engine_version") return "launch-engine-version";
  if (to === "rule") return "launch-rule";
  if (to === "version") return "launch-version";
  if (to === "config_file") return "launch-config-file";
  if (to === "config") return "launch-config-blocked";
  if (to === "main_script") return "launch-main-script";
  if (to === "test") return "launch-inputs-test";
  if (to.startsWith("resources.")) return { "resources.cpus": "res-cpus", "resources.mem": "res-mem" }[to] ?? "res-time-h";
  return paramId(to.slice("params.".length));
}

/** Where a 422 error of `POST /runs` or of inspect is shown (fields are dotted, inbox #86): a
 * param error lands on the field of the longest key that names it or a value inside it
 * (`params.ref.release` on `ref.release`, UX-PAR-31). */
export function formKey(field: string, keys: string[]): string {
  const bare = field.replace(/^workflow\./, "");
  if (bare === "target.version") return "version";
  if (bare === "target.name" || bare === "rule") return "rule";
  // a pipeline's own test (api §5.6, 2026-12-08): the Inputs step's test fields
  if (/^(workdir|params_file|workflow_profile|targets)(\.|$)/.test(bare)) return "test";
  if (["location", "revision", "engine", "main_script", "name", "config_file"].includes(bare)) return bare;
  if (bare === "execution_profile" || bare === "environment") return "environment"; // the form key of the Profile row
  // api §5.7: default_resources.cpus, .mem_mib, .time_min, or the whole (a Snakemake profile)
  if (bare.startsWith("default_resources")) {
    return { "default_resources.cpus": "resources.cpus", "default_resources.mem_mib": "resources.mem", "default_resources.time_min": "resources.time" }[bare] ?? "resources";
  }
  if (bare.startsWith("profiles")) return "profile";
  if (!bare.startsWith("params.")) return "form";
  const rest = bare.slice("params.".length);
  const key = keys
    .filter((k) => rest === k || rest.startsWith(`${k}.`) || rest.startsWith(`${k}[`))
    .sort((a, b) => b.length - a.length)[0];
  return key ? `params.${key}` : "form";
}

export function toErrors(errors: FieldError[], keys: string[]): Errors {
  const found: Errors = {};
  for (const { field, message } of errors) {
    const key = formKey(field, keys);
    const text = key === "form" ? `${field}: ${message}` : message;
    found[key] = found[key] ? `${found[key]}; ${text}` : text;
  }
  return found;
}

/** The line under the Profile select: where the engine finds the profiles, and how it gets one. */
export const PROFILE_HINTS: Record<Engine, string> = {
  nextflow: "From the pipeline's nextflow.config · passed as -profile",
  snakemake: "From the pipeline's profiles/ directory · passed as --workflow-profile",
};

/** The two cards of "What to run" (ui-spec §4.15): a pipeline of three steps, and one step alone. */
export const MODES = [
  { single: false, title: "Whole pipeline", sub: "Every step of a Nextflow or Snakemake pipeline", icon: "pipeline" as const },
  { single: true, title: "One step", sub: "A Nextflow module, or one Snakemake rule and what it needs", icon: "step" as const },
] as const;

/** One step's kind: a Nextflow module or a Snakemake rule, each with its engine and page head. */
export type Kind = "module" | "rule";
export const KINDS: Record<Kind, { label: string; engine: Engine; title: string; sub: string }> = {
  module: { label: "Nextflow module", engine: "nextflow", title: "Launch one module", sub: "Run a single Nextflow module, outside any pipeline." },
  rule: { label: "Snakemake rule", engine: "snakemake", title: "Launch one rule", sub: "Run one Snakemake rule and only the jobs it needs." },
};

/** A rule's dry run (§4.15): counting, its jobs by rule, or why it failed. */
export type Plan = { state: "counting" } | { state: "ok"; jobs: Record<string, number>; total: number } | { state: "failed"; error: string };

/** Copy to a new launch (ui-spec §4.4 run tools note): the run the form was prefilled from. */
export interface Prefill {
  template: LaunchTemplate;
  /** "wgs-cohort-12 (7T9V1W)" */
  run: string;
  name: string;
  /** Top-level keys of the run's params that no field of the form takes. */
  left: string[];
}

/** A `code_loading` field as the form names it. */
export const loadingLabel = (field: string) =>
  field === "workflow.location"
    ? "Pipeline"
    : field === "config_file"
      ? "Extra config file"
      : field.startsWith("params.")
        ? field.slice(7)
        : `engine option ${field.replace(/^engine\./, "")}`;
