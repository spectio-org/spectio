import { Button, Drawer, Paper, Stack, Text } from "@mantine/core";
import { useEffect, useState } from "react";
import type { Run } from "../../api";
import { Icon } from "../../icons";
import { PageHead } from "../../shell/PageHead";
import { usePhone } from "../../shell/layout";
import "../launch.css";
import "./wizard.css";
import { KINDS } from "./formModel";
import { InputsStep } from "./InputsStep";
import { ParametersStep } from "./ParametersStep";
import { PipelineStep } from "./PipelineStep";
import { PrefillBanner } from "./PrefillBanner";
import { ReviewStep } from "./ReviewStep";
import { SummaryCard } from "./SummaryCard";
import { WhereStep } from "./WhereStep";
import { WizardStepper } from "./WizardStepper";
import { STEPS, type StepId, stepIndex } from "./steps";
import { type LaunchStart, useLaunchForm } from "./useLaunchForm";

// The Launch wizard (docs/research/ui-redesign-proposal-2026-12-01.md §3.1, mockup Launch A): five
// steps (Pipeline, Inputs, Parameters, Where & resources, Review & launch; Inputs its own step,
// Thomas 2026-12-08) under a stepper, a summary card
// beside them. The form's state lives in `useLaunchForm`, above the steps, so Back and Next keep every
// value; the step is the route's (`/launch/<step>`), or the wizard's own when it has no router.

interface Props {
  onLaunched: (id: string) => void;
  /** The server's recent runs, for "Try a test pipeline" (null while they load: nothing shown). */
  recent?: Run[] | null;
  /** What a link asked for: a pipeline to load, a catalog entry, a run to copy. */
  start?: LaunchStart;
  /** The step shown, and how it changes (the route's). Without them the wizard keeps its own. */
  step?: StepId;
  onStep?: (step: StepId) => void;
  /** Drops the link's run to copy (Clear and start empty). */
  onClear?: () => void;
  /** Leaves the wizard (Cancel, in the footer beside Back and Next). */
  onCancel?: () => void;
}

