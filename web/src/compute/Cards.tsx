import { ActionIcon } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { Compute, ExecutionProfile } from "../api";
import { label } from "../environments/fields";
import { Icon, type IconName } from "../icons";
import { EngineMark } from "../shell/EngineMark";
import { IconChip, Tag } from "../shell/ui";
import { withSearch } from "./search";
import { type Kind, Waiting, duplicateWords, itemId, rowLabel, waits } from "./Managed";

// The two looks of the Compute page. A compute is an IconChip with its executor's pictogram (a
// rounded square in the section's blue); a profile is a receipt: a paper ticket with a round violet
// sliders mark, its figures large and a dashed cut under its name. They are never drawn alike.

export const EXECUTORS: Record<string, { icon: IconName; word: string }> = {
  slurm: { icon: "cluster", word: "SLURM" },
  local: { icon: "laptop", word: "Local" },
  kubernetes: { icon: "helm", word: "Kubernetes" },
};
export const executorOf = (executor: string) => EXECUTORS[executor] ?? { icon: "server" as IconName, word: executor };
export const SOFTWARE: Record<string, { icon: IconName; word: string }> = {
  conda: { icon: "flask", word: "Conda" },
  apptainer: { icon: "box", word: "Apptainer" },
};

export function ComputeChip({ compute, size = "lg" }: { compute: Pick<Compute, "executor">; size?: "sm" | "md" | "lg" | "xl" }) {
  return (
    <span className="sp-kind" data-kind={compute.executor}>
      <IconChip icon={executorOf(compute.executor).icon} size={size} section="environments" />
    </span>
  );
}

/** An icon with its word: the small facts of a tile and of a receipt. */
export const Fact = ({ icon, children }: { icon: IconName; children: ReactNode }) => (
  <span className="sp-fact">
    <Icon name={icon} />
    {children}
  </span>
);

/** Ready or Not usable: a coloured dot and the word. */
export const ComputeState = ({ compute }: { compute: Pick<Compute, "usable"> }) => (
  <span className="sp-state" data-state={compute.usable ? "ready" : "down"}>
    {compute.usable ? "Ready" : "Not usable"}
  </span>
);

export const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** A compute in the grid of computes: a link that selects it (`?c=`). */
export function ComputeTile({ compute, kind, profiles, onPick }: { compute: Compute; kind: Pick<Kind<Compute>, "idPrefix">; profiles: number | null; onPick: () => void }) {
  return (
    <Link to="/compute" search={withSearch({ c: compute.name })} id={itemId(kind, compute.name)} className="sp-tile" onClick={onPick}>
      <span className="sp-tile-head">
        <ComputeChip compute={compute} />
        <span className="sp-tile-name">
          <strong>{label(compute)}</strong>
          {compute.label && <span className="sp-mono sp-env-hint">{compute.name}</span>}
        </span>
        {compute.builtin && <Tag icon="lock">Built-in</Tag>}
      </span>
      <span className="sp-tile-facts">
        <Fact icon={executorOf(compute.executor).icon}>{executorOf(compute.executor).word}</Fact>
        {compute.software.map((s) => (
          <Fact key={s} icon={SOFTWARE[s]?.icon ?? "box"}>{SOFTWARE[s]?.word ?? s}</Fact>
        ))}
      </span>
      {!compute.usable && compute.unusable_reason && <span className="sp-tile-why">{compute.unusable_reason}</span>}
      <span className="sp-tile-foot">
        <ComputeState compute={compute} />
        {profiles !== null && <Fact icon="sliders">{plural(profiles, "profile")}</Fact>}
      </span>
    </Link>
  );
}

