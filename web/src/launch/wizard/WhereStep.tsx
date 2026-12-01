import { Stack, Text } from "@mantine/core";
import { engineName } from "../../runs/stateWord";
import { EngineMark } from "../../shell/EngineMark";
import { FoldSection } from "../../shell/FoldSection";
import { ProfileRow } from "../ProfileRow";
import { ConfigFileRow, ResourcesRow } from "../RunExtras";
import type { LaunchForm } from "./useLaunchForm";


export function WhereStep({ form }: { form: LaunchForm }) {
  const { server, loaded, engine, errors, sending, profiles, profilesFailed, goTo, resources, setResources, configFile, setConfigFile, fromEntry, listed, offered, chosen, oneModule, extras, dropErrors, chooseProfile, configRefused, headLine, runDirectory, tasksLine, loadProfiles } = form;
  return (
    <Stack gap="lg">
    <FoldSection
      id="launch-where"
      icon="server"
      title="Where it runs"
      card
      reveal={goTo === "environment" || goTo === "config_file" || !!goTo?.startsWith("resources")}
    >
      <ProfileRow
        offered={offered}
        loaded={profiles !== null}
        failed={profilesFailed}
        chosen={chosen}
        fromEntry={listed.length > 0 ? (fromEntry?.label ?? fromEntry?.name ?? null) : null}
        onChoose={chooseProfile}
        onRetry={loadProfiles}
        error={errors.environment}
      />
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
      {/* a module run takes no extra config file: its roots are a pipeline's (api §5.10) */}
      {!oneModule && (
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
      <dl className="facts">
        <dt>Engine head</dt>
        <dd>
          {engine ? (
            <span className="launch-engine">
              <EngineMark engine={engine} size={16} named />
              {`${engineName(engine)} ${loaded?.engine_versions[engine] ?? "(version not found)"}`}
              {server && `, as ${headLine}`}
            </span>
          ) : (
            "Not chosen yet"
          )}
        </dd>
        <dt>Tasks</dt>
        <dd>{tasksLine()}</dd>
        <dt>Run directory</dt>
        <dd>{runDirectory}</dd>
      </dl>
      <Text size="xs" c="dimmed" mt="sm">
        The login node and the run directory are fixed for this server.
      </Text>
    </FoldSection>
    </Stack>
  );
}
