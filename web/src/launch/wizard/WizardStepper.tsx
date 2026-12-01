import { Progress, Stepper, Text } from "@mantine/core";
import { Icon } from "../../icons";
import { usePhone } from "../../shell/layout";
import { stepLine, stepState } from "./status";
import { STEPS, stepIndex } from "./steps";
import type { LaunchForm } from "./useLaunchForm";

/** The four steps across the top (Mantine Stepper). Every step can be opened at any time. A step
 * shows a check once it is valid and an alert when the server refused something in it. On a phone
 * it is one line, "Step 2 of 4", with the others one tap away in the summary below. */
export function WizardStepper({ form }: { form: LaunchForm }) {
  const phone = usePhone();
  const active = stepIndex(form.step);
  if (phone) {
    return (
      <nav aria-label="Launch steps" className="launch-steps-compact">
        <Text fw={600}>{`Step ${active + 1} of ${STEPS.length}`}</Text>
        <Text c="dimmed" aria-current="step">{STEPS[active].title}</Text>
        <Progress value={((active + 1) / STEPS.length) * 100} size="xs" className="launch-steps-progress" aria-hidden="true" />
      </nav>
    );
  }
  return (
    <nav aria-label="Launch steps" className="launch-steps">
      <Stepper active={active} onStepClick={(i) => form.onStep(STEPS[i].id)} allowNextStepsSelect size="sm" iconSize={30} wrap={false}>
        {STEPS.map((s, i) => {
          const state = stepState(form, s.id);
          const mark = state === "ok" ? <Icon name="check" /> : state === "error" ? <Icon name="alert" /> : i + 1;
          const line = stepLine(form, s.id);
          return (
            <Stepper.Step
              key={s.id}
              label={s.title}
              description={line}
              icon={mark}
              completedIcon={mark}
              color={state === "error" ? "red" : undefined}
              aria-label={`Step ${i + 1}: ${s.title}, ${line}`}
              aria-current={i === active ? "step" : undefined}
            />
          );
        })}
      </Stepper>
    </nav>
  );
}
