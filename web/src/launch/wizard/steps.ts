// The five steps of the Launch wizard (ui-redesign-proposal-2026-12-01 §3.1; Inputs its own step,
// Thomas 2026-12-08) and the step each form key belongs to, so a "Before Launch" link and a server
// error can move to the step that holds the field.

export const STEPS = [
  { id: "pipeline", title: "Pipeline", next: "Next: inputs" },
  { id: "inputs", title: "Inputs", next: "Next: parameters" },
  { id: "parameters", title: "Parameters", next: "Next: where it runs" },
  { id: "where", title: "Where & resources", next: "Next: review" },
  { id: "review", title: "Review & launch", next: "Launch" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

export const stepIndex = (id: StepId) => STEPS.findIndex((s) => s.id === id);

export function parseStep(slug: unknown): StepId | null {
  return STEPS.find((s) => s.id === slug)?.id ?? null;
}

/** The step a form key (the keys of `Errors` and of a reason's `to`) lives on. `inputs`: the
 * parameter keys the Inputs step's cards show (`cardKeys`), whose errors go there. */
export function stepOfKey(key: string, inputs: ReadonlySet<string> = new Set()): StepId {
  if (["location", "revision", "engine", "main_script", "rule", "version"].includes(key)) return "pipeline";
  if (key === "test" || key.startsWith("inputs.")) return "inputs";
  const param = key.startsWith("params.") ? key.slice("params.".length) : null;
  if (param !== null && (inputs.has(param) || inputs.has(param.split(".")[0]))) return "inputs";
  if (key === "profile" || key.startsWith("params.")) return "parameters";
  if (key === "environment" || key === "engine_version" || key === "config_file" || key === "config" || key.startsWith("resources")) return "where";
  return "review";
}
