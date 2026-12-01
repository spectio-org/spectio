import { Progress, Text } from "@mantine/core";
import { Icon } from "../../icons";
import { usePhone } from "../../shell/layout";
import { stepLine, stepState } from "./status";
import { STEPS, type StepId, stepIndex } from "./steps";
import type { LaunchForm } from "./useLaunchForm";

/** The four steps across the top, each a button: every step can be opened at any time, and a line
 * joins one to the next (in the section's colour once the step is done). The current one is in the
 * section's colour. A check shows once the user has been through the step and it is valid,
 * never before; an alert shows when the server refused something in it. On a phone it is one line,
 * "Step 2 of 4", with the others one tap away in the summary below. */
export function WizardStepper({ form, visited }: { form: LaunchForm; visited: ReadonlySet<StepId> }) {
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
      <ol>
        {STEPS.map((s, i) => {
          const current = i === active;
          const state = stepState(form, s.id);
          const shown = state === "error" ? "error" : current ? "current" : state === "ok" && visited.has(s.id) ? "done" : "todo";
          const line = stepLine(form, s.id);
          return (
            <li key={s.id} data-state={shown}>
              <button type="button" className="launch-step" data-state={shown} aria-current={current ? "step" : undefined} aria-label={`Step ${i + 1}: ${s.title}, ${line}`} onClick={() => form.onStep(s.id)}>
                <span className="launch-step-mark" aria-hidden="true">
                  {shown === "done" ? <Icon name="check" /> : shown === "error" ? <Icon name="alert" /> : i + 1}
                </span>
                <span className="launch-step-text" aria-hidden="true">
                  <span className="launch-step-title">{s.title}</span>
                  <span className="launch-step-line">{line}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
