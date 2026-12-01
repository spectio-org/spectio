import { Anchor } from "@mantine/core";
import type { ReactNode } from "react";
import { type Resolved, label as envLabel, summary as envSummary } from "../../environments/fields";
import { Icon } from "../../icons";
import { engineName, executorLabel } from "../../runs/stateWord";
import { useServer } from "../../server";
import { PipelineMark, markFor } from "../../shell/EngineMark";
import { summaryLine } from "../RunExtras";
import { stepLine, stepState } from "./status";
import { STEPS, type StepId } from "./steps";
import { targetId } from "./formModel";
import type { LaunchForm } from "./useLaunchForm";

/** One group of the summary: the step's name (a button that opens it, with its state) and the facts
 * the step decides. */
function Group({ form, id, children }: { form: LaunchForm; id: StepId; children?: ReactNode }) {
  const state = stepState(form, id);
  const title = STEPS.find((s) => s.id === id)!.title;
  return (
    <section className="launch-sum-group" data-current={form.step === id || undefined} aria-label={`${title} summary`}>
      <button type="button" className="launch-sum-step" aria-label={`Go to ${title}`} onClick={() => form.onStep(id)}>
        <span className="launch-sum-mark" data-state={state}>
          {state === "ok" ? <Icon name="check" /> : state === "error" ? <Icon name="alert" /> : null}
        </span>
        <span className="launch-sum-title">{title}</span>
        <span className="launch-sum-line sp-muted">{stepLine(form, id)}</span>
      </button>
      {children && <dl className="facts">{children}</dl>}
    </section>
  );
}

/** The card at the right of every step (below it on a phone), filled in as the steps are done: the
 * pipeline in its head, one group per step, then every reason Launch waits (ui-spec §4.6, kept). */
export function SummaryCard({ form }: { form: LaunchForm }) {
  const server = useServer();
  const { loaded, engine, guessed, oneModule, targeting, module, version, rule, fromEntry, profile, chosen, profiles, profilesFailed, res, extras, configFile, headLine, runDirectory, tasksLine, changed, missing, warnings, focusField } = form;
  const reasons = [...missing, ...warnings];
  const name = loaded ? `${loaded.name}${loaded.version ? ` ${loaded.version}` : ""}` : null;
  return (
    <section className="sp-card launch-summary" aria-labelledby="launch-summary-title">
      <h3 id="launch-summary-title" className="launch-summary-title">
        Summary
      </h3>
      <div className="launch-sum-head">
        {loaded && markFor(guessed, loaded.name) ? <PipelineMark engine={guessed} name={loaded.name} size={28} /> : <Icon name={loaded ? "folder" : "route"} size="tile" />}
        <span>
          <strong>{name ?? "Choose a pipeline"}</strong>
          {engine && <span className="sp-muted">{` · ${engineName(engine)} ${loaded?.engine_versions[engine] ?? "(version not found)"}`}</span>}
        </span>
      </div>
      <Group form={form} id="pipeline">
        <dt>{oneModule ? "Module" : "Pipeline"}</dt>
        <dd>{loaded ? `${name}${fromEntry ? `, from the catalog entry ${fromEntry.name}` : ""}` : "Not loaded yet"}</dd>
        {targeting && (
          <>
            <dt>Runs</dt>
            <dd>
              {module
                ? `Runs module ${module.name} ${(module.source === "registry" ? version.trim() : module.version) || "(no version)"}, ${module.source === "registry" ? "from the registry" : "from a directory"}`
                : rule
                  ? `Runs rule ${rule} and the jobs it needs`
                  : "One module or one rule, once loaded"}
            </dd>
          </>
        )}
        <dt>Engine</dt>
        <dd>{engine ? `${engineName(engine)} ${loaded?.engine_versions[engine] ?? "(version not found)"}` : "Not chosen yet"}</dd>
      </Group>
      <Group form={form} id="parameters">
        <dt>Config profile</dt>
        <dd>{profile || "none"}</dd>
        <dt>Parameters</dt>
        <dd>{loaded ? (changed ? `${changed} changed from the defaults` : "the pipeline's defaults") : "after the pipeline"}</dd>
      </Group>
      <Group form={form} id="where">
        <dt>Profile</dt>
        <dd>
          {chosen
            ? `${envLabel(chosen as Resolved)} · compute ${chosen.compute} (${executorLabel(chosen.executor)}) · ${envSummary(chosen, server?.node ?? "the server", server?.executor ?? "slurm", true)}`
            : profilesFailed
              ? "the server's default"
              : profiles === null
                ? "…"
                : "Not chosen yet"}
        </dd>
        <dt>Run resources</dt>
        <dd>{summaryLine(res.sent, extras)}</dd>
        {!oneModule && (
          <>
            <dt>Extra config</dt>
            <dd className="sp-mono">{configFile.trim() || "none"}</dd>
          </>
        )}
        <dt>Engine head</dt>
        <dd>{engine ? headLine : "Not chosen yet"}</dd>
        <dt>Tasks</dt>
        <dd>{tasksLine()}</dd>
        <dt>Run directory</dt>
        <dd>{runDirectory}</dd>
      </Group>
      <Group form={form} id="review" />
      <h3 id="launch-missing-title" className="launch-missing-title">
        Before Launch
      </h3>
      <div id="launch-missing" role="status" aria-labelledby="launch-missing-title" className="launch-missing">
        {missing.length === 0 && <p>Nothing is missing.</p>}
        {reasons.length > 0 && (
          <ul>
            {reasons.map((r) => (
              <li key={r.text} data-warning={warnings.includes(r) || undefined}>
                {r.to ? (
                  <Anchor
                    href={`#${targetId(r.to)}`}
                    onClick={(e) => {
                      e.preventDefault();
                      focusField(r.to!);
                    }}
                  >
                    {r.text}
                  </Anchor>
                ) : (
                  r.text
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
