import { Alert, Anchor, Checkbox, Stack, Text, TextInput } from "@mantine/core";
import { useState } from "react";
import { label as envLabel } from "../../environments/fields";
import { engineName, executorLabel, plural } from "../../runs/stateWord";
import { SectionCard, Tag } from "../../shell/ui";
import { keptAs, summaryLine } from "../RunExtras";
import { isChanged, own, shownValue } from "../schemaFields";
import { ParamsPreview } from "./ParamForm";
import { targetId } from "./formModel";
import { cacheEffects, resumeChanges } from "../resumeCache";
import { buildParams } from "../schemaFields";
import type { LaunchForm } from "./useLaunchForm";

/** Step 5: what blocks Launch as a short list of links, the run's name, what Launch will send, and the
 * facts the server decides in a folded Details. */
export function ReviewStep({ form }: { form: LaunchForm }) {
  const { resumeOf, prefill, leaves, pinnedVersion, stepOf, testSent, scenario, softwareNote, loaded, engine, name, setName, errors, fields, values, rows, defaultsMode, profile, chosen, profilesFailed, res, extras, configFile, oneModule, targeting, module, rule, sentScript, tasksLine, fromEntry, server, headLine, runDirectory, missing, configRefused, unmounted, launchAnyway, focusField, setLaunchAnyway } = form;
  const [details, setDetails] = useState(false);
  // what blocks Launch, and what the server or inspect refused: each a link to its step and field
  const refused = Object.entries(errors).filter(([key]) => key !== "form" && stepOf(key) !== "review");
  const blockers = missing.filter((r) => r.to && !(configRefused && r.to === "config_file"));
  const problems = [...blockers.map((r) => ({ key: r.to!, message: r.text })), ...refused.filter(([key]) => !blockers.some((r) => r.to === key)).map(([key, message]) => ({ key, message }))];
  const changedFields = fields.filter((f) => isChanged(f, own(values, f.key)));
  const typed = rows.filter((r) => r.key.trim());
  const shown = (key: string) => {
    const field = fields.find((f) => f.key === key)!;
    const v = defaultsMode ? shownValue(field, own(values, key)) : own(values, key);
    return typeof v === "boolean" ? String(v) : (v ?? "");
  };
  const version = pinnedVersion || (engine ? loaded?.engine_versions[engine] : null);
  // Resume with changes (next-wave T4): each change and whether the engine keeps its cache for it
  let effects: ReturnType<typeof cacheEffects> | null = null;
  if (resumeOf && prefill && engine) {
    try {
      effects = cacheEffects(engine, resumeChanges(prefill.template, buildParams(fields, values, rows, leaves), res.sent));
    } catch {
      effects = null; // a JSON field still being typed: Before Launch lists it
    }
  }
  const error =
    problems.length > 0 || errors.form ? (
      <>
        {problems.length > 0 && (
          <>
            <strong>{plural(problems.length, "thing to fix", "things to fix")}</strong>
            <ul className="launch-problems">
              {problems.map(({ key, message }) => (
                <li key={`${key}:${message}`}>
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
          </>
        )}
        {errors.form && <p>{errors.form}</p>}
      </>
    ) : undefined;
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
      <SectionCard id="launch-review" icon="play" section="launch" title="Review" error={error}>
        <TextInput
          id="launch-run-name"
          label="Run name (optional)"
          inputWrapperOrder={["label", "input", "description", "error"]}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          placeholder={loaded ? loaded.name : undefined}
          error={errors.name}
          autoComplete="off"
        />
      </SectionCard>
      {effects && (
        <SectionCard id="launch-resume-cache" icon="reload" section="launch" title="What the resume keeps" description={`Resuming ${prefill?.run}: ${engine === "nextflow" ? "Nextflow runs with -resume" : "Snakemake runs again in the same directory"}, in the same launch directory.`}>
          {effects.length === 0 ? (
            <p className="sp-muted">Nothing changed: every finished task is reused.</p>
          ) : (
            <table className="launch-review-table" aria-label="Changes and the cache">
              <thead>
                <tr>
                  <th scope="col">Change</th>
                  <th scope="col">Cache</th>
                  <th scope="col">Why</th>
                </tr>
              </thead>
              <tbody>
                {effects.map((e) => (
                  <tr key={e.what}>
                    <th scope="row">{e.what}</th>
                    <td>{e.keeps === "all" ? <Tag tone="ok">Kept</Tag> : <Tag tone="warn">Partly rerun</Tag>}</td>
                    <td>{e.why}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>
      )}
      {changedFields.length + typed.length > 0 && (
        <SectionCard id="launch-changed" icon="sliders" section="launch" title="Changed parameters" actions={<Tag tone="brand">{plural(changedFields.length + typed.length, "value", "values")}</Tag>}>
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
                  <th scope="row">{f.key}</th>
                  <td className="sp-mono">{shown(f.key)}</td>
                </tr>
              ))}
              {typed.map((r) => (
                <tr key={`row:${r.key}`}>
                  <th scope="row">{r.key}</th>
                  <td className="sp-mono">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SectionCard>
      )}
      <SectionCard id="launch-details" icon="list" section="launch" title="Details" collapsible open={details} onOpenChange={setDetails}>
        {details && (
          <dl className="launch-review-kv">
            <dt>{oneModule ? "Module" : "Pipeline"}</dt>
            <dd>{loaded ? `${loaded.name}${loaded.version ? ` ${loaded.version}` : ""}${fromEntry ? `, Launchpad pipeline ${fromEntry.name}` : ""}` : "Not loaded yet"}</dd>
            {targeting && (
              <>
                <dt>Runs</dt>
                <dd>{module ? `module ${module.name}` : rule ? `rule ${rule}` : "not chosen yet"}</dd>
              </>
            )}
            <dt>Engine</dt>
            <dd>
              {engine ? `${engineName(engine)} ${version ?? "(version not found)"}${pinnedVersion ? ", pinned for this run" : ", installed on the server"}` : "Not chosen yet"}
              {sentScript ? ` · entry script ${sentScript}` : ""}
            </dd>
            {Object.keys(testSent).length > 0 && (
              <>
                <dt>Pipeline test</dt>
                <dd>
                  {scenario ? `${scenario.name} (${scenario.source})` : "typed by hand"}
                  <span className="sp-mono">
                    {[
                      testSent.workdir && ` · directory ${testSent.workdir}`,
                      testSent.params_file && ` · config ${testSent.params_file}`,
                      testSent.main_script && ` · Snakefile ${testSent.main_script}`,
                      testSent.workflow_profile && ` · profile ${testSent.workflow_profile}`,
                      testSent.targets?.length && ` · targets ${testSent.targets.join(" ")}`,
                    ].filter(Boolean).join("")}
                  </span>
                </dd>
              </>
            )}
            <dt>Config profile</dt>
            <dd>{profile || "none"}</dd>
            <dt>Compute</dt>
            <dd>
              {chosen ? `${envLabel(chosen)} on ${chosen.compute} (${executorLabel(chosen.executor)})` : profilesFailed ? "the server's default" : "Not chosen yet"}
              {softwareNote && <span className="sp-muted">{` · ${softwareNote}`}</span>}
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
            <dd className="sp-mono">{runDirectory}</dd>
            <dt>Login node</dt>
            <dd>{server?.node ?? "…"}</dd>
          </dl>
        )}
      </SectionCard>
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
