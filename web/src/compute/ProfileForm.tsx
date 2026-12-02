import { NativeSelect } from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { type ClusterFacts, type Compute, type ExecutionProfile, createExecutionProfile, getClusterFacts, listComputes, replaceExecutionProfile } from "../api";
import { type Software, label } from "../environments/fields";
import { useServer } from "../server";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard } from "../shell/ui";
import { ComputeChip, ComputeState, executorOf } from "./Cards";
import { PlacementPicker } from "./PlacementPicker";
import { type ProfileDraft, toProfileBody } from "./fields";
import { FormFrame, SoftwareChecks, useFormKit } from "./formKit";

// The one Execution profile form (ui-spec §4.8.1, #408): the Profiles page's new and edit. A
// compute, its default resources (with the placement picker on a SLURM compute), the software
// it uses and the engines' default profiles. Every field is optional but the compute.

const NAMES: Record<string, string> = {
  name: "Name",
  label: "Label",
  compute: "Compute",
  "resources.partition": "Partition",
  "resources.constraint": "Constraint",
  "resources.gres": "GRES",
  "resources.time_min": "Time per job",
  "resources.mem_mib": "Memory per job",
  "resources.cpus": "CPUs per job",
  software: "Software",
  "engine_profiles.nextflow": "Nextflow profiles (-profile)",
  "engine_profiles.snakemake": "Snakemake profile",
};
const FIELD_OF: Partial<Record<keyof ProfileDraft, string>> = {
  ...{ name: "name", label: "label", compute: "compute", partition: "resources.partition", constraint: "resources.constraint", gres: "resources.gres" },
  ...{ hours: "resources.time_min", minutes: "resources.time_min", mem: "resources.mem_mib", memUnit: "resources.mem_mib", cpus: "resources.cpus" },
  ...{ software: "software", nextflow: "engine_profiles.nextflow", snakemake: "engine_profiles.snakemake" },
};

interface Props {
  initial: ProfileDraft;
  etag: string | null;
  onSaved: (item: ExecutionProfile) => void;
  onCancel: () => void;
  onReload: () => void;
  /** A built-in: its values, read only, and no Save. */
  readOnly?: boolean;
}

