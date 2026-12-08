import { Stack } from "@mantine/core";
import type { Inputs } from "../../api";
import { SectionCard } from "../../shell/ui";
import { CardsContext, InputsCards, useCards } from "./InputsCards";
import type { LaunchForm } from "./useLaunchForm";

// Step 2, Inputs (Thomas, 2026-12-08): the cards PR #484 put at the top of Parameters, on a step of
// their own: Data (the main input in all its kinds, or one of the pipeline's tests), reference data
// when the pipeline declares some, and Output. Parameters keeps the settings.

/** A pipeline with tests and no input the cards read: the Data card offers its tests alone. */
const NO_INPUTS: Inputs = { main: [], alternatives: [], genome: null, references: [], outdir: null, output: null, first: [], convention: null, mode: null, samples_key: null, checks: [], source: "config" };

export function InputsStep({ form }: { form: LaunchForm }) {
  const cards = useCards(form);
  const { loaded, module } = form;
  const tests = form.testOn ? (loaded?.tests ?? []) : [];
  const inputs = cards.inputs ?? (tests.length || Object.keys(form.testSent).length ? NO_INPUTS : null);
  if (!loaded || !inputs) {
    const words = !loaded
      ? "Choose a pipeline first: its inputs are read from it."
      : module
        ? "A module takes its inputs as parameters: set them in the next step."
        : "The pipeline declares no input this page can read: its parameters are in the next step.";
    return (
      <SectionCard id="launch-inputs-main" icon="file" section="launch" title="Inputs">
        <p className="sp-muted">{words}</p>
      </SectionCard>
    );
  }
  return (
    <CardsContext cards={cards}>
      <Stack gap="lg">
        <InputsCards form={form} sheets={cards.sheets} tables={cards.tables} inputs={inputs} />
      </Stack>
    </CardsContext>
  );
}
