import { Alert, Anchor, Button, Checkbox, Stack, Text, TextInput } from "@mantine/core";
import type { ReactNode } from "react";
import { Icon, type IconName } from "../../icons";
import { engineName, plural } from "../../runs/stateWord";
import { keptAs, summaryLine } from "../RunExtras";
import { isChanged, own, shownValue } from "../schemaFields";
import { ParamsPreview } from "./ParamForm";
import { targetId } from "./formModel";
import { type StepId, stepOfKey } from "./steps";
import type { LaunchForm } from "./useLaunchForm";

/** One block of the review: its icon and title, an Edit button that opens its step, and what it holds. */
function Block({ form, id, icon, title, note, children }: { form: LaunchForm; id: StepId; icon: IconName; title: string; note?: string; children: ReactNode }) {
  return (
    <section className="launch-review-block" aria-label={title}>
      <header>
        <span className="launch-review-icon">
          <Icon name={icon} size="button" />
        </span>
        <h3>{title}</h3>
        {note && <span className="sp-muted">{note}</span>}
        <Button variant="subtle" size="compact-sm" className="launch-review-edit" aria-label={`Edit ${title}`} onClick={() => form.onStep(id)}>
          Edit
        </Button>
      </header>
      {children}
    </section>
  );
}

/** Step 4: what Launch will send, block by block, the run's name, and the refusals of the last try. */
export function ReviewStep({ form }: { form: LaunchForm }) {
  const { loaded, engine, name, setName, errors, fields, values, rows, defaultsMode, profile, chosen, profilesFailed, res, extras, configFile, oneModule, targeting, module, rule, sentScript, tasksLine, fromEntry, changed, unmounted, launchAnyway, focusField, setLaunchAnyway } = form;
  // what the server or inspect refused, each a link to its step and field (proposal §3.1, step 4)
  const problems = Object.entries(errors).filter(([key]) => key !== "form" && stepOfKey(key) !== "review");
  const changedFields = fields.filter((f) => isChanged(f, own(values, f.key)));
  const typed = rows.filter((r) => r.key.trim());
  const shown = (key: string) => {
    const field = fields.find((f) => f.key === key)!;
    const v = defaultsMode ? shownValue(field, own(values, key)) : own(values, key);
    return typeof v === "boolean" ? String(v) : (v ?? "");
  };
  return (
    <Stack gap="lg">
      {unmounted !== null && (
        <Alert>
          <Text size="sm">{unmounted}</Text>
          <Checkbox
            mt="xs"
            label="Launch anyway: these paths are not visible in the containers"
            checked={launchAnyway}
            onChange={(e) => setLaunchAnyway(e.currentTarget.checked)}
          />
        </Alert>
      )}
      {problems.length > 0 && (
        <Alert color="red" title={plural(problems.length, "problem", "problems")} role="alert">
          <ul className="launch-problems">
            {problems.map(([key, message]) => (
              <li key={key}>
                <Anchor
                  href={`#${targetId(key)}`}
                  onClick={(e) => {
                    e.preventDefault();
                    focusField(key);
                  }}
                >
                  {message}
                </Anchor>
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {errors.form && (
        <Text size="sm" c="var(--sp-state-failed-fg)" role="alert">
          {errors.form}
        </Text>
      )}
      <Block form={form} id="pipeline" icon="route" title="Pipeline">
        <dl className="launch-review-kv">
          <dt>{oneModule ? "Module" : "Pipeline"}</dt>
          <dd>{loaded ? `${loaded.name}${loaded.version ? ` ${loaded.version}` : ""}` : "Not loaded yet"}</dd>
          {fromEntry && (
            <>
              <dt>Catalog entry</dt>
              <dd>{fromEntry.name}</dd>
            </>
          )}
          {targeting && (
            <>
              <dt>Runs</dt>
              <dd>{module ? `module ${module.name}` : rule ? `rule ${rule}` : "not chosen yet"}</dd>
            </>
          )}
          <dt>Engine</dt>
          <dd>{engine ? engineName(engine) : "Not chosen yet"}{sentScript ? ` · entry script ${sentScript}` : ""}</dd>
        </dl>
      </Block>
      <Block form={form} id="parameters" icon="sliders" title="Parameters" note={changed ? `${plural(changed, "value", "values")} changed from the defaults` : "the pipeline's defaults"}>
        <dl className="launch-review-kv">
          <dt>Config profile</dt>
          <dd>{profile || "none"}</dd>
        </dl>
        {changedFields.length + typed.length > 0 && (
          <table className="launch-review-table" aria-label="Changed parameters">
            <thead>
              <tr>
                <th scope="col">Parameter</th>
                <th scope="col">This run</th>
              </tr>
            </thead>
            <tbody>
              {changedFields.map((f) => (
                <tr key={f.key}>
                  <th scope="row" className="sp-mono">{f.key}</th>
                  <td className="sp-mono">{shown(f.key)}</td>
                </tr>
              ))}
              {typed.map((r) => (
                <tr key={`row:${r.key}`}>
                  <th scope="row" className="sp-mono">{r.key}</th>
                  <td className="sp-mono">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Block>
      <Block form={form} id="where" icon="server" title="Where & resources">
        <dl className="launch-review-kv">
          <dt>Compute</dt>
          <dd>{chosen ? `${chosen.label ?? chosen.name} on ${chosen.compute}` : profilesFailed ? "the server's default" : "Not chosen yet"}</dd>
          <dt>Run resources</dt>
          <dd>{summaryLine(res.sent, extras)}</dd>
          {!oneModule && (
            <>
              <dt>Extra config</dt>
              <dd className="sp-mono">{configFile.trim() || "none"}</dd>
            </>
          )}
          <dt>Tasks</dt>
          <dd>{tasksLine()}</dd>
        </dl>
      </Block>
      <TextInput
        id="launch-run-name"
        label="Run name (optional)"
        inputWrapperOrder={["label", "input", "description", "error"]}
        value={name}
        onChange={(e) => setName(e.currentTarget.value)}
        description="Left empty, Spectio names the run after the pipeline."
        error={errors.name}
        autoComplete="off"
      />
      {loaded && engine && (
        <ParamsPreview
          engine={engine}
          fields={fields}
          values={values}
          rows={rows}
          extra={engine === "snakemake" && configFile.trim() !== "" ? keptAs(engine, configFile) : null}
          effective={defaultsMode}
        />
      )}
    </Stack>
  );
}
