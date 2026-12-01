import { useState } from "react";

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

interface AvatarProps {
  name: string;
  /** The picture's URL (a path of this server); without it, or when it does not load, the initials show. */
  src?: string | null;
  size?: "sm" | "lg";
  /** The name is written beside the avatar, so the picture adds nothing for a screen reader. */
  decorative?: boolean;
}

/** A round avatar: the person's picture (alt text: their name), else the initials of `name`. */
export function Avatar({ name, src, size = "sm", decorative = false }: AvatarProps) {
  const [broken, setBroken] = useState<string | null>(null);
  const shown = src && src !== broken ? src : null;
  return (
    <span className="sp-acct-avatar" data-size={size} data-photo={shown ? "" : undefined} aria-hidden={decorative || !shown || undefined}>
      {shown ? <img src={shown} alt={decorative ? "" : name} draggable={false} onError={() => setBroken(shown)} /> : initialsOf(name)}
    </span>
  );
}
