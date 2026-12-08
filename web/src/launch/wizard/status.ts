import { plural } from "../../runs/stateWord";
import { own } from "../schemaFields";
import { type StepId } from "./steps";
import type { LaunchForm } from "./useLaunchForm";

/** What the stepper shows of a step: not done yet, valid, or refused (a server or inspect error). */
export type StepState = "todo" | "ok" | "error";

export function stepState(form: LaunchForm, id: StepId): StepState {
  if (id === "review") return form.errorsOn("review") > 0 ? "error" : "todo";
  if (form.errorsOn(id) > 0) return "error";
  if (!form.loaded || form.loading) return "todo";
  return form.missingOn(id).length === 0 ? "ok" : "todo";
}

/** The Inputs step's line: the main input's value, by its last part, else where the data comes from. */
export function inputLine(form: LaunchForm): string {
  if (form.scenario) return `Test: ${form.scenario.name}`;
  if (Object.keys(form.testSent).length) return "A test, typed by hand";
  const main = form.loaded?.inputs?.main[0];
  const value = main ? own(form.values, main.key) : undefined;
  if (typeof value === "string" && value.trim()) return value.trim().replace(/\/$/, "").split("/").pop() || value;
  return "The pipeline's defaults";
}

/** The one line under a step's title, in the stepper and in the summary. */
export function stepLine(form: LaunchForm, id: StepId): string {
  const { loaded, loading, chosen, changed, missingOn } = form;
  switch (id) {
    case "pipeline":
      return loaded ? `${loaded.name}${loaded.version ? ` ${loaded.version}` : ""}` : loading ? "Reading…" : "Choose a pipeline";
    case "inputs": {
      if (!loaded) return "After the pipeline";
      const open = missingOn("inputs").length;
      if (open) return `${open} to fix`;
      if (Object.keys(form.testSent).length) return form.scenario ? `Test: ${form.scenario.name}` : "A pipeline test";
      return inputLine(form);
    }
    case "parameters": {
      if (!loaded) return "After the pipeline";
      const open = missingOn("parameters").length;
      return open ? `${open} to fix` : changed ? `${plural(changed, "value", "values")} changed` : "Pipeline defaults";
    }
    case "where":
      return chosen ? (chosen.label ?? chosen.name) : "Not chosen yet";
    case "review":
      return "Check, then launch";
  }
}
