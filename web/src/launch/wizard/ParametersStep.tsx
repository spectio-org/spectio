import { NativeSelect, Stack, Text } from "@mantine/core";
import { Suspense, lazy } from "react";
import { engineName } from "../../runs/stateWord";
import { FoldSection } from "../../shell/FoldSection";
import { useFeatures, GRAPH_VIEW } from "../../runs/graph/features";
import { KeyValueRows, ParamGroup, ParamRows } from "./ParamForm";
import { PROFILE_HINTS } from "./formModel";
import type { LaunchForm } from "./useLaunchForm";

// the Workflow map, with React Flow and dagre: a lazy chunk (issue #160)
const LaunchMap = lazy(() => import("../../runs/graph/LaunchMap").then((m) => ({ default: m.LaunchMap })));

export function ParametersStep({ form }: { form: LaunchForm }) {
  const graphOn = useFeatures().includes(GRAPH_VIEW);
  const { loaded, engine, setPicked, values, rows, errors, tried, goTo, profilesDown, module, profile, profileNote, sentScript, skipped, defaultsMode, incomplete, sections, fields, hints, grouped, changed, dropUnmounted, editParam, editRows, reaskProfiles, notes } = form;
  return (
    <Stack gap="lg">
      <FoldSection id="launch-config-profile" icon="tag" title="Config profile" card>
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
            <>
              {engine ? PROFILE_HINTS[engine] : "From the pipeline's own configuration; passed to the engine as its profile."}
              {profileNote && (
                <>
                  <br />
                  <span>{profileNote}</span>
                </>
              )}
              {profilesDown && (
                <>
                  <br />
                  <span>Could not read the profile's values: the form shows the previous ones</span>
                </>
              )}
            </>
          }
          error={errors.profile}
        />
      </FoldSection>
    {loaded && (
      <FoldSection
        id="launch-params"
        icon="sliders"
        title={module ? "Module inputs" : "Parameters"}
        status={module ? `${fields.filter((f) => f.required).length} required` : undefined}
        card
        reveal={!!goTo?.startsWith("params.")}
      >
        {sections.length > 1 && (
          <Text size="sm" c="dimmed" mb="sm">
            {`One section per ${grouped ? "schema group" : "map of the config, its keys dotted"} · ${changed === 1 ? "1 value differs from its default" : `${changed} values differ from their defaults`}`}
          </Text>
        )}
        {skipped.length > 0 && (
          <Text size="sm" c="dimmed" mb="sm">
            {`Not in the form: ${skipped.join(", ")}. These keys are unsafe or repeat another key's dotted name; set them in the pipeline's own config.`}
          </Text>
        )}
        <Stack gap="sm">
          {sections.length === 1 && (
            <ParamRows
              fields={sections[0].fields}
              notes={notes}
              hints={hints}
              values={values}
              errors={errors}
              tried={tried}
              prefill={defaultsMode}
              incomplete={incomplete}
              onChange={editParam}
            />
          )}
          {sections.length > 1 && sections.map((section, i) => (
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
              onChange={editParam}
            />
          ))}
        </Stack>
        {sections.length === 0 && <KeyValueRows rows={rows} onChange={editRows} />}
      </FoldSection>
    )}
    {loaded && graphOn && (
      <FoldSection id="launch-map" icon="route" title="Workflow map" defaultOpen={false}>
        <Suspense fallback={<p className="sp-muted">Loading the map…</p>}>
          <LaunchMap location={loaded.location} revision={loaded.revision} name={loaded.name} mainScript={sentScript} />
        </Suspense>
      </FoldSection>
    )}
    </Stack>
  );
}
