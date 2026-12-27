import { Anchor } from "@mantine/core";
import { type ReactNode, useState } from "react";
import { label as envLabel, memWords } from "../../environments/fields";
import { Icon, type IconName } from "../../icons";
import { engineName, plural } from "../../runs/stateWord";
import { EngineMark } from "../../shell/EngineMark";
import { IconChip, SectionCard, Tag } from "../../shell/ui";
import { inputLine, stepState } from "./status";
import { CheckLine } from "./CheckLine";
import { STEPS, type StepId } from "./steps";
import { targetId } from "./formModel";
import type { LaunchForm } from "./useLaunchForm";

/** One block of the summary: an icon chip, the step's name with a link to it, the choice in large
 * type, then its facts as small tags. */
function Block({ form, onLeave, id, icon, action = "Edit", value, children, plain }: { form: LaunchForm; onLeave?: () => void; id: StepId; icon: IconName; action?: string; value?: ReactNode; children?: ReactNode; plain?: boolean }) {
  const title = STEPS.find((s) => s.id === id)!.title;
  const state = stepState(form, id);
  return (
    <section className="launch-sum-block" data-current={form.step === id || undefined} data-state={state} aria-label={`${title} summary`}>
      <IconChip icon={icon} section="launch" />
      <div className="launch-sum-body">
        <div className="launch-sum-top">
          <span className="launch-sum-caption">{title}</span>
          <button type="button" className="launch-sum-edit" aria-label={`${action} ${title}`} onClick={() => (onLeave?.(), form.onStep(id))}>
            {action}
          </button>
        </div>
        {value && <div className="launch-sum-value">{value}</div>}
        {children && (plain ? children : <div className="launch-sum-tags">{children}</div>)}
      </div>
    </section>
  );
}

const quiet = (text: string) => <span className="launch-sum-quiet">{text}</span>;

/** The card at the right of every step (below it on a phone): one compact block per step, filled in
 * as the steps are done, then what Launch waits for (ui-spec §4.6, kept). In the phone's sheet
 * (`onLeave` given) the sheet is the surface and its title: the blocks alone. */
export function SummaryCard({ form, onLeave }: { form: LaunchForm; onLeave?: () => void }) {
  const { loaded, engine, targeting, module, rule, profile, chosen, profiles, profilesFailed, res, changed, missing, warnings, missingOn, focusField } = form;
  const [showWarnings, setShowWarnings] = useState(false);
  const open = missingOn("parameters").length;
  const cpus = res.sent.cpus ?? chosen?.slurm?.cpus ?? chosen?.local?.cpus;
  const mem = res.sent.mem_mib ?? chosen?.slurm?.mem_mib ?? chosen?.local?.mem_mib;
  const version = engine ? loaded?.engine_versions[engine] : null;
  const link = (r: (typeof missing)[number]) =>
    r.to ? (
      <Anchor
        href={`#${targetId(r.to)}`}
        onClick={(e) => {
          e.preventDefault();
          onLeave?.();
          focusField(r.to!);
        }}
      >
        {r.text}
      </Anchor>
    ) : (
      r.text
    );
  const block = { form, onLeave };
  const blocks = (
    <div className="launch-sum-blocks">
      <Block {...block} id="pipeline" icon="route" value={loaded ? loaded.name : quiet("Choose a pipeline")}>
        {loaded && (loaded.version ?? loaded.revision) && (
          <Tag>
            <span className="sp-mono">{loaded.version ?? loaded.revision}</span>
          </Tag>
        )}
        {loaded && engine && (
          <Tag>
            <EngineMark engine={engine} size={14} named />
            {`${engineName(engine)} ${version ?? "(version not found)"}`}
          </Tag>
        )}
        {targeting && (module ? <Tag tone="brand">{`module ${module.name}`}</Tag> : rule ? <Tag tone="brand">{`rule ${rule}`}</Tag> : null)}
      </Block>
      <Block {...block} id="inputs" icon="file" value={loaded ? inputLine(form) : quiet("After the pipeline")}>
        {loaded && Object.keys(form.testSent).length > 0 && <Tag tone="brand">pipeline test</Tag>}
        {loaded && missingOn("inputs").length > 0 && <Tag tone="warn">{`${missingOn("inputs").length} to fix`}</Tag>}
      </Block>
      <Block {...block} id="parameters" icon="sliders" value={loaded ? (changed ? `${plural(changed, "parameter", "parameters")} changed` : "Defaults") : quiet("After the pipeline")}>
        {loaded && profile && <Tag icon="tag">{profile}</Tag>}
        {loaded && open > 0 && <Tag tone="warn">{`${open} to fix`}</Tag>}
      </Block>
      <Block {...block} id="where" icon="server" value={chosen ? envLabel(chosen) : profilesFailed ? "Server default" : profiles === null ? quiet("…") : quiet("Not chosen yet")}>
        {chosen && <Tag>{chosen.compute}</Tag>}
        {chosen && cpus ? <Tag icon="cpu">{plural(Number(cpus), "CPU", "CPUs")}</Tag> : null}
        {chosen && mem ? <Tag icon="memory">{memWords(Number(mem))}</Tag> : null}
      </Block>
      <Block {...block} id="review" icon="play" action="Open" plain>
        <div id="launch-missing" role="status" aria-label="Before Launch" className="launch-missing">
          {missing.length === 0 ? (
            <p className="launch-missing-ok">
              <Icon name="check" />
              Nothing is missing.
            </p>
          ) : (
            <ul>
              {missing.map((r) => (
                <li key={r.text}>{link(r)}</li>
              ))}
            </ul>
          )}
          {warnings.length > 0 && (
            <>
              <button type="button" className="launch-warn-toggle" aria-expanded={showWarnings} aria-controls="launch-warnings" onClick={() => setShowWarnings(!showWarnings)}>
                <Icon name="warn" />
                {plural(warnings.length, "warning", "warnings")}
                <Icon name="chevronDown" />
              </button>
              <ul id="launch-warnings" hidden={!showWarnings}>
                {warnings.map((r) => (
                  <li key={r.text}>{link(r)}</li>
                ))}
              </ul>
            </>
          )}
          <CheckLine check={loaded?.check} entry={form.fromEntry?.name} onLeave={onLeave} />
        </div>
      </Block>
    </div>
  );
  return onLeave ? (
    blocks
  ) : (
    <SectionCard title="Summary" id="launch-summary" className="launch-summary">
      {blocks}
    </SectionCard>
  );
}
