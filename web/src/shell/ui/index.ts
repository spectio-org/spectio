// Spectio's UI kit: the few pieces every page is built from. Use them, and the app reads as one.
//
//   SectionCard  a card: icon chip, title, one-line description, actions, error slot, optional fold.
//   IconChip     the one light-icon style (ThemeIcon "light"), sm 28 / md 36 / lg 48 px, coloured by section.
//   Tag          the one badge: light, sentence case, one radius, optional icon.
//   FormError    the one form-level error box (an Alert).
//
// Rules the pieces rest on (theme.ts sets the defaults, shell.css the rest):
//   Buttons    primary = variant "filled", brand violet, one per view. Secondary = the default light
//              button, or variant "default" (paper on a hairline). Danger = color="failed", and only
//              for a destructive action (delete, cancel a run); red is never an accent.
//   Controls   Button, Select, TextInput and SegmentedControl share one height per size (sm = 36 px)
//              and one radius family (md for a field or a key, xl for a pill, lg for a card).
//   Colour     the section colour shows on an icon chip and on the active nav item, nowhere else.
//   Type       one font family for UI text (--sp-font-body); monospace (.sp-mono, Code) only for
//              code, paths and versions. Tags and labels are sentence case, never uppercase.
//   Errors     a field's error goes under the field (Mantine's `error` prop). A form-level error,
//              one that concerns the whole section or the request, is one FormError at the top of
//              the SectionCard (its `error` prop), under the header. Never a toast, never at the foot,
//              never inline in the middle of a form.
export { FormError } from "./FormError";
export { IconChip, type IconChipProps } from "./IconChip";
export { SectionCard, type SectionCardProps } from "./SectionCard";
export type { SectionName } from "./sections";
export { Tag, type TagProps, type TagTone } from "./Tag";
