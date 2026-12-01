import { Select } from "@mantine/core";
import { useEffect, useState } from "react";
import { type ClusterFacts, type Compute, createCompute, getClusterFacts, replaceCompute } from "../api";
import type { Software } from "../environments/fields";
import { useServer } from "../server";
import { SectionCard } from "../shell/ui";
import { executorOf } from "./Cards";
import { type ComputeDraft, type Executor, toComputeBody } from "./fields";
import { ChoiceCard, FormFrame, SoftwareChecks, useFormKit } from "./formKit";

// The one Compute form (ui-spec §4.8.1, #408): the Compute page's new and edit. The backend: its
// executor, SLURM account, local caps, the software it has and the Apptainer arguments.

const NAMES: Record<string, string> = {
  name: "Name",
  label: "Label",
  "slurm.account": "SLURM account",
  "local.cpus": "CPUs at most",
  "local.mem_mib": "Memory at most",
  software: "Software",
  apptainer_args: "Apptainer arguments",
};
const FIELD_OF: Partial<Record<keyof ComputeDraft, string>> = {
  ...{ name: "name", label: "label", account: "slurm.account", cpus: "local.cpus", localMem: "local.mem_mib" },
  ...{ localUnit: "local.mem_mib", software: "software", apptainerArgs: "apptainer_args" },
};

interface Props {
  initial: ComputeDraft;
  etag: string | null;
  onSaved: (item: Compute) => void;
  onCancel: () => void;
  /** Reload after a 412 or a file change. */
  onReload: () => void;
  /** A built-in: its values, read only, and no Save. */
  readOnly?: boolean;
}

export function ComputeForm({ initial, etag, onSaved, onCancel, onReload, readOnly = false }: Props) {
  const server = useServer();
  const onSlurm = server?.executor !== "local";
  const kit = useFormKit({
    ...{ initial, etag, readOnly, names: NAMES, fieldOf: FIELD_OF, onSaved, noun: "compute" },
    // a server without SLURM (known once /version answers) has the Local executor only
    toBody: (d) => toComputeBody(onSlurm ? d : { ...d, executor: "local" }),
    send: (body, tag) => (tag ? replaceCompute(body, tag) : createCompute(body)),
  });
  const { text, unit, shown, set, update } = kit;
  const draft: ComputeDraft = onSlurm ? kit.draft : { ...kit.draft, executor: "local" };

  // The accounts the cluster knows (#401): a failure or no SLURM leaves the plain field.
  const [facts, setFacts] = useState<ClusterFacts | null>(null);
  useEffect(() => {
    if (!onSlurm || readOnly) return;
    const stop = new AbortController();
    getClusterFacts(stop.signal).then(setFacts, () => setFacts(null));
    return () => stop.abort();
  }, [onSlurm, readOnly]);
  const accounts = facts?.scheduler === "slurm" ? facts.accounts : [];

  const setExecutor = (value: string) => {
    const executor = value as Executor;
    // A first look at Local: its caps start at a small, safe value
    update(executor === "local" && onSlurm && !draft.cpus && !draft.localMem ? { executor, cpus: "2", localMem: "8", localUnit: "GiB" } : { executor });
  };
  const node = server?.node ?? "this node";
  return (
    <FormFrame kit={kit} etag={etag} readOnly={readOnly} saveLabel="Save" file="computes.toml" onCancel={onCancel} onReload={onReload}>
      <SectionCard title="Identity" icon="tag" section="environments" description="How it is named">
        <div className="sp-form-grid">
          {text("name", "Name", "Lowercase letters, digits and '-', up to 32. Used in links.", {
            readOnly: readOnly || !!etag,
            "data-autofocus": true, // a dialog opens with focus here (ui-spec §4.8.1)
          })}
          {text("label", "Label (optional)", "Shown instead of the name")}
        </div>
      </SectionCard>
      <SectionCard title="Where it runs" icon={executorOf(draft.executor).icon} section="environments" description="The executor tasks go to">
        {onSlurm ? (
          <div role="radiogroup" aria-label="Executor" className="sp-choices">
            <ChoiceCard type="radio" name="executor" icon="cluster" title="SLURM" description="A cluster, through sbatch" checked={draft.executor === "slurm"} onChange={() => setExecutor("slurm")} disabled={readOnly} />
            <ChoiceCard type="radio" name="executor" icon="laptop" title="Local" description={`On ${node}: keep tasks small`} checked={draft.executor === "local"} onChange={() => setExecutor("local")} disabled={readOnly} />
          </div>
        ) : (
          <>
            <div className="sp-choices">
              <ChoiceCard type="radio" name="executor" icon="laptop" title="Local" description="This machine" checked disabled onChange={() => {}} />
            </div>
            <p className="sp-env-hint">This server was set up with spectio init --local: it has no SLURM.</p>
          </>
        )}
        {draft.executor === "slurm" ? (
          <div className="sp-form-grid sp-form-below">
            {accounts.length ? (
              <Select
                label="SLURM account"
                description="Leave empty for SLURM's default"
                inputWrapperOrder={["label", "input", "description", "error"]}
                data={[...new Set([...accounts, ...(draft.account ? [draft.account] : [])])]}
                value={draft.account || null}
                onChange={(v) => set("account")(v ?? "")}
                error={shown["slurm.account"]}
                disabled={readOnly}
                clearable
              />
            ) : (
              text("account", "SLURM account", "Leave empty for SLURM's default")
            )}
          </div>
        ) : (
          <div className="sp-form-grid sp-form-below">
            {text("cpus", "CPUs at most", undefined, { inputMode: "numeric", rightSection: <span className="sp-unit">CPUs</span>, rightSectionWidth: 52 })}
            <div className="sp-env-pair">
              {text("localMem", "Memory at most", undefined, { inputMode: "decimal", w: 160 })}
              {unit("localUnit")}
            </div>
          </div>
        )}
      </SectionCard>
      <SectionCard title="Software" icon="box" section="environments" description="The ways it can deploy tools">
        <SoftwareChecks label="Software available" value={draft.software} offered={["conda", "apptainer"]} onChange={(v) => update({ software: v as Software[] })} error={shown["software"]} readOnly={readOnly} />
        <div className="sp-form-below">{text("apptainerArgs", "Apptainer arguments", "One --apptainer-args word, e.g. --bind /g,/scratch")}</div>
      </SectionCard>
    </FormFrame>
  );
}
