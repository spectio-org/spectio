import { NativeSelect, Stack, Text } from "@mantine/core";
import { Suspense, lazy, useMemo, useState } from "react";
import { type SheetColumn, sheetColumns } from "../../catalog/pipelineData";
import { engineName } from "../../runs/stateWord";
import { useFeatures, GRAPH_VIEW } from "../../runs/graph/features";
import { IconChip, SectionCard, Tag } from "../../shell/ui";
import type { Section } from "../schemaFields";
import { InputsCards, RawConfig, SentLine, cardKeys, chosenMode } from "./InputsCards";
import { KeyValueRows, ParamGroup, ParamRows } from "./ParamForm";
import { PathBase, type PickerInfo, PickerDetails } from "./PathPicker";
import type { LaunchForm } from "./useLaunchForm";

// the Workflow map, with React Flow and dagre: a lazy chunk (issue #160)
const LaunchMap = lazy(() => import("../../runs/graph/LaunchMap").then((m) => ({ default: m.LaunchMap })));

export function ParametersStep({ form }: { form: LaunchForm }) {
  const graphOn = useFeatures().includes(GRAPH_VIEW);
  const [mapOpen, setMapOpen] = useState(false);
  const { loaded, engine, setPicked, values, rows, errors, tried, goTo, profilesDown, module, profile, profileNote, sentScript, skipped, defaultsMode, incomplete, sections, fields, hints, changed, dropUnmounted, editParam, editRows, reaskProfiles, notes, sheetTexts, editSheet } = form;
  const tables = useMemo(() => ({ texts: sheetTexts, edit: editSheet }), [sheetTexts, editSheet]);
  const version = engine ? loaded?.engine_versions[engine] : null;
  // inspect's samplesheets (api §5, 2026-12-07): each one's columns, under its field
  const sheets = useMemo(() => {
    const found: Record<string, SheetColumn[]> = {};
    for (const [name, schema] of Object.entries(loaded?.samplesheets ?? {})) {
      const columns = sheetColumns(schema);
      if (columns?.length) found[name] = columns;
    }
    return found;
  }, [loaded]);
  const count = (
    <>
      {module ? <Tag>{`${fields.filter((f) => f.required).length} required`}</Tag> : null}
      {changed > 0 ? <Tag tone="brand">{`${changed} changed`}</Tag> : <Tag>defaults</Tag>}
    </>
  );
  const base = loaded?.location?.startsWith("/") ? loaded.location : "";
  // inputs K: the cards first (What do you analyse?, References, Output), then Settings, the rest
  const inputs = loaded?.inputs && !module ? loaded.inputs : null;
  const [raw, setRaw] = useState(false);
  const mode = inputs ? chosenMode(form, inputs) : null;
  const pickerInfo = useMemo(() => {
    const schemas = loaded?.samplesheets ?? {};
    const main = inputs?.main[0]?.key;
    return (key: string): PickerInfo => ({
      sheetSchema: Object.hasOwn(schemas, key) ? schemas[key] : undefined,
      convention: inputs?.convention && key === main ? { convention: inputs.convention, mode, modes: inputs.mode?.choices ?? [], checks: inputs.checks } : null,
    });
  }, [loaded, inputs, mode]);
  const settings: Section[] = useMemo(() => {
    if (!inputs) return sections;
    const taken = cardKeys(inputs);
    const first = inputs.first.map((k) => fields.find((f) => f.key === k)).filter((f) => f !== undefined);
    for (const f of first) taken.add(f.key);
    const rest = sections.map((sec) => ({ ...sec, fields: sec.fields.filter((f) => !taken.has(f.key) && !taken.has(f.path[0])) })).filter((sec) => sec.fields.length);
    return first.length ? [{ title: "Shown first", description: "The keys the catalog entry puts first", icon: null, fields: first }, ...rest] : rest;
  }, [inputs, sections, fields]);
  const snakemakeConfig = engine === "snakemake" && !module;
  return (
    <PathBase.Provider value={base}>
    <PickerDetails.Provider value={pickerInfo}>
    <Stack gap="lg">
      <SectionCard
        id="launch-config-profile"
        icon="tag"
        section="launch"
        title="Config profile"
        description={engine && version ? `${engineName(engine)} ${version}, installed on the server` : undefined}
      >
        <NativeSelect
          label={engine ? `${engineName(engine)} profile${engine === "nextflow" ? " (-profile)" : ""}` : "Engine profile"}
          inputWrapperOrder={["label", "input", "description", "error"]}
          value={profile}
          onChange={(e) => {
            setPicked(e.currentTarget.value);
            dropUnmounted(); // the profile owns the software: the refusal is stale (CR-01)
            reaskProfiles(e.currentTarget.value);
          }}
          data={[
            { value: "", label: "(none)" },
            ...(loaded?.profiles ?? []),
            // a copied profile this pipeline does not list stays visible, since Launch sends it
            ...(profile && !loaded?.profiles.includes(profile) ? [{ value: profile, label: `${profile} (not in this pipeline)` }] : []),
          ]}
          description={
            profileNote || profilesDown ? (
              <>
                {profileNote}
                {profileNote && profilesDown && <br />}
                {profilesDown && "Could not read the profile's values: the form shows the previous ones"}
              </>
            ) : undefined
          }
          error={errors.profile}
        />
      </SectionCard>
      {inputs && <InputsCards form={form} sheets={sheets} tables={tables} inputs={inputs} />}
      {loaded && sections.length > 1 && (
        <section className="launch-params-sec" aria-labelledby="launch-params-title" id="launch-params">
          <header className="launch-params-head">
            <IconChip icon="sliders" section="launch" />
            <h2 id="launch-params-title" className="launch-params-title">
              {module ? "Module inputs" : inputs ? "Settings" : "Parameters"}
            </h2>
            {snakemakeConfig && (
              <div className="launch-inputs-tabs" role="tablist" aria-label="Settings view">
                <button type="button" role="tab" className="launch-inputs-tab" aria-selected={!raw} tabIndex={raw ? -1 : 0} onClick={() => setRaw(false)} onKeyDown={(e) => (e.key === "ArrowRight" || e.key === "ArrowLeft") && setRaw(true)}>
                  Form
                </button>
                <button type="button" role="tab" className="launch-inputs-tab" aria-selected={raw} tabIndex={raw ? 0 : -1} onClick={() => setRaw(true)} onKeyDown={(e) => (e.key === "ArrowRight" || e.key === "ArrowLeft") && setRaw(false)}>
                  Raw YAML
                </button>
              </div>
            )}
          </header>
          {inputs && <SentLine form={form} />}
          {raw && snakemakeConfig && <RawConfig form={form} />}
          {skipped.length > 0 && <Text size="sm" c="dimmed">{`Not in the form: ${skipped.join(", ")}; set them in the pipeline's own config.`}</Text>}
          {!(raw && snakemakeConfig) && <Stack gap="md">
            {settings.map((section, i) => (
              <ParamGroup
                key={`${loaded.location}:${i}`}
                id={`params-g${i}`}
                section={section}
                reveal={section.fields.some((f) => goTo === `params.${f.key}`)}
                notes={notes}
                hints={hints}
                values={values}
                errors={errors}
                tried={tried}
                prefill={defaultsMode}
                incomplete={incomplete}
                sheets={sheets}
                tables={tables}
                onChange={editParam}
              />
            ))}
          </Stack>}
        </section>
      )}
      {loaded && sections.length <= 1 && (
        <SectionCard id="launch-params" icon="sliders" section="launch" title={module ? "Module inputs" : inputs ? "Settings" : "Parameters"} actions={count}>
          {skipped.length > 0 && <Text size="sm" c="dimmed" mb="sm">{`Not in the form: ${skipped.join(", ")}; set them in the pipeline's own config.`}</Text>}
          {inputs && sections.length === 1 && <SentLine form={form} />}
          {sections.length === 1 && (
            <ParamRows
              fields={settings.flatMap((sec) => sec.fields)}
              notes={notes}
              hints={hints}
              values={values}
              errors={errors}
              tried={tried}
              prefill={defaultsMode}
              incomplete={incomplete}
              sheets={sheets}
              tables={tables}
              onChange={editParam}
            />
          )}
          {sections.length === 0 && <KeyValueRows rows={rows} onChange={editRows} />}
        </SectionCard>
      )}
      {loaded && graphOn && (
        <SectionCard id="launch-map" icon="route" section="launch" title="Workflow map" collapsible open={mapOpen} onOpenChange={setMapOpen}>
          {mapOpen && (
            <Suspense fallback={<p className="sp-muted">Loading the map…</p>}>
              <LaunchMap location={loaded.location} revision={loaded.revision} name={loaded.name} mainScript={sentScript} />
            </Suspense>
          )}
        </SectionCard>
      )}
    </Stack>
    </PickerDetails.Provider>
    </PathBase.Provider>
  );
}
