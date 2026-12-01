import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { type Compute, type ExecutionProfile, type ServerVersion, deleteExecutionProfile, getExecutionProfile, listExecutionProfiles } from "../api";
import { label, resolve, summary } from "../environments/fields";
import { EMPTY_PROFILE, profileFromItem } from "./fields";
import { type Kind, Waiting, duplicateWords, itemId, rowLabel, waits, ManagedItem } from "./Managed";
import { ProfileForm } from "./ProfileForm";

// The Execution profile pages (#408; ui-spec §4.8.1): what a run asks for on a compute. They have
// no list of their own: the profiles of a compute are a table in the Compute workspace.

/** The kind of the profile forms; `compute` is the one the workspace had selected, for a new profile. */
const profileKind = (compute: string | undefined): Kind<ExecutionProfile> => ({
  path: "/compute/profiles",
  noun: "profile",
  nounPlural: "profiles",
  newLabel: "New profile",
  sub: "What a run asks for on a compute: partition, memory, time and GPU · a pipeline lists the profiles it runs with",
  tag: "profile ",
  idPrefix: "p",
  deleteNote: "A profile that a catalog entry lists cannot be deleted: remove it from the entry first.",
  list: (signal) => listExecutionProfiles(signal),
  get: getExecutionProfile,
  remove: deleteExecutionProfile,
  owner: (p) => p.compute,
  form: ({ item, duplicate, ...rest }) => (
    <ProfileForm
      initial={{
        ...(item ? profileFromItem(item) : { ...EMPTY_PROFILE, ...(compute && { compute }) }),
        ...(duplicate && { name: duplicate.name, ...(duplicate.clearLabel && { label: "" }) }),
      }}
      {...rest}
    />
  ),
});
export const PROFILE_KIND = profileKind(undefined);

const resourcesLine = (p: ExecutionProfile, c: Compute, server: ServerVersion | null) => summary(resolve(p, c), server?.node ?? "the server", server?.executor ?? "slurm");
const enginesLine = (p: ExecutionProfile) => {
  const { nextflow, snakemake } = p.engine_profiles;
  return nextflow || snakemake ? `Engine profiles: ${[nextflow && `Nextflow ${nextflow}`, snakemake && `Snakemake ${snakemake}`].filter(Boolean).join(" · ")}` : null;
};

/** "Profiles on this compute": one row per profile, each with its resources in words and its actions. */
export function ProfilesTable({ compute, profiles, server, phone, why, onDelete }: {
  compute: Compute;
  profiles: ExecutionProfile[];
  server: ServerVersion | null;
  phone: boolean;
  /** Why the file cannot be changed, or null. */
  why: string | null;
  onDelete: (p: ExecutionProfile) => void;
}) {
  const kind = PROFILE_KIND;
  const path = (rest: string) => `${kind.path}/${rest}`;
  return (
    <div className="sp-table-scroll">
      <table className="sp-table sp-env-table">
        <caption className="sp-sr">Profiles on {label(compute)}, built-ins first</caption>
        <thead>
          <tr>
            <th scope="col">Profile</th>
            <th scope="col">Asks for</th>
            <th scope="col">State</th>
            {!phone && <th scope="col">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {profiles.map((p) => (
            <tr key={p.name}>
              <th scope="row" id={itemId(kind, p.name)} tabIndex={-1}>
                {phone ? <Link to="/compute/profiles/$name" params={{ name: p.name }}>{label(p)}</Link> : label(p)}
                {p.label && <span className="sp-mono sp-env-hint sp-env-line">{p.name}</span>}
              </th>
              <td>
                {resourcesLine(p, compute, server)}
                {enginesLine(p) && <span className="sp-env-hint sp-env-line">{enginesLine(p)}</span>}
              </td>
              <td>{p.builtin && <span className="sp-chip">Built-in</span>}</td>
              {!phone && (
                <td>
                  <div className="sp-actions">
                    {!p.builtin && <Waiting why={why} to={path(encodeURIComponent(p.name))} aria-label={rowLabel(kind, "Edit", p.name)}>Edit</Waiting>}
                    <Waiting why={why} to={path(`new?from=${encodeURIComponent(p.name)}`)} aria-label={rowLabel(kind, duplicateWords(p), p.name)}>{duplicateWords(p)}</Waiting>
                    {!p.builtin && (
                      <Button variant="default" size="sm" aria-label={rowLabel(kind, "Delete", p.name)} onClick={() => !why && onDelete(p)} {...waits(why)}>
                        Delete
                      </Button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const ProfileItemPage = ({ name, from, compute }: { name: string | null; from?: string; compute?: string }) => {
  const kind = useMemo(() => profileKind(compute), [compute]);
  return <ManagedItem kind={kind} name={name} from={from} back={compute} />;
};
