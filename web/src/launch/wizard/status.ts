import { plural } from "../../runs/stateWord";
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

/** The one line under a step's title, in the stepper and in the summary. */
export function stepLine(form: LaunchForm, id: StepId): string {
  const { loaded, loading, chosen, changed, missingOn } = form;
  switch (id) {
    case "pipeline":
      return loaded ? `${loaded.name}${loaded.version ? ` ${loaded.version}` : ""}` : loading ? "Reading the pipeline…" : "Choose a pipeline";
    case "parameters": {
      if (!loaded) return "After the pipeline";
      const open = missingOn("parameters").length;
      return open ? `${open} to fix` : changed ? `${plural(changed, "value", "values")} changed` : "Pipeline defaults";
    }
    case "where":
      return chosen ? (chosen.label ?? chosen.name) : "Not chosen yet";
    case "review":
      return "Check, then start the run";
  }
}
