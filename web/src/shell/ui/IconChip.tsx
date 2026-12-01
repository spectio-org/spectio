import { ThemeIcon } from "@mantine/core";
import { Icon, type IconName, type IconSize } from "../../icons";
import { type SectionName, sectionVars } from "./sections";
import "./ui.css";

/** sm 28 px for a dense row, md 36 px for a card head, lg 48 px for a page head or a step, xl 64 px
 * for a landing. */
const SIZES = { sm: [28, "inline"], md: [36, "nav"], lg: [48, "tile"], xl: [64, "hero"] } as const satisfies Record<string, readonly [number, IconSize]>;

export interface IconChipProps {
  icon: IconName;
  size?: keyof typeof SIZES;
  /** Its colour is the section's tint and glyph colour. */
  section?: SectionName;
  className?: string;
}

/** The one light-icon style: a light tile (Mantine ThemeIcon, variant "light") with a line icon from
 * icons.tsx. Decorative: the text beside it names the thing. */
export function IconChip({ icon, size = "md", section = "brand", className }: IconChipProps) {
  const [px, glyph] = SIZES[size];
  return (
    <ThemeIcon variant="light" size={px} radius="md" className={className} style={sectionVars(section)} data-section={section} aria-hidden="true">
      <Icon name={icon} size={glyph} />
    </ThemeIcon>
  );
}
