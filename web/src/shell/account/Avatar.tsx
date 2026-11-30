// Adapted from depictio depictio/viewer/src/chrome/account/identity.ts (initialsOf) and chrome/ProfileBadge.tsx (MIT, same author)

/** Two letters from a display name or the part of an email before the `@`: "Anna Martin" and
 * "anna.martin@x.org" give AM, "amartin" gives AM too; nothing to initial gives "?". */
export function initialsOf(name: string): string {
  const local = (name.split("@")[0] || name).replace(/[^\p{L}\p{N}._\- ]/gu, "");
  const parts = local.split(/[\s._-]+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** A round avatar with the initials of `name`. Decorative: the name is always written beside it. */
export function Avatar({ name, size = "sm" }: { name: string; size?: "sm" | "lg" }) {
  return (
    <span className="sp-acct-avatar" data-size={size} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}