/** A GRES like `gpu:H100:1` as a count and a type; null for a GRES that is not a GPU. */
export function gpuOf(gres: string | null): { count: string; type: string | null } | null {
  const m = gres?.match(/^gpu(?::([A-Za-z][\w.-]*))?(?::(\d+))?$/);
  return m ? { count: m[2] ?? "1", type: m[1] ?? null } : null;
}
const memFigure = (mib: number) => (mib % 1024 === 0 ? { value: String(mib / 1024), unit: "GiB" } : { value: String(mib), unit: "MiB" });
const timeFigure = (min: number) =>
  min < 60 ? { value: String(min), unit: "min" } : { value: min % 60 ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}` : String(min / 60), unit: "h" };

/** The figures a profile sets, in the order of a receipt; what it leaves empty is left out. */
export function figures(p: ExecutionProfile): { key: string; value: string; unit: string; caption: string }[] {
  const r = p.resources;
  const gpu = gpuOf(r.gres);
  return [
    r.cpus !== null && { key: "cpus", value: String(r.cpus), unit: "", caption: "CPUs" },
    r.mem_mib !== null && { key: "mem", ...memFigure(r.mem_mib), caption: "memory" },
    r.time_min !== null && { key: "time", ...timeFigure(r.time_min), caption: "time limit" },
    gpu && { key: "gpu", value: gpu.count, unit: gpu.type ?? "", caption: "GPU" },
  ].filter((f): f is { key: string; value: string; unit: string; caption: string } => !!f);
}

/** A profile as a receipt: figures large, the rest as icon labels, its actions as buttons. */
export function ProfileReceipt({ profile, compute, isDefault, why, onDelete }: {
  profile: ExecutionProfile;
  /** The compute it is on, named in the receipt when the receipts of several computes share a grid. */
  compute?: Compute;
  isDefault: boolean;
  /** Why the file cannot be changed, or null. */
  why: string | null;
  onDelete: (p: ExecutionProfile) => void;
}) {
  const kind = PROFILE_ROW;
  const path = (rest: string) => `/compute/profiles/${rest}`;
  const figs = figures(profile);
  const r = profile.resources;
  const { nextflow, snakemake } = profile.engine_profiles;
  return (
    <li className="sp-rc">
      <div className="sp-rc-head">
        <span className="sp-rc-mark" aria-hidden="true">
          <Icon name="sliders" size="nav" />
        </span>
        <div className="sp-rc-name">
          <h4 id={itemId(kind, profile.name)} tabIndex={-1}>{label(profile)}</h4>
          {profile.label && <span className="sp-mono sp-env-hint">{profile.name}</span>}
        </div>
        {isDefault && <Tag tone="brand" icon="star">Default</Tag>}
        {profile.builtin && <Tag icon="lock">Built-in</Tag>}
      </div>
      <div className="sp-rc-cut" aria-hidden="true" />
      {figs.length > 0 ? (
        <dl className="sp-rc-figs">
          {figs.map((f) => (
            <div key={f.key}>
              <dt>{f.caption}</dt>
              <dd>
                <b>{f.value}</b>
                {f.unit && <small>{f.unit}</small>}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="sp-rc-none">The engine's own defaults</p>
      )}
      {(r.partition || r.constraint || r.gres) && (
        <p className="sp-rc-where sp-mono">{[r.partition, r.constraint, r.gres].filter(Boolean).join(" · ")}</p>
      )}
      <div className="sp-rc-tags">
        {compute && <Fact icon={executorOf(compute.executor).icon}>{label(compute)}</Fact>}
        {profile.software.map((s) => (
          <Fact key={s} icon={SOFTWARE[s]?.icon ?? "box"}>{SOFTWARE[s]?.word ?? s}</Fact>
        ))}
        {nextflow && (
          <span className="sp-fact">
            <EngineMark engine="nextflow" size={16} named />Nextflow {nextflow}
          </span>
        )}
        {snakemake && (
          <span className="sp-fact">
            <EngineMark engine="snakemake" size={16} named />Snakemake {snakemake}
          </span>
        )}
      </div>
      <div className="sp-rc-actions">
        {!profile.builtin && <Waiting why={why} to={path(encodeURIComponent(profile.name))} icon="pencil" aria-label={rowLabel(kind, "Edit", profile.name)}>Edit</Waiting>}
        <Waiting why={why} to={path(`new?from=${encodeURIComponent(profile.name)}`)} icon="copy" aria-label={rowLabel(kind, duplicateWords(profile), profile.name)}>{duplicateWords(profile)}</Waiting>
        {!profile.builtin && (
          <ActionIcon variant="light" color="failed" size="lg" aria-label={rowLabel(kind, "Delete", profile.name)} onClick={() => !why && onDelete(profile)} {...waits(why)}>
            <Icon name="trash" />
          </ActionIcon>
        )}
      </div>
    </li>
  );
}

const PROFILE_ROW = { tag: "profile ", idPrefix: "p" } as const;
