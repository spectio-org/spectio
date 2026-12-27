import { Link } from "@tanstack/react-router";
import { useWho } from "../access";
import type { Compute, ExecutionProfile } from "../api";
import { RowActions } from "../shell/ui";
import { duplicateWords } from "./Managed";
import { computeTo, newComputeTo, newProfileTo, profileTo } from "./search";

// The one row pattern of the Compute pages (shell/ui/RowActions): Edit as an icon, Duplicate and
// Delete in the "…" menu. A built-in has no Edit and no Delete, only its "Duplicate to edit". While
// the file cannot be changed the actions wait, described by `waitsFor` (the id of the line saying why).
// With several users the files are each user's runner's and the server refuses every write (409
// runner-files-read-only): no action is offered.

export function ComputeRowActions({ compute, waitsFor, onDelete }: { compute: Compute; waitsFor?: string; onDelete: (c: Compute) => void }) {
  if (useWho().central) return null;
  return (
    <RowActions
      name={compute.name}
      edit={compute.builtin ? undefined : { label: "Edit", icon: "pencil", waitsFor, renderRoot: (props) => <Link {...computeTo(compute.name, "settings")} {...props} /> }}
      menu={[
        { label: duplicateWords(compute), icon: "copy", waitsFor, renderRoot: (props) => <Link {...newComputeTo(compute.name)} {...props} /> },
        ...(compute.builtin ? [] : [{ label: "Delete", icon: "trash" as const, destructive: true, waitsFor, onClick: () => onDelete(compute) }]),
      ]}
    />
  );
}

export function ProfileRowActions({ profile, waitsFor, onDelete }: { profile: ExecutionProfile; waitsFor?: string; onDelete: (p: ExecutionProfile) => void }) {
  if (useWho().central) return null;
  return (
    <RowActions
      name={`profile ${profile.name}`}
      edit={profile.builtin ? undefined : { label: "Edit", icon: "pencil", waitsFor, renderRoot: (props) => <Link {...profileTo(profile.compute, profile.name)} {...props} /> }}
      menu={[
        { label: duplicateWords(profile), icon: "copy", waitsFor, renderRoot: (props) => <Link {...newProfileTo(profile.compute, profile.name)} {...props} /> },
        ...(profile.builtin ? [] : [{ label: "Delete", icon: "trash" as const, destructive: true, waitsFor, onClick: () => onDelete(profile) }]),
      ]}
    />
  );
}
