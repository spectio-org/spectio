import { useMemo } from "react";
import { type Compute, type ExecutionProfile, deleteExecutionProfile, getExecutionProfile, listExecutionProfiles } from "../api";
import { ProfileReceipt } from "./Cards";
import { EMPTY_PROFILE, profileFromItem } from "./fields";
import { type Kind, ManagedItem } from "./Managed";
import { ProfileForm } from "./ProfileForm";

// The Execution profile pages (#408; ui-spec §4.8.1): what a run asks for on a compute. They have
// no list of their own: the profiles of a compute are receipts in the Compute workspace.

/** The kind of the profile forms; `compute` is the one the workspace had selected, for a new profile. */
const profileKind = (compute: string | undefined): Kind<ExecutionProfile> => ({
  path: "/compute/profiles",
  noun: "profile",
  nounPlural: "profiles",
  headIcon: "sliders",
  newLabel: "New profile",
  sub: "What a run asks for on a compute: CPUs, memory, time and GPU",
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

/** The profiles as receipts, in a grid; each names its compute. */
export function ProfileReceipts({ computes, profiles, defaultName, why, onDelete }: {
  computes: Compute[];
  profiles: ExecutionProfile[];
  /** The profile Launch preselects, when the API names one. */
  defaultName: string | undefined;
  /** Why the file cannot be changed, or null. */
  why: string | null;
  onDelete: (p: ExecutionProfile) => void;
}) {
  return (
    <ul className="sp-rcs" aria-label="All profiles">
      {profiles.map((p) => (
        <ProfileReceipt key={p.name} profile={p} compute={computes.find((c) => c.name === p.compute)} isDefault={p.name === defaultName} why={why} onDelete={onDelete} />
      ))}
    </ul>
  );
}

export const ProfileItemPage = ({ name, from, compute }: { name: string | null; from?: string; compute?: string }) => {
  const kind = useMemo(() => profileKind(compute), [compute]);
  return <ManagedItem kind={kind} name={name} from={from} back={compute} />;
};
