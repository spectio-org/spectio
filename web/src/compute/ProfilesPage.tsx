import { type ReactNode, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { type Compute, type ExecutionProfile, deleteExecutionProfile, getCompute, getExecutionProfile, listExecutionProfiles } from "../api";
import { label } from "../environments/fields";
import type { PageCrumbParent } from "../shell/crumb";
import { Toolbar, ToolbarSearch } from "../shell/Toolbar";
import { ProfileReceipt } from "./Cards";
import { EMPTY_PROFILE, profileFromItem } from "./fields";
import { type Kind, type Leaving, ManagedItem } from "./Managed";
import { ProfileForm } from "./ProfileForm";
import { useBack } from "./back";
import { computeTo } from "./search";

// The Execution profile pages (#408; ui-spec §4.8.1): what a run asks for on a compute. A profile
// always belongs to one compute, so its pages are below it: /compute/<compute>/profiles/<profile>.
// The profiles are listed on the compute's Profiles tab and in the All profiles view of /compute.

/** The kind of the profile forms; `compute` is the one the page is below, for a new profile. */
const profileKind = (compute: string | undefined): Kind<ExecutionProfile> => ({
  noun: "profile",
  nounPlural: "profiles",
  headIcon: "sliders",
  newLabel: "New profile",
  sub: "What a run asks for on a compute: CPUs, memory, time and GPU",
  tag: "profile ",
  idPrefix: "p",
  deleteNote: "A profile that a Launchpad pipeline lists cannot be deleted: remove it from the entry first.",
  list: (signal) => listExecutionProfiles(signal),
  get: getExecutionProfile,
  remove: deleteExecutionProfile,
  duplicateHref: (p) => `/compute/${encodeURIComponent(p.compute)}/profiles/new?from=${encodeURIComponent(p.name)}`,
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

/** The profiles as receipts, in a grid; each names its compute when `computes` is given. */
function ProfileReceipts({ computes, profiles, defaultName, waitsFor, onDelete }: {
  computes: Compute[] | null;
  profiles: ExecutionProfile[];
  /** The profile Launch preselects, when the API names one. */
  defaultName: string | undefined;
  waitsFor?: string;
  onDelete: (p: ExecutionProfile) => void;
}) {
  return (
    <ul className="sp-rcs" aria-label="Profiles">
      {profiles.map((p) => (
        <ProfileReceipt key={p.name} profile={p} compute={computes?.find((c) => c.name === p.compute)} isDefault={p.name === defaultName} waitsFor={waitsFor} onDelete={onDelete} />
      ))}
    </ul>
  );
}

/** The Cards view of profiles: the search and the display switch, then the receipts. */
export function ProfileCards({ profiles, computes, query, onQuery, toggle, defaultName, waitsFor, empty, onDelete }: {
  profiles: ExecutionProfile[];
  /** Given, each receipt names its compute (the All profiles view). */
  computes: Compute[] | null;
  query: string;
  onQuery: (q: string) => void;
  toggle: ReactNode;
  defaultName: string | undefined;
  waitsFor?: string;
  empty: string;
  onDelete: (p: ExecutionProfile) => void;
}) {
  const q = query.trim().toLowerCase();
  const shown = profiles.filter((p) => !q || [p.name, p.label ?? "", p.compute, ...p.software].some((t) => t.toLowerCase().includes(q)));
  return (
    <div className="sp-ws-list">
      <Toolbar label="Profiles: search and display" search={<ToolbarSearch label="Search profiles" value={query} onChange={onQuery} placeholder="Search profiles…" />} actions={toggle} />
      {shown.length === 0 ? (
        <p className="sp-env-hint sp-ws-none">{profiles.length === 0 ? empty : "No profile matches."}</p>
      ) : (
        <ProfileReceipts computes={computes} profiles={shown} defaultName={defaultName} waitsFor={waitsFor} onDelete={onDelete} />
      )}
    </div>
  );
}

/** `/compute/<compute>/profiles/new` (`?from=<name>` to duplicate) and `/compute/<compute>/profiles/<profile>`.
 * Back, Cancel and Save return to the page the user came from (the compute's Profiles tab, the All
 * profiles view…), with its view; opened from a link, to the compute's Profiles tab. */
export function ProfileItemPage({ compute, name, from }: { compute: string; name: string | null; from?: string }) {
  const kind = useMemo(() => profileKind(compute), [compute]);
  const back = useBack();
  const navigate = useNavigate();
  const [parent, setParent] = useState<PageCrumbParent | null>(null);
  useEffect(() => {
    getCompute(compute).then((c) => setParent({ label: label(c), to: `/compute/${encodeURIComponent(compute)}`, search: { tab: "profiles" } }), () => setParent(null));
  }, [compute]);
  // A profile saved on another compute than the page's (the form lets one choose) goes to that compute's tab
  const leave = (_how: Leaving, saved: ExecutionProfile | null) =>
    saved && saved.compute !== compute ? navigate({ ...computeTo(saved.compute, "profiles"), replace: true }) : back(() => navigate({ ...computeTo(compute, "profiles"), replace: true }));
  return (
    <ManagedItem
      kind={kind}
      name={name}
      from={from}
      parents={[parent ?? { label: "…", to: `/compute/${encodeURIComponent(compute)}`, search: { tab: "profiles" } }]}
      belongs={(p) => p.compute === compute}
      leave={leave}
    />
  );
}
