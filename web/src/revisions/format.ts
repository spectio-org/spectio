/** "3 days ago", "5 months ago", "2 years ago": a commit's age, for a list of tags. */
export function age(iso: string | undefined, now = new Date()): string | null {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return null;
  const days = Math.floor((now.getTime() - at.getTime()) / 86_400_000);
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"} ago`;
  if (days < 1) return "today";
  if (days < 30) return unit(days, "day");
  if (days < 365) return unit(Math.floor(days / 30), "month");
  return unit(Math.floor(days / 365), "year");
}

/** The first seven characters of a commit, as Git shows it. */
export const shortCommit = (commit: string) => commit.slice(0, 7);
