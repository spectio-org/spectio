import { Button, NativeSelect, Stack, Text, TextInput } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState } from "react";
import type { Run } from "../../api";
import { entryLabel } from "../../catalog/entry";
import { Icon } from "../../icons";
import { plural } from "../../runs/stateWord";
import { EngineMark, PipelineMark, markFor } from "../../shell/EngineMark";
import { IconChip, SectionCard, Tag } from "../../shell/ui";
import { CatalogPicker, SaveToCatalog } from "../CatalogPicker";
import { EngineCards } from "../EngineCards";
import { RevisionPicker } from "../../revisions/RevisionPicker";
import { entryFiles, hasEntry } from "../guessEngine";
import { TryPipelines } from "../TryPipelines";
import { TRY_MODULES } from "../target";
import { KINDS, type Kind, MODES, SOURCES } from "./formModel";
import type { LaunchForm } from "./useLaunchForm";

/** A repository as the catalog may have written it, so `nf-core/rnaseq` and its https URL are one. */
const sameRepo = (a: string, b: string) => {
  const norm = (l: string) => l.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, "");
  return norm(a) === norm(b);
};

/** Step 1: the catalog's pipelines as the Launchpad's table under a "Path or Git repository" entry; once one
 * is loaded, that card alone, its engine and an engine choice only when the files do not settle it. */