/** Reads the computes first: the form's fields depend on the chosen one. */
export function ProfileForm(props: Props) {
  const [computes, setComputes] = useState<Compute[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = useCallback(() => listComputes().then((l) => (setComputes(l.items), setFailed(null)), (e: Error) => setFailed(e.message)), []);
  useEffect(() => void load(), [load]);
  if (failed) return <ErrorPanel onRetry={load}>Computes could not be read. {failed}</ErrorPanel>;
  if (!computes) return <SkeletonRows rows={3} label="Loading computes…" />;
  return <ProfileFields {...props} computes={computes} />;
}

function ProfileFields({ initial, etag, onSaved, onCancel, onReload, readOnly = false, computes }: Props & { computes: Compute[] }) {
  const server = useServer();
  const usable = computes.filter((c) => c.usable || c.name === initial.compute);
  const start = initial.compute ? initial : { ...initial, compute: (usable.find((c) => c.name === server?.executor) ?? usable[0])?.name ?? "" };
  const byName = (name: string) => computes.find((c) => c.name === name);
  const kit = useFormKit({
    ...{ initial: start, etag, readOnly, names: NAMES, fieldOf: FIELD_OF, onSaved, noun: "profile" },
    toBody: (d) => toProfileBody(d, byName(d.compute)?.executor ?? null),
    send: (body, tag) => (tag ? replaceExecutionProfile(body, tag) : createExecutionProfile(body)),
  });
  const { draft, text, unit, shown, update } = kit;
  const compute = byName(draft.compute);
  const slurm = compute?.executor === "slurm";

  // What the cluster offers (#401): a failure or no SLURM leaves the plain fields, no picker.
  const [facts, setFacts] = useState<ClusterFacts | null>(null);
  useEffect(() => {
    if (!slurm || readOnly) return;
    const stop = new AbortController();
    getClusterFacts(stop.signal).then(setFacts, () => setFacts(null));
    return () => stop.abort();
  }, [slurm, readOnly]);
  const picker = facts?.scheduler === "slurm" && facts.partitions.length > 0 ? facts : null;

  // A profile uses the software its compute has: choosing another compute starts from its own
  const chooseCompute = (name: string) => update({ compute: name, software: byName(name)?.software ?? draft.software });
  const offered = compute?.software ?? ["conda", "apptainer"];
  return (
    <FormFrame kit={kit} etag={etag} readOnly={readOnly} saveLabel="Save" file="execution-profiles.toml" onCancel={onCancel} onReload={onReload}>
      <SectionCard title="Identity" icon="tag" section="environments" description="How it is named">
        <div className="sp-form-grid">
          {text("name", "Name", "Lowercase letters, digits and '-', up to 32. Used in links.", {
            readOnly: readOnly || !!etag,
            "data-autofocus": true,
          })}
          {text("label", "Label (optional)", "Shown instead of the name")}
        </div>
      </SectionCard>
      <SectionCard title="Where it runs" icon={compute ? executorOf(compute.executor).icon : "server"} section="environments" description="The compute its runs go to">
        <NativeSelect
          label="Compute"
          inputWrapperOrder={["label", "input", "description", "error"]}
          data={usable.map((c) => ({ value: c.name, label: `${label(c)} · ${executorOf(c.executor).word}` }))}
          value={draft.compute}
          onChange={(e) => chooseCompute(e.currentTarget.value)}
          error={shown.compute}
          disabled={readOnly}
        />
        {compute && (
          <p className="sp-form-compute">
            <ComputeChip compute={compute} size="md" />
            <span>
              <strong>{label(compute)}</strong> <ComputeState compute={compute} />
            </span>
          </p>
        )}
      </SectionCard>
      <SectionCard title="Resources" icon="cpu" section="environments" description="Each is optional: empty means the default of the engine or SLURM">
        {slurm && picker && (
          <PlacementPicker
            facts={picker}
            partition={draft.partition}
            onPick={(p) => update({ partition: p.partition, ...(p.constraint !== null && { constraint: p.constraint }), ...(p.gres !== null && { gres: p.gres }) })}
          />
        )}
        {slurm && (
          <div className="sp-form-grid sp-form-3">
            {text("partition", "Partition", "Empty: SLURM's default")}
            {text("constraint", "Constraint", "e.g. avx512&zen4")}
            {text("gres", "GRES", "e.g. gpu:H100:1")}
          </div>
        )}
        <div className="sp-form-grid sp-form-3 sp-form-below">
          {text("cpus", "CPUs per job", undefined, { inputMode: "numeric", rightSection: <span className="sp-unit">CPUs</span>, rightSectionWidth: 52 })}
          <div className="sp-env-pair sp-env-pair-nowrap">
            {text("mem", "Memory per job", undefined, { inputMode: "decimal" })}
            {unit("memUnit")}
          </div>
          <div className="sp-env-pair sp-env-pair-nowrap" role="group" aria-label="Time per job">
            {text("hours", "Hours", undefined, { inputMode: "numeric", rightSection: <span className="sp-unit">h</span>, rightSectionWidth: 32 })}
            {text("minutes", "Minutes", undefined, { inputMode: "numeric", rightSection: <span className="sp-unit">min</span>, rightSectionWidth: 44, error: shown["resources.time_min"] ? true : undefined })}
          </div>
        </div>
        {slurm && <p className="sp-env-hint sp-form-below">A Snakemake workflow profile chosen at Launch replaces these resources and the partition.</p>}
      </SectionCard>
      <SectionCard title="Software" icon="box" section="environments" description="One or both of the methods the compute has">
        <SoftwareChecks label="Software" value={draft.software} offered={offered} onChange={(v) => update({ software: v as Software[] })} error={shown["software"]} readOnly={readOnly} />
      </SectionCard>
      <SectionCard title="Engine profiles" icon="route" section="environments" description="Optional: preselected at Launch when the pipeline has them">
        <div className="sp-form-grid">
          {text("nextflow", "Nextflow profiles (-profile)")}
          {text("snakemake", "Snakemake profile")}
        </div>
      </SectionCard>
    </FormFrame>
  );
}
