import { Button, Group, NativeSelect, Paper, Stack, Text, TextInput } from "@mantine/core";
import { Fragment } from "react";
import type { Run } from "../../api";
import { Icon } from "../../icons";
import { plural } from "../../runs/stateWord";
import { EngineMark, PipelineMark, markFor } from "../../shell/EngineMark";
import { FoldSection } from "../../shell/FoldSection";
import { CatalogPicker, SaveToCatalog } from "../CatalogPicker";
import { EngineButtons } from "../EngineButtons";
import { entryFiles } from "../guessEngine";
import { TryPipelines } from "../TryPipelines";
import { TRY_MODULES } from "../target";
import { KINDS, type Kind, MODES, SOURCES } from "./formModel";
import type { LaunchForm } from "./useLaunchForm";


export function PipelineStep({ form, recent }: { form: LaunchForm; recent: Run[] | null }) {
  const { setFromName, location, setLocation, revision, setRevision, loaded, loading, engine, setEngine, setMainScript, errors, catalog, catalogFailed, setEntryName, paramsFile, goTo, singleOffered, single, kind, version, setVersion, pinned, module, rules, rule, plan, revisionField, loadCatalog, entry, fromEntry, profile, targeting, oneModule, moduleName, scripts, hasMain, entryChoice, entryScript, repo, github, defaultsMode, edit, switchMode, switchKind, chooseRule, choose, clear, load, pick, unplaced, placed, guessed, engineNote } = form;
  return (
    <Stack gap="lg">
    {singleOffered && (
      <div className="launch-what" role="radiogroup" aria-label="What to run">
        {MODES.map((m, i) => (
          <label key={m.title} className="launch-mode">
            <span className="launch-mode-icon">
              <Icon name={m.icon} size="tile" />
            </span>
            <span className="sp-grow">
              <span id={`launch-mode-${i}`} className="launch-mode-title">
                {m.title}
              </span>
              <span id={`launch-mode-${i}-sub`} className="launch-mode-sub">
                {m.sub}
              </span>
            </span>
            <input
              type="radio"
              name="launch-what"
              aria-labelledby={`launch-mode-${i}`}
              aria-describedby={`launch-mode-${i}-sub`}
              checked={single === m.single}
              onChange={() => switchMode(m.single)}
            />
          </label>
        ))}
      </div>
    )}
    <FoldSection
      id="launch-pipeline"
      icon="route"
      title={targeting ? (kind === "module" ? "Module" : "Rule") : "Pipeline"}
      card
      reveal={goTo === "location" || goTo === "engine" || goTo === "main_script" || goTo === "rule"}
    >
      {targeting && (
        <div className="launch-seg" role="radiogroup" aria-label="Kind of step">
          {(Object.keys(KINDS) as Kind[]).map((k) => (
            <label key={k}>
              <input type="radio" name="launch-kind" className="sp-sr" checked={kind === k} onChange={() => switchKind(k)} />
              <EngineMark engine={KINDS[k].engine} size={16} named />
              {KINDS[k].label}
            </label>
          ))}
        </div>
      )}
      {!targeting && <CatalogPicker data={catalog} failed={catalogFailed} onRetry={loadCatalog} chosen={entry} onChoose={choose} onClear={clear}>
        {paramsFile && (
          <p className="sp-muted" aria-live="polite">
            {paramsFile.error
              ? `${paramsFile.path} could not be read: ${paramsFile.error}`
              : [
                  `${plural(placed, "value", "values")} of ${paramsFile.path} ${placed === 1 ? "fills" : "fill"} the form${defaultsMode ? ", as its effective defaults (api §5.12)" : " and read changed"}.`,
                  unplaced.length > 0 &&
                    `${plural(unplaced.length, "value", "values")} of ${paramsFile.path} ${unplaced.length === 1 ? "has" : "have"} no field in this form, and ${unplaced.length === 1 ? "is" : "are"} not sent: ${unplaced.join(", ")}`,
                ]
                  .filter(Boolean)
                  .join(" ")}
          </p>
        )}
      </CatalogPicker>}
      {!targeting && <TryPipelines runs={recent} onPick={pick} saved={catalog?.items.filter((e) => e.revision === null).map((e) => e.location)} />}
      <Group align="flex-start" gap="sm" wrap="wrap">
        <TextInput
          style={{ flex: "999 1 280px" }}
          id="launch-location"
          label={!targeting ? "Pipeline" : kind === "module" ? "Module" : "Snakemake pipeline"}
          inputWrapperOrder={["label", "input", "description", "error"]}
          value={location}
          onChange={(e) => edit(setLocation, e.currentTarget.value)}
          error={errors.location}
          description={
            targeting ? (
              kind === "module" ? (
                "A registry module such as nf-core/fastqc, or the absolute path of a module directory."
              ) : (
                "An absolute path or a Git repository; Load lists its rules."
              )
            ) : (
            <>
              An absolute path your account can read, a GitHub or nf-core name such as
              nf-core/rnaseq, or an https:// or ssh URL.
              {github && (
                <>
                  <br />
                  <span>Read as GitHub: {github}</span>
                </>
              )}
            </>
            )
          }
          spellCheck={false}
          autoComplete="off"
        />
        {moduleName && (
          <TextInput
            style={{ flex: "1 1 220px", maxWidth: 260 }}
            id="launch-version"
            label="Version"
            inputWrapperOrder={["label", "input", "description", "error"]}
            value={version}
            onChange={(e) => edit(setVersion, e.currentTarget.value)}
            error={errors.version}
            description={pinned ?? "A pinned version; left empty, Load pins the registry's current one."}
            spellCheck={false}
            autoComplete="off"
          />
        )}
        {repo && !moduleName && (
          <TextInput
            style={{ flex: "1 1 220px", maxWidth: 260 }}
            ref={revisionField}
            label="Revision"
            inputWrapperOrder={["label", "input", "description", "error"]}
            withAsterisk
            required
            value={revision}
            onChange={(e) => edit(setRevision, e.currentTarget.value)}
            error={errors.revision}
            description="Tag, branch or commit; required for a Git repository."
            spellCheck={false}
            autoComplete="off"
          />
        )}
        <Button
          type="button"
          variant="default"
          mt={24}
          onClick={() => load()}
          aria-busy={loading || undefined}
        >
          {loading ? (repo ? "Fetching…" : "Loading…") : "Load"}
        </Button>
      </Group>
      {oneModule && (
        <div className="launch-try" role="group" aria-labelledby="launch-try-modules">
          <span id="launch-try-modules" className="launch-try-label">
            Try:
          </span>
          {TRY_MODULES.map((m) => (
            <button key={m} type="button" className="launch-chip" aria-label={`Try ${m}`} onClick={() => edit(setLocation, m)}>
              {m}
            </button>
          ))}
        </div>
      )}
      {loaded && (
        <Paper bg="var(--sp-surface-subtle)" p="sm" mt="sm" className="launch-loaded" data-loaded>
          <span className="launch-loaded-mark">
            {markFor(guessed, loaded.name) ? (
              <PipelineMark engine={guessed} name={loaded.name} size={24} />
            ) : (
              <Icon name="folder" size="tile" />
            )}
          </span>
          <div className="sp-grow">
            <Text fw={600}>
              {loaded.name}
              {loaded.version ? ` ${loaded.version}` : ""}
            </Text>
            {module ? (
              <>
                {module.description && <Text size="sm">{module.description}</Text>}
                <div className="launch-chips">
                  <span className="launch-chip" data-tone="accent">
                    {module.source === "registry" ? "from the registry" : "local"}
                  </span>
                  {loaded.engine_versions.nextflow && <span className="launch-chip">{`Nextflow ${loaded.engine_versions.nextflow}`}</span>}
                  {module.source === "registry" && <span className="launch-chip">checksum: after install</span>}
                </div>
              </>
            ) : (
              <Text size="sm" c="dimmed">
                {loaded.revision ? `A Git repository at ${loaded.revision}` : "A directory on this machine"}
                {entryFiles(loaded).length ? ` · ${entryFiles(loaded).join(", ")} found` : ""}
                {` · ${SOURCES[loaded.schema_source]}`}
              </Text>
            )}
          </div>
          <span className="launch-loaded-status">
            <Icon name="check" />
            <span>Loaded</span>
          </span>
          {!module && <SaveToCatalog
            data={catalog}
            failed={catalogFailed}
            entry={fromEntry}
            pipeline={loaded.name}
            draft={{ engine: engine ?? "nextflow", location: loaded.location, revision: loaded.revision ?? "", profile, params_file: "", profiles: fromEntry?.profiles ?? [], default_profile: fromEntry?.default_profile ?? "" }}
            onSaved={(item) => void loadCatalog().then(() => (setEntryName(item.name), setFromName(item.name)))}
          />}
        </Paper>
      )}
      {targeting && rules !== null && (
        <Stack gap="xs" mt="sm">
          <Text size="sm" fw={500}>
            <span id="launch-rule-label">Rule</span>
            <span className="launch-quiet">{` · ${plural(rules.length, "rule", "rules")}; the jobs the rule needs run with it`}</span>
          </Text>
          {/* one toggle button per rule, a radio each (CLAUDE.md: native buttons, named by the rule) */}
          <div
            id="launch-rule"
            className="launch-rules"
            role="radiogroup"
            aria-labelledby="launch-rule-label"
            aria-describedby={errors.rule ? "launch-rule-error" : undefined}
          >
            {rules.map((r) => {
              const target = r === rule;
              const needed = !target && plan?.state === "ok" && Object.hasOwn(plan.jobs, r);
              return (
                <button key={r} type="button" role="radio" aria-checked={target} data-needed={needed || undefined} className="launch-rule" onClick={() => chooseRule(r)}>
                  <span>{r}</span>
                  {(target || needed) && (
                    <>
                      {" "}
                      <small>{target ? "target" : "needed"}</small>
                    </>
                  )}
                </button>
              );
            })}
          </div>
          {errors.rule && (
            <Text id="launch-rule-error" size="sm" c="var(--sp-state-failed-fg)" role="alert">
              {errors.rule}
            </Text>
          )}
          {plan && (
            <div role="status" aria-labelledby="launch-plan-title" className="launch-plan">
              <h3 id="launch-plan-title" className="launch-plan-title">
                What will run
                {plan.state === "ok" && <span className="launch-quiet">{` · dry run, ${plural(plan.total, "job", "jobs")}`}</span>}
              </h3>
              {plan.state === "counting" && <p>Counting the jobs…</p>}
              {plan.state === "failed" && <p>{`The dry run failed: ${plan.error}`}</p>}
              {plan.state === "ok" && (
                <>
                  <ol className="launch-plan-steps">
                    {Object.entries(plan.jobs).map(([r, n]) => (
                      <li key={r}>
                        <span className="launch-plan-node" data-target={r === rule || undefined}>
                          <span className="sp-mono">{r}</span>
                          <span>{`${plural(n, "job", "jobs")}${r === rule ? " · target" : ""}`}</span>
                        </span>
                      </li>
                    ))}
                  </ol>
                  {rules.some((r) => !Object.hasOwn(plan.jobs, r)) && (
                    <p className="launch-chips">
                      Not run:
                      {rules
                        .filter((r) => !Object.hasOwn(plan.jobs, r))
                        .map((r) => (
                          <Fragment key={r}>
                            {" "}
                            <span className="launch-chip">{r}</span>
                          </Fragment>
                        ))}
                    </p>
                  )}
                  <p className="sp-muted">The rule and the jobs it needs, counted from an empty directory</p>
                </>
              )}
            </div>
          )}
          {rule && <span className="sp-mono">snakemake … {rule}</span>}
        </Stack>
      )}
      <Stack gap="md" mt="md">
        {!targeting && (
          <EngineButtons
            value={engine}
            onChange={(e) => setEngine(e)}
            note={engineNote}
            error={errors.engine}
          />
        )}
        {entryChoice && (
          <NativeSelect
            id="launch-main-script"
            label="Entry script"
            inputWrapperOrder={["label", "input", "description", "error"]}
            required={!hasMain}
            withAsterisk={!hasMain}
            value={entryScript}
            onChange={(e) => setMainScript(e.currentTarget.value || null)}
            data={[
              ...(hasMain ? [] : [{ value: "", label: "(choose one)" }]),
              ...scripts,
              // a copied entry script this pipeline no longer lists stays visible, since Launch sends it
              ...(entryScript && !scripts.includes(entryScript) ? [{ value: entryScript, label: `${entryScript} (not found)` }] : []),
            ]}
            description={`The Nextflow script the run starts from · run by its path${hasMain ? "; main.nf when left as is" : ""}`}
            error={errors.main_script}
          />
        )}
      </Stack>
    </FoldSection>
    </Stack>
  );
}
