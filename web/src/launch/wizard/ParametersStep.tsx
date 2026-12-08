import { NativeSelect, Stack, Text } from "@mantine/core";
import { Suspense, lazy, useMemo, useState } from "react";
import { engineName } from "../../runs/stateWord";
import { useFeatures, GRAPH_VIEW } from "../../runs/graph/features";
import { IconChip, SectionCard, Tag } from "../../shell/ui";
import type { Section } from "../schemaFields";
import { CardsContext, RawConfig, SentLine, cardKeys, useCards } from "./InputsCards";
import { KeyValueRows, ParamGroup, ParamRows } from "./ParamForm";
import type { LaunchForm } from "./useLaunchForm";

// the Workflow map, with React Flow and dagre: a lazy chunk (issue #160)
const LaunchMap = lazy(() => import("../../runs/graph/LaunchMap").then((m) => ({ default: m.LaunchMap })));

export function ParametersStep({ form }: { form: LaunchForm }) {
  const graphOn = useFeatures().includes(GRAPH_VIEW);
  const [mapOpen, setMapOpen] = useState(false);
  const { fromEntry, applyPreset, presetNote, loaded, engine, setPicked, values, rows, errors, tried, goTo, profilesDown, module, profile, profileNote, sentScript, skipped, defaultsMode, incomplete, sections, fields, hints, changed, dropUnmounted, editParam, editRows, reaskProfiles, notes } = form;
  const cards = useCards(form);
  const { tables, sheets, inputs } = cards;
  const version = engine ? loaded?.engine_versions[engine] : null;
  const count = (
    <>
      {module ? <Tag>{`${fields.filter((f) => f.required).length} required`}</Tag> : null}
      {changed > 0 ? <Tag tone="brand">{`${changed} changed`}</Tag> : <Tag>defaults</Tag>}
    </>
  );
  // the Inputs step's cards (Data, reference data, Output) hold their keys: Settings shows the rest,
  // so nothing appears twice (Thomas, 2026-12-08)
  const [raw, setRaw] = useState(false);
  const settings: Section[] = useMemo(() => {
    if (!inputs) return sections;
    const taken = cardKeys(inputs);
    const first = inputs.first.map((k) => fields.find((f) => f.key === k)).filter((f) => f !== undefined);
    for (const f of first) taken.add(f.key);
    const rest = sections.map((sec) => ({ ...sec, fields: sec.fields.filter((f) => !taken.has(f.key) && !taken.has(f.path[0])) })).filter((sec) => sec.fields.length);
    return first.length ? [{ title: "Shown first", description: "The keys the catalog entry puts first", icon: null, fields: first }, ...rest] : rest;
  }, [inputs, sections, fields]);
  // the raw view (2026-12-08): a Snakemake config, or a Nextflow params file, edited as YAML
  const rawOffered = !!engine && !module && fields.length > 0;
  const rawOn = raw && rawOffered;
  const rawTabs = rawOffered && (
    <div className="launch-inputs-tabs" role="tablist" aria-label="Settings view">
      <button type="button" role="tab" className="launch-inputs-tab" aria-selected={!raw} tabIndex={raw ? -1 : 0} onClick={() => setRaw(false)} onKeyDown={(e) => (e.key === "ArrowRight" || e.key === "ArrowLeft") && setRaw(true)}>
        Form
      </button>
      <button type="button" role="tab" className="launch-inputs-tab" aria-selected={raw} tabIndex={raw ? 0 : -1} onClick={() => setRaw(true)} onKeyDown={(e) => (e.key === "ArrowRight" || e.key === "ArrowLeft") && setRaw(false)}>
        {engine === "snakemake" ? "Raw YAML config" : "Raw YAML params"}
      </button>
    </div>
  );
  return (
    <CardsContext cards={cards}>
    <Stack gap="lg">
      {loaded && !!fromEntry?.presets?.length && (
        <SectionCard id="launch-presets" icon="sliders" section="launch" title="Presets" description={`Saved on the Launchpad pipeline ${fromEntry.label ?? fromEntry.name}: a preset fills its values over the pipeline's defaults.`}>
          <NativeSelect
            label="Apply a preset"
            inputWrapperOrder={["label", "input", "description", "error"]}
            value=""
            onChange={(e) => applyPreset(e.currentTarget.value)}
            data={[{ value: "", label: "Choose a preset…" }, ...fromEntry.presets.map((p) => ({ value: p.name, label: p.description ? `${p.name}: ${p.description}` : p.name }))]}
          />
          <p role="status" className="sp-muted launch-where-why">
            {presetNote ?? ""}
          </p>
        </SectionCard>
      )}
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
      {loaded && sections.length > 1 && (
        <section className="launch-params-sec" aria-labelledby="launch-params-title" id="launch-params">
          <header className="launch-params-head">
            <IconChip icon="sliders" section="launch" />
            <h2 id="launch-params-title" className="launch-params-title">
              {module ? "Module inputs" : inputs ? "Settings" : "Parameters"}
            </h2>
            {rawTabs}
          </header>
          {inputs && <SentLine form={form} />}
          {rawOn && <RawConfig form={form} />}
          {skipped.length > 0 && <Text size="sm" c="dimmed">{`Not in the form: ${skipped.join(", ")}; set them in the pipeline's own config.`}</Text>}
          {!rawOn && <Stack gap="md">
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
        <SectionCard id="launch-params" icon="sliders" section="launch" title={module ? "Module inputs" : inputs ? "Settings" : "Parameters"} actions={<>{count}{rawTabs}</>}>
          {skipped.length > 0 && <Text size="sm" c="dimmed" mb="sm">{`Not in the form: ${skipped.join(", ")}; set them in the pipeline's own config.`}</Text>}
          {inputs && sections.length === 1 && <SentLine form={form} />}
          {rawOn && <RawConfig form={form} />}
          {sections.length === 1 && !rawOn && (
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
    </CardsContext>
  );
}
