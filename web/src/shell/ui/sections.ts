import type { CSSProperties } from "react";

/** The sections that have a colour (theme.ts "section-*" tokens), plus `brand`, the violet of the
 * primary buttons, for a chip that belongs to no section. */
export type SectionName = "home" | "runs" | "performance" | "review" | "launch" | "catalog" | "environments" | "brand";

/** The chip's tint and glyph colour for a section, read from the role tokens, never a hex. */
export function sectionVars(section: SectionName): CSSProperties {
  const [bg, fg] =
    section === "brand"
      ? ["var(--sp-accent-subtle)", "var(--sp-accent-fg)"]
      : [`var(--sp-section-${section}-bg)`, `var(--sp-section-${section})`];
  // Mantine's ThemeIcon reads these two custom properties for its light variant.
  return { "--ti-bg": bg, "--ti-color": fg } as CSSProperties;
}