export function PipelineStep({ form, recent }: { form: LaunchForm; recent: Run[] | null }) {
  const { setFromName, location, setLocation, revision, setRevision, loaded, loading, engine, setEngine, setMainScript, errors, catalog, catalogFailed, setEntryName, paramsFile, goTo, singleOffered, single, kind, version, setVersion, pinned, module, rules, rule, plan, revisionField, loadCatalog, entry, fromEntry, profile, targeting, oneModule, moduleName, scripts, hasMain, entryChoice, entryScript, repo, github, defaultsMode, edit, switchMode, switchKind, chooseRule, choose, clear, load, pick, unplaced, placed, guessed, engineNote } = form;
  const [pathOpen, setPathOpen] = useState<boolean | null>(null);
  const [changing, setChanging] = useState(false);
  const change = useRef<HTMLButtonElement>(null);
  const refocus = useRef(false);

  const chosenEntry = fromEntry ?? entry;
  const found = loaded ? entryFiles(loaded) : [];
  const engineSure = !!engine && hasEntry(engine, found);
  // the files settle the engine only when one engine's entry is there and it is the one in use
  const askEngine = !!loaded && !targeting && (!guessed || !engineSure || goTo === "engine" || !!errors.engine);
  const showPicked = targeting ? !!loaded : !changing && (!!loaded || loading || !!entry);
  const forced = !!errors.location || !!errors.revision || goTo === "location";
  const autoOpen = !loaded && !loading && !entry && location.trim() !== "";
  const showPath = targeting || forced || (pathOpen ?? autoOpen);

  // a link to the path field opens it, and it stays open
  useEffect(() => {
    if (goTo === "location") setPathOpen(true);
  }, [goTo]);
  // a pipeline loaded ends Change; the table is back only while the user asks for it
  useEffect(() => {
    if (loaded) setChanging(false);
  }, [loaded]);
  // after a pick its row, and the Use icon the focus was on, are gone: the focus goes to the card's Change,
  // unless the user has already moved it elsewhere
  useEffect(() => {
    if (!refocus.current || !showPicked) return;
    refocus.current = false;
    const t = setTimeout(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost) change.current?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, [showPicked]);

  // the revisions the catalog knows for this repository: the picker offers them when the repository cannot be listed
  const known = [...new Set([loaded?.revision, ...(catalog?.items ?? []).filter((e) => sameRepo(e.location, location)).map((e) => e.revision)].filter((r): r is string => !!r))];
  const revisionProps = {
    inputRef: revisionField,
    label: "Revision",
    inputWrapperOrder: ["label", "input", "description", "error"] as ("label" | "input" | "description" | "error")[],
    withAsterisk: true,
    required: true,
    value: revision,
    error: errors.revision,
    description: "Tag, branch or commit",
    spellCheck: false,
    autoComplete: "off",
    style: { flex: "1 1 200px", maxWidth: 260 },
  };

  const pathFields = (
    <div id="launch-path" className="launch-path">
      <div className="launch-path-row">
        <TextInput
          style={{ flex: "999 1 280px" }}
          id="launch-location"
          label={!targeting ? "Pipeline" : kind === "module" ? "Module" : "Snakemake pipeline"}
          inputWrapperOrder={["label", "input", "description", "error"]}
          value={location}
          onChange={(e) => edit(setLocation, e.currentTarget.value)}
          error={errors.location}
          placeholder={targeting ? undefined : "/g/lab/pipeline or nf-core/rnaseq"}
          description={
            targeting ? (
              kind === "module" ? (
                "A registry module such as nf-core/fastqc, or a module directory."
              ) : (
                "An absolute path or a Git repository."
              )
            ) : github ? (
              <span>Read as GitHub: {github}</span>
            ) : (
              "An absolute path, a GitHub name or a Git URL."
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
            description={pinned ?? "Left empty, Load pins the current one."}
            spellCheck={false}
            autoComplete="off"
          />
        )}
        {repo && !moduleName && <RevisionPicker {...revisionProps} location={location} known={known} onChange={(v) => edit(setRevision, v)} />}
        <Button type="button" variant="default" className="launch-path-load" onClick={() => load()} aria-busy={loading || undefined}>
          {loading ? (repo ? "Fetching…" : "Loading…") : "Load"}
        </Button>
      </div>
      {!targeting && <TryPipelines runs={recent} onPick={pick} saved={catalog?.items.filter((e) => e.revision === null).map((e) => e.location)} />}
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
    </div>
  );

  const engineLabel = engine ? `${engine === "nextflow" ? "Nextflow" : "Snakemake"}${loaded?.engine_versions[engine] ? ` ${loaded.engine_versions[engine]}` : ""}` : null;
  const picked = showPicked ? (
    <div className="launch-picked" data-loaded={loaded ? true : undefined} aria-busy={loading || undefined}>
      <div className="launch-picked-main">
        <span className="launch-picked-mark">
          {loaded && markFor(guessed, loaded.name) ? <PipelineMark engine={engine ?? guessed} name={loaded.name} size={32} /> : chosenEntry ? <EngineMark engine={chosenEntry.engine} size={32} named /> : <Icon name="folder" size="tile" />}
        </span>
        <div className="launch-picked-text">
          <div className="launch-picked-title">
            <span className="launch-picked-name">{chosenEntry ? entryLabel(chosenEntry) : (loaded?.name ?? location)}</span>
            {(loaded?.version ?? loaded?.revision) && <Tag><span className="sp-mono">{loaded?.version ?? loaded?.revision}</span></Tag>}
            {engineLabel && <Tag>{engineLabel}</Tag>}
            {loaded ? <Tag tone="ok" icon="check">Loaded</Tag> : <Tag tone="info">Reading the pipeline…</Tag>}
          </div>
          {loaded &&
            (module ? (
              <>
                {module.description && <Text size="sm">{module.description}</Text>}
                <div className="launch-picked-tags">
                  <Tag tone="brand">{module.source === "registry" ? "from the registry" : "local"}</Tag>
                  {loaded.engine_versions.nextflow && <Tag>{`Nextflow ${loaded.engine_versions.nextflow}`}</Tag>}
                  {module.source === "registry" && <Tag>checksum: after install</Tag>}
                </div>
              </>
            ) : (
              <Text size="sm" c="dimmed">
                {loaded.revision ? `Git repository at ${loaded.revision}` : "A directory on this machine"}
                {found.length ? ` · ${found.join(", ")}` : ""}
                {` · ${SOURCES[loaded.schema_source]}`}
              </Text>
            ))}
          {chosenEntry && (chosenEntry.profile || chosenEntry.params_file) && (
            <div className="launch-picked-tags">
              {chosenEntry.profile && <Tag icon="tag">{`profile ${chosenEntry.profile}`}</Tag>}
              {chosenEntry.params_file && <Tag icon="file">{chosenEntry.params_file}</Tag>}
            </div>
          )}
          {paramsFile && (
            <Text size="sm" c="dimmed" aria-live="polite">
              {paramsFile.error
                ? `${paramsFile.path} could not be read: ${paramsFile.error}`
                : [
                    `${plural(placed, "value", "values")} of ${paramsFile.path} ${placed === 1 ? "fills" : "fill"} the form${defaultsMode ? ", as its effective defaults (api §5.12)" : " and read changed"}.`,
                    unplaced.length > 0 &&
                      `${plural(unplaced.length, "value", "values")} of ${paramsFile.path} ${unplaced.length === 1 ? "has" : "have"} no field in this form, and ${unplaced.length === 1 ? "is" : "are"} not sent: ${unplaced.join(", ")}`,
                  ]
                    .filter(Boolean)
                    .join(" ")}
            </Text>
          )}
        </div>
      </div>
      <div className="launch-picked-actions">
        {!targeting && (
          <>
            <Button variant="default" ref={change} onClick={() => setChanging(true)}>Change</Button>
            <Button variant="subtle" onClick={clear}>Clear and start empty</Button>
          </>
        )}
        {!targeting && loaded && !module && (
          <SaveToCatalog
            data={catalog}
            failed={catalogFailed}
            entry={fromEntry}
            pipeline={loaded.name}
            draft={{ engine: engine ?? "nextflow", location: loaded.location, revision: loaded.revision ?? "", profile, params_file: "", profiles: fromEntry?.profiles ?? [], default_profile: fromEntry?.default_profile ?? "", presets: fromEntry?.presets ?? [], engine_version: fromEntry?.engine_version ?? "" }}
            onSaved={(item) => void loadCatalog().then(() => (setEntryName(item.name), setFromName(item.name)))}
          />
        )}
      </div>
    </div>
  ) : null;

  return (
    <Stack gap="lg">
      {singleOffered && (
        <div className="launch-what" role="radiogroup" aria-label="What to run">
          {MODES.map((m, i) => (
            <label key={m.title} className="launch-mode">
              <IconChip icon={m.icon} size="lg" section="launch" />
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
      <SectionCard
        id="launch-pipeline"
        icon="route"
        section="launch"
        title={targeting ? (kind === "module" ? "Module" : "Rule") : "Pipeline"}
        description={targeting ? undefined : "Your saved pipelines: launch one in a click, or add a path or Git repository."}
        actions={!targeting && catalog && !catalogFailed && <Link to="/catalog" className="launch-cat-edit">Manage pipelines</Link>}
      >
        <Stack gap="md">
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
          {targeting && picked}
          {!targeting && (
            <CatalogPicker
              data={catalog}
              failed={catalogFailed}
              onRetry={loadCatalog}
              chosen={entry}
              picked={picked}
              pathOpen={showPath}
              onPath={() => {
                if (!showPath) setTimeout(() => document.getElementById("launch-location")?.focus(), 0);
                setPathOpen(!showPath);
              }}
              onKeep={changing && (loaded || entry) ? () => setChanging(false) : undefined}
              onPick={(e) => {
                setChanging(false);
                refocus.current = true;
                if (e.name !== entry?.name) choose(e.name);
              }}
            />
          )}
          {showPath && pathFields}
          {targeting && rules !== null && (
            <Stack gap="xs">
              <Text size="sm" fw={500}>
                <span id="launch-rule-label">Rule</span>
                <span className="launch-quiet">{` · ${plural(rules.length, "rule", "rules")}`}</span>
              </Text>
              {/* one toggle button per rule, a radio each (CLAUDE.md: native buttons, named by the rule) */}
              <div id="launch-rule" className="launch-rules" role="radiogroup" aria-labelledby="launch-rule-label" aria-describedby={errors.rule ? "launch-rule-error" : undefined}>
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
                    </>
                  )}
                </div>
              )}
              {rule && <span className="sp-mono">snakemake … {rule}</span>}
            </Stack>
          )}
          {askEngine && (
            <EngineCards
              value={engine}
              onChange={(e) => setEngine(e)}
              versions={loaded?.engine_versions}
              note={!guessed || !engineSure ? engineNote : null}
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
              description={hasMain ? "main.nf when left as is" : undefined}
              error={errors.main_script}
            />
          )}
        </Stack>
      </SectionCard>
    </Stack>
  );
}
