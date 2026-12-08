import { NativeSelect, Stack } from "@mantine/core";
import { engineName } from "../../runs/stateWord";
import { SectionCard } from "../../shell/ui";
import { ConfigSection } from "../config/ConfigSection";
import { ProfileRow } from "../ProfileRow";
import { ConfigFileRow, ResourcesRow } from "../RunExtras";
import type { LaunchForm } from "./useLaunchForm";

/** Step 3: the compute and the execution profile as cards, then resources and an extra config file, each folded until needed.
 * A server with config layers (`launch:config-preview`) shows them in their place, in a card of
 * their own. The login node, the engine head and the run directory are the server's: they are in
 * the review's Details. */
export function WhereStep({ form }: { form: LaunchForm }) {
  const { offeredVersions, installedVersion, pinnedVersion, setEngineVersion, versionNote, versionWarning, server, engine, errors, sending, profiles, computes, profilesFailed, goTo, resources, setResources, configFile, setConfigFile, fromEntry, listed, offered, chosen, oneModule, extras, dropErrors, chooseProfile, configRefused, loadProfiles, config, layered, softwareNote } = form;
  return (
    <Stack gap="lg">
      <SectionCard id="launch-where" icon="server" section="launch" title="Where it runs">
        <ProfileRow
          offered={offered}
          computes={computes}
          allProfiles={profiles?.items ?? []}
          loaded={profiles !== null}
          failed={profilesFailed}
          chosen={chosen}
          fromEntry={listed.length > 0 ? (fromEntry?.label ?? fromEntry?.name ?? null) : null}
          onChoose={chooseProfile}
          onRetry={loadProfiles}
          error={errors.environment}
        />
        {/* the software the pipeline declares (.snakemake-workflow-catalog.yml), and why this profile */}
        {softwareNote && (
          <p className="sp-muted launch-where-why" role="note">
            {softwareNote}
          </p>
        )}
        {engine && offeredVersions.length > 0 && (
          <NativeSelect
            id="launch-engine-version"
            label={`${engineName(engine)} version`}
            inputWrapperOrder={["label", "input", "description", "error"]}
            description={versionNote ?? (offeredVersions.length > 1 ? "The versions this compute offers; the run keeps the one chosen." : "The one this compute offers.")}
            value={pinnedVersion || installedVersion || ""}
            onChange={(e) => setEngineVersion(e.currentTarget.value)}
            data={offeredVersions.map((v) => ({ value: v, label: v === installedVersion ? `${v} (installed)` : v }))}
            error={errors.engine_version}
            mt="sm"
          />
        )}
        {versionWarning && (
          <p role="note" className="launch-banner" data-tone="warn">
            {versionWarning}
          </p>
        )}
        {!layered && (
          <ResourcesRow
            draft={resources}
            onChange={(d) => {
              setResources(d);
              dropErrors("resources");
            }}
            c={extras}
            errors={errors}
            reveal={goTo?.startsWith("resources") ? "link" : Object.keys(errors).some((k) => k.startsWith("resources"))}
          />
        )}
        {/* a module run takes no extra config file: its roots are a pipeline's (api §5.10) */}
        {!oneModule && !layered && (
          <ConfigFileRow
            path={configFile}
            onChange={(p) => {
              setConfigFile(p);
              dropErrors("config_file");
            }}
            engine={engine}
            error={errors.config_file ?? configRefused ?? undefined}
            reading={sending}
            node={server?.node ?? "the server"}
            reveal={goTo === "config_file" ? "link" : !!errors.config_file}
          />
        )}
      </SectionCard>
      {layered && <ConfigSection config={config} compute={chosen?.compute ?? null} />}
    </Stack>
  );
}