export function LaunchWizard({ onLaunched, recent = null, start, step, onStep, onClear, onCancel }: Props) {
  const phone = usePhone();
  const [own, setOwn] = useState<StepId>("pipeline");
  // the phone's Summary sheet: `back` false when a link of it takes the focus somewhere else
  const [sheet, setSheet] = useState({ open: false, back: true });
  const current = step ?? own;
  const form = useLaunchForm({
    onLaunched,
    start,
    step: current,
    onStep: (next) => (onStep ? onStep(next) : setOwn(next)),
  });
  const { targeting, kind, prefill, prefillError, restored, configDown, launchedWarnings, submit, missing, missingOn, sending, rule } = form;
  // a step is checked only after the user has been on it
  const [visited, setVisited] = useState<ReadonlySet<StepId>>(() => new Set([current]));
  useEffect(() => {
    setVisited((old) => (old.has(current) ? old : new Set(old).add(current)));
  }, [current]);
  const index = stepIndex(current);
  const last = index === STEPS.length - 1;
  const blockers = last ? missing : missingOn(current);
  const why = blockers[0]?.text ?? null;

  // a refusal of the extra config file's pre-check does not stop Launch: submit asks the file again
  const stops = last ? blockers.filter((r) => !(form.configRefused && r.to === "config_file")) : blockers;

  function advance() {
    if (stops.length) {
      form.setTried(true);
      const to = blockers[0].to;
      if (to) form.focusField(to);
      return;
    }
    if (last) void submit();
    else form.onStep(STEPS[index + 1].id);
  }

  const primaryLabel = last ? (sending ? "Launching…" : form.resumeOf ? "Resume" : !targeting ? "Launch" : kind === "module" ? "Launch module" : `Launch ${rule || "rule"}`) : STEPS[index].next;
  const nav = (
    <div className={phone ? "launch-bar" : "launch-wizard-bar"}>
      <div className="launch-bar-row launch-wizard-row">
        <Text size="sm" c="dimmed" className="launch-step-count">{`Step ${index + 1} of ${STEPS.length}`}</Text>
        <span className="sp-grow" />
        {!last && why && (
          <span id="launch-step-reason" className="launch-head-reason" aria-hidden="true">
            {why}
          </span>
        )}
        {onCancel && (
          <Button type="button" variant="default" onClick={() => (form.discardDraft(), onCancel())}>
            Cancel
          </Button>
        )}
        {index > 0 && (
          <Button type="button" variant="default" leftSection={<Icon name="chevronLeft" size="button" />} onClick={() => form.onStep(STEPS[index - 1].id)}>
            Back
          </Button>
        )}
        <Button
          type="button"
          className="launch-button"
          variant="filled"
          onClick={advance}
          aria-disabled={why ? true : undefined}
          data-disabled={why ? true : undefined}
          aria-describedby={last ? "launch-missing" : why ? "launch-step-reason" : undefined}
          rightSection={last ? undefined : <Icon name="chevronRight" size="button" />}
          leftSection={last ? <Icon name="runs" size="button" /> : undefined}
        >
          {primaryLabel}
        </Button>
      </div>
    </div>
  );

  return (
    <Stack className="launch-page" gap="xl">
      <PageHead
        section="launch"
        title={targeting ? KINDS[kind].title : "Launch a workflow"}
        sub={targeting ? KINDS[kind].sub : "Pick a pipeline, set it up, choose where it runs, review."}
        phoneTitle="title"
        phonePrimary="none"
      />
      {prefillError && (
        <Text c="var(--sp-state-failed-fg)" role="alert">
          Not prefilled: {prefillError}
        </Text>
      )}
      {form.resumeOf && prefill && (
        <Paper className="launch-prefill" p="sm" withBorder role="note">
          <Text size="sm">{`Resuming ${prefill.run} with changes: the pipeline, its revision and the launch directory stay the run's. Change parameters, inputs or resources; Review says what the engine reuses.`}</Text>
        </Paper>
      )}
      {prefill && !form.resumeOf && (
        <PrefillBanner
          prefill={prefill}
          onClear={onClear && (() => (form.discardDraft(), onClear()))}
        />
      )}
      {restored && !prefill && (
        <Paper className="launch-prefill" p="sm" withBorder>
          <Text size="sm">Your launch in progress is back: the pipeline is read again and your values are kept.</Text>
          <Button variant="default" onClick={() => (form.discardDraft(), form.onStep("pipeline"))}>
            Start over
          </Button>
        </Paper>
      )}
      {configDown !== null && (
        <div role="alert" className="launch-banner">
          <Icon name="alert" />
          <span className="sp-grow">{`The extra config file could not be read: ${configDown}. Nothing was started and your values are kept.`}</span>
          <Button variant="default" onClick={submit}>
            Launch again
          </Button>
        </div>
      )}
      {launchedWarnings.length > 0 && (
        <div role="status" aria-label="Launched with warnings" className="launch-banner" data-tone="warn">
          <Icon name="alert" />
          <div className="sp-grow">
            <p>Launched with warnings; the engine's own check has the last word:</p>
            <ul>
              {launchedWarnings.map((w) => (
                <li key={`${w.field}:${w.message}`}>{`${w.field}: ${w.message}`}</li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <WizardStepper form={form} visited={visited} />
      <div className="launch-grid">
        <Stack gap="lg" className="launch-wizard-main">
          <Stack gap="lg" role="group" aria-label={STEPS[index].title}>
            {current === "pipeline" && <PipelineStep form={form} recent={recent} />}
            {/* kept mounted, hidden on the other steps: its checks (a sheet, a missing file, the
                output folder) stay in "Before Launch" wherever the user is (2026-12-08) */}
            <div hidden={current !== "inputs"} className="launch-step-keep">
              <InputsStep form={form} />
            </div>
            {current === "parameters" && <ParametersStep form={form} />}
            {current === "where" && <WhereStep form={form} />}
            {current === "review" && <ReviewStep form={form} />}
          </Stack>
          {nav}
        </Stack>
        <Stack className="launch-aside" gap="lg" component="aside" aria-label="Launch">
          {phone ? (
            <>
              <button type="button" className="launch-sum-fold" aria-haspopup="dialog" aria-expanded={sheet.open} onClick={() => setSheet({ open: true, back: true })}>
                <span>{`Summary · ${missing.length ? `${missing.length} to fix` : "nothing missing"}`}</span>
                <Icon name="chevronDown" />
              </button>
              {/* kept mounted: Launch is described by its "Before Launch" list */}
              <Drawer
                opened={sheet.open}
                onClose={() => setSheet({ open: false, back: true })}
                position="bottom"
                title="Summary"
                keepMounted
                returnFocus={sheet.back}
                closeButtonProps={{ "aria-label": "Close the summary" }}
                classNames={{ content: "sp-bottom-sheet launch-sum-sheet", title: "sp-sheet-title" }}
              >
                <SummaryCard form={form} onLeave={() => setSheet({ open: false, back: false })} />
              </Drawer>
            </>
          ) : (
            <SummaryCard form={form} />
          )}
        </Stack>
      </div>
    </Stack>
  );
}
