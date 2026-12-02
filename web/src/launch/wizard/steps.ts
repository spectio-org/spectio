// The four steps of the Launch wizard (ui-redesign-proposal-2026-12-01 §3.1) and the step each form
// key belongs to, so a "Before Launch" link and a server error can move to the step that holds the field.

export const STEPS = [
  { id: "pipeline", title: "Pipeline", next: "Next: parameters" },
  { id: "parameters", title: "Parameters", next: "Next: where it runs" },
  { id: "where", title: "Where & resources", next: "Next: review" },
  { id: "review", title: "Review & launch", next: "Launch" },
] as const;

export type StepId = (typeof STEPS)[number]["id"];

export const stepIndex = (id: StepId) => STEPS.findIndex((s) => s.id === id);

export function parseStep(slug: unknown): StepId | null {
  return STEPS.find((s) => s.id === slug)?.id ?? null;
}

/** The step a form key (the keys of `Errors` and of a reason's `to`) lives on. */
export function stepOfKey(key: string): StepId {
  if (["location", "revision", "engine", "main_script", "rule", "version"].includes(key)) return "pipeline";
  if (key === "profile" || key.startsWith("params.")) return "parameters";
  if (key === "environment" || key === "config_file" || key === "config" || key.startsWith("resources")) return "where";
  return "review";
}
