// Spectio's palette "Dawn (light)" and its dark twin, as Mantine colours and `--sp-*` CSS variables.
// The values are those of design/tokens/spectio-tokens.css (v0.2, 2026-10-25), which the G1 boards
// in design/ui-canvas draw with. The shell's CSS reads the role tokens (surfaces, lines, text,
// accent, sections), never a raw hex, so the dark scheme is one set of variables.
// The material is depictio's "glass/paper" theme, in Spectio's own palette: opaque paper panels with
// a hairline ring and a soft shadow, pill buttons, 12 px fields on a hairline with an accent ring, a
// well (a faint tint) for hover and for the tab and table heads, light-variant accent buttons.
import {
  type CSSVariablesResolver,
  type MantineColorsTuple,
  createTheme,
  localStorageColorSchemeManager,
  rem,
} from "@mantine/core";

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900] as const;

/** The brand and support scales, 50 → 900 (emblem order: indigo, violet, coral, amber). */
export const SCALES = {
  indigo: ["#F2F1FB", "#E5E3F7", "#C7C3EF", "#A39CE4", "#7E76DA", "#5A4FCF", "#4E45B3", "#423B97", "#343078", "#272458"],
  violet: ["#F6F2FE", "#ECE5FE", "#D8C8FC", "#BEA4FA", "#A580F8", "#8B5CF6", "#7750D4", "#6344B2", "#4D368B", "#372864"],
  coral: ["#FDF2F5", "#FCE5EC", "#F9C9D6", "#F4A5BC", "#F082A1", "#EC5F87", "#C95277", "#A54666", "#7E3854", "#562941"],
  amber: ["#FFF8F0", "#FEF1E2", "#FDE2C0", "#FCCF98", "#FABC6F", "#F9A947", "#D49141", "#AE783B", "#845C34", "#5A412C"],
  sky: ["#EEF6FA", "#DCEDF6", "#B9DBEC", "#8FC3DF", "#5FA8CF", "#3B8FBF", "#2F7FA8", "#276A8C", "#1F536D", "#173D50"],
  /** Neutrals tinted with indigo; ink-0 (#F7F7FB) sits before ink-50. */
  ink: ["#EEEFF5", "#DFE1EA", "#C4C7D4", "#9A9EB0", "#6E7287", "#4D5065", "#33364A", "#22253A", "#171A2E", "#0F1020"],
} satisfies Record<string, MantineColorsTuple>;

/** Mantine colours for danger and review, built from the run-state tokens below (0 is the light tint,
 * 9 the dark one): `color="failed"`, never Mantine's default `red` (#FA5252, 3.3:1 on white). In
 * the light scheme Mantine fills and writes text with shade 6, the light `fg` token; the dark
 * scheme's overrides are in `stateColorsDark`. */
export const STATE_COLORS = {
  failed: ["#FCEBEB", "#F9D2D2", "#F59A9A", "#EE5A5A", "#E54A4A", "#DC3B3B", "#B02A2A", "#8F2222", "#6E1A1A", "#3A1A1F"],
  review: ["#FDF3E2", "#FBE3BD", "#F5C779", "#E9A23B", "#E1951F", "#D9890B", "#8F5806", "#774905", "#5C3904", "#33270F"],
} satisfies Record<string, MantineColorsTuple>;

/** In the dark scheme Mantine would fill and write text with the same shade (4), which cannot hold
 * a white label and read on a dark page at once: fill with 6 (white label 6.5:1 and 5.9:1) and
 * write text with 2, the dark `fg` token. The brand violet gets the same fill (6, a white label at
 * 5.3:1), so a primary button reads in both schemes; its text stays shade 4 on the dark page. */
const stateColorsDark = Object.fromEntries([
  ...Object.keys(STATE_COLORS).flatMap((c) => [
    [`--mantine-color-${c}-filled`, `var(--mantine-color-${c}-6)`],
    [`--mantine-color-${c}-filled-hover`, `var(--mantine-color-${c}-7)`],
    [`--mantine-color-${c}-text`, `var(--mantine-color-${c}-2)`],
  ]),
  ["--mantine-color-violet-filled", "var(--mantine-color-violet-6)"],
  ["--mantine-color-violet-filled-hover", "var(--mantine-color-violet-7)"],
]);

const scaleVars = Object.fromEntries([
  ["--sp-ink-0", "#F7F7FB"],
  ...Object.entries(SCALES).flatMap(([name, shades]) =>
    shades.map((hex, i) => [`--sp-${name}-${STEPS[i]}`, hex]),
  ),
]);

const v = (token: string) => `var(--sp-${token})`;

/** Run-state colours, rail · fg (text) · bg (tint), light then dark (spectio-tokens.css "Run
 * states"); the screens read them through a tone, never a raw hex (UX-PAR-05). */
const states = (rows: Record<string, [string, string, string]>) =>
  Object.fromEntries(
    Object.entries(rows).flatMap(([s, [rail, fg, bg]]) => [
      [`state-${s}`, rail],
      [`state-${s}-fg`, fg],
      [`state-${s}-bg`, bg],
    ]),
  );
const STATES_LIGHT = states({
  queued: ["#6E7287", "#33364A", "#F1F2F6"],
  running: ["#3B82F6", "#1D5FC9", "#EAF2FE"],
  review: ["#D9890B", "#8F5806", "#FDF3E2"],
  paused: ["#8B5CF6", "#6344B2", "#F1ECFE"],
  succeeded: ["#1F9D63", "#157A4B", "#E8F6EF"],
  failed: ["#DC3B3B", "#B02A2A", "#FCEBEB"],
  cancelled: ["#4D5065", "#33364A", "#EEEFF5"],
  cached: ["#8A8F98", "#4F5462", "#F1F2F4"],
});
const STATES_DARK = states({
  queued: ["#9A9EB0", "#C4C7D4", "#22253A"],
  running: ["#5B9BF8", "#9CC2FB", "#1A2747"],
  review: ["#E9A23B", "#F5C779", "#33270F"],
  paused: ["#A580F8", "#C8B2FB", "#261E45"],
  succeeded: ["#34B27A", "#7FD3AA", "#14302A"],
  failed: ["#EE5A5A", "#F59A9A", "#3A1A1F"],
  cancelled: ["#6E7287", "#9A9EB0", "#1C1F33"],
  cached: ["#8E92A8", "#B5B8C6", "#22253A"],
});

// Role tokens, light then dark (spectio-tokens.css, ":root" and ":root[data-theme=dark]").
const LIGHT = {
  "surface-page": "#FFFFFF",
  "surface-subtle": v("ink-0"),
  "surface-sunken": v("ink-50"),
  "surface-raised": "#FFFFFF",
  "surface-bar": "rgba(255,255,255,0.94)",
  "surface-code": v("ink-900"),
  // The code surface is dark in both schemes, so its text and level tints are fixed: the dark
  // scheme's failed and review fg. Engine marks sit on white in both (ui-spec §4.3).
  "code-text": v("ink-50"),
  "code-failed": "#F59A9A",
  "code-review": "#F5C779",
  "code-ok": "#7FD3AA",
  "code-progress": "#9CC2FB",
  "surface-mark": "#FFFFFF",
  "line-hairline": "rgba(15,16,32,.11)",
  "line-divider": v("ink-50"),
  "line-border": v("ink-100"),
  "line-input": v("ink-200"),
  "line-focus": v("violet-600"),
  "text-primary": v("ink-900"),
  "text-secondary": v("ink-600"),
  "text-muted": v("ink-500"),
  "text-faint": v("ink-400"),
  "text-link": v("violet-700"),
  accent: v("violet-600"),
  "well": "rgba(15,16,32,.06)",
  // A raised key: the open tab, the segment picked (a white pill; a lifted well in dark).
  key: "#FFFFFF",
  "shade-a": "rgba(15,16,32,.05)",
  "shade-b": "rgba(15,16,32,.18)",
  "input-line": "rgba(15,16,32,.16)",
  "input-line-hover": "rgba(15,16,32,.28)",
  "accent-fg": v("violet-700"),
  "accent-subtle": v("violet-50"),
  "ok-fg": "#157A4B",
  "ok-bg": "#E8F6EF",
  "ok-rail": "#1F9D63",
  "down-fg": "#B02A2A",
  "down-bg": "#FCEBEB",
  "section-home": v("indigo-500"),
  "section-home-bg": v("indigo-50"),
  "viz-1": "#5A4FCF",
  "viz-2": "#EC5F87",
  "viz-3": "#3B8FBF",
  "viz-4": "#D49141",
  "viz-5": "#A580F8",
  "viz-6": "#2A9D8F",
  "viz-7": "#A54666",
  "viz-8": "#6E7287",
  "section-runs": v("violet-600"),
  "section-runs-bg": v("violet-50"),
  "section-performance": "#0F6E76",
  "section-performance-bg": "#E5F4F5",
  "section-performance-fill": "#0F6E76",
  "section-performance-fill-hover": "#0B555B",
  "section-review": "#8F5806", // the review state's words colour (design tokens)
  "section-review-bg": "#FDF3E2",
  // Launch is the brand violet: red and rose stay for danger and failure (they clash with the
  // green engine logos), never an accent.
  "section-launch": v("violet-600"),
  "section-launch-bg": v("violet-50"),
  "section-environments": v("sky-600"),
  "section-environments-bg": v("sky-50"),
  "section-catalog": v("amber-700"),
  "section-catalog-bg": v("amber-50"),
  shadow:
    "0 0 0 1px rgba(15,16,32,0.11), 0 1px 2px rgba(15,16,32,0.05), 0 10px 28px -18px rgba(15,16,32,0.18)",
};

const DARK: typeof LIGHT = {
  "surface-page": v("ink-900"),
  "surface-subtle": v("ink-800"),
  "surface-sunken": "#0B0C18",
  "surface-raised": "#1D2036",
  "surface-bar": "rgba(29,32,54,0.94)",
  "surface-code": "#0B0C18",
  "code-text": v("ink-50"),
  "code-failed": "#F59A9A",
  "code-review": "#F5C779",
  "code-ok": "#7FD3AA",
  "code-progress": "#9CC2FB",
  "surface-mark": "#FFFFFF",
  "line-hairline": "rgba(236,237,245,.12)",
  "line-divider": v("ink-700"),
  "line-border": v("ink-600"),
  "line-input": v("ink-500"),
  "line-focus": v("violet-400"),
  "text-primary": "#ECEDF5",
  "text-secondary": v("ink-200"),
  "text-muted": v("ink-300"),
  "text-faint": "#8E92A8",
  "text-link": v("violet-300"),
  accent: v("violet-400"),
  "well": "rgba(236,237,245,.08)",
  key: "rgba(255,255,255,.12)",
  "shade-a": "rgba(0,0,0,.3)",
  "shade-b": "rgba(0,0,0,.6)",
  "input-line": "rgba(236,237,245,.14)",
  "input-line-hover": "rgba(236,237,245,.24)",
  "accent-fg": v("violet-300"),
  "accent-subtle": "#261E45",
  "ok-fg": "#7FD3AA",
  "ok-bg": "#14302A",
  "ok-rail": "#34B27A",
  "down-fg": "#F59A9A",
  "down-bg": "#3A1A1F",
  "section-home": v("indigo-400"),
  "section-home-bg": "rgba(126,118,218,.16)",
  "viz-1": "#8A81E8",
  "viz-2": "#F27FA0",
  "viz-3": "#5FA8CF",
  "viz-4": "#E0A55C",
  "viz-5": "#B89AF9",
  "viz-6": "#4DBDAE",
  "viz-7": "#D0708F",
  "viz-8": "#9A9EB0",
  "section-runs": v("violet-400"),
  "section-runs-bg": "rgba(165,128,248,.16)",
  "section-performance": "#4FC3CC",
  "section-performance-bg": "rgba(79,195,204,.16)",
  "section-performance-fill": "#0F6E76",
  "section-performance-fill-hover": "#0B555B",
  "section-review": "#E9A23B",
  "section-review-bg": "#33270F",
  "section-launch": v("violet-400"),
  "section-launch-bg": "rgba(165,128,248,.16)",
  "section-environments": v("sky-400"),
  "section-environments-bg": "rgba(95,168,207,.16)",
  "section-catalog": v("amber-400"),
  "section-catalog-bg": "rgba(250,188,111,.14)",
  shadow: "0 0 0 1px rgba(236,237,245,.12), 0 10px 28px -18px rgba(0,0,0,.6)",
};

const roles = (tokens: typeof LIGHT, stateTokens: Record<string, string>) => ({
  ...Object.fromEntries(Object.entries({ ...tokens, ...stateTokens }).map(([k, value]) => [`--sp-${k}`, value])),
  // Mantine's own surfaces follow the same roles, so its inputs and buttons match the shell.
  "--mantine-color-body": v("surface-page"),
  "--mantine-color-text": v("text-primary"),
  "--mantine-color-dimmed": v("text-muted"),
  "--mantine-color-default-border": v("line-border"),
  "--mantine-color-anchor": v("text-link"),
});

export const cssVariablesResolver: CSSVariablesResolver = () => ({
  variables: {
    ...scaleVars,
    // One family for all UI text: the display font is the body font (headings differ by weight and
    // size, not by face). Monospace is for code, paths and versions only.
    "--sp-font-body": "'Inter Variable', 'Inter', system-ui, sans-serif",
    "--sp-font-display": "var(--sp-font-body)",
    "--sp-font-mono": "'JetBrains Mono', ui-monospace, monospace",
    // The two spacing steps above the theme's xl (ui-spec §12.2).
    "--sp-space-2xl": rem(32),
    "--sp-space-3xl": rem(48),
    // Adapted from depictio viewer/src/chrome/variants/glass/glass.css and pages/pages.css (MIT, same
    // author): the focus ring of a field, and the lift of a raised key (the open tab, the segment picked).
    "--sp-focus-ring": "0 0 0 3px color-mix(in srgb, var(--sp-line-focus) 22%, transparent)",
    // A table head: the well laid on the paper, so a sticky head stays opaque over the rows under it.
    "--sp-surface-head": "linear-gradient(var(--sp-well), var(--sp-well)), var(--sp-surface-raised)",
    "--sp-shadow-key":
      "inset 0 1px 0 var(--sp-line-hairline), 0 0 0 1px var(--sp-line-hairline), 0 4px 12px -6px var(--sp-shade-b)",
  },
  light: roles(LIGHT, STATES_LIGHT),
  dark: { ...roles(DARK, STATES_DARK), ...stateColorsDark },
});

/** Floating surfaces (menus, popovers, a select's list) are paper: the panel radius and the shared
 * shadow (`shadows`, below: every Mantine shadow is the paper one). */
const overlay = { defaultProps: { radius: "lg", shadow: "md" } };
/** Dialogs and sheets round at 24 px and dim the page a little; they have card padding (16), their
 * 16 px title is in app.css. */
const sheet = {
  defaultProps: { radius: rem(24), shadow: "md", padding: "lg", overlayProps: { color: "#0F1020", backgroundOpacity: 0.4 } },
};

export const theme = createTheme({
  colors: {
    ...SCALES,
    ...STATE_COLORS,
    // Mantine's dark scheme reads `dark`: 0 is text, 4 borders, 6 inputs, 7 the page.
    dark: ["#ECEDF5", "#C4C7D4", "#9A9EB0", "#8E92A8", "#33364A", "#2A2D45", "#1D2036", "#0F1020", "#0B0C18", "#07080F"],
  },
  primaryColor: "violet",
  primaryShade: { light: 6, dark: 4 },
  fontFamily: "var(--sp-font-body)",
  fontFamilyMonospace: "var(--sp-font-mono)",
  // The 4 px scales of the design system (ui-spec "Design system"): every screen reads these.
  spacing: { xs: rem(4), sm: rem(8), md: rem(12), lg: rem(16), xl: rem(24) },
  // md is a field, a key or a menu row, lg a card or a panel, xl the pill.
  radius: { xs: rem(4), sm: rem(8), md: rem(12), lg: rem(18), xl: rem(9999) },
  // Every elevation is the paper one: a hairline ring and a soft shadow, never a grey drop shadow.
  shadows: {
    xs: "0 0 0 1px var(--sp-line-hairline)",
    sm: "0 0 0 1px var(--sp-line-hairline), 0 1px 2px var(--sp-shade-a)",
    md: "var(--sp-shadow)",
    lg: "var(--sp-shadow)",
    xl: "var(--sp-shadow)",
  },
  defaultRadius: "sm",
  fontSizes: { xs: rem(12), sm: rem(13), md: rem(14), lg: rem(16), xl: rem(20) },
  lineHeights: { xs: "1.4", sm: "1.45", md: "1.5", lg: "1.5", xl: "1.4" },
  headings: {
    fontFamily: "var(--sp-font-display)",
    fontWeight: "600",
    sizes: {
      h1: { fontSize: rem(28), lineHeight: "1.25" },
      h2: { fontSize: rem(20), lineHeight: "1.3" },
      h3: { fontSize: rem(16), lineHeight: "1.4" },
    },
  },
  components: {
    // Pill buttons; an action without a variant is the light accent (a soft accent tint), the
    // filled one is for a page's single hero action.
    // Primary = variant "filled" (the brand violet, one per view); secondary = this default or
    // variant "default"; danger = color="failed", only for a destructive action (shell/ui/index.ts).
    Button: { defaultProps: { size: "sm", radius: "xl", variant: "light" } },
    // The height of a size-sm input and button (36 px), so an icon button lines up with them.
    ActionIcon: { defaultProps: { size: "input-sm", variant: "subtle", radius: "md" } },
    // One paper strip, the open tab a raised pill (shell.css); selection is the accent, never a
    // run-state colour (ui-spec §3.4).
    Tabs: { defaultProps: { color: "violet", variant: "pills", radius: "md" } },
    SegmentedControl: { defaultProps: { color: "violet", radius: "md", size: "sm" } },
    Switch: { defaultProps: { color: "violet", size: "md", radius: "xl" } },
    Chip: { defaultProps: { color: "violet", variant: "light", size: "sm", radius: "xl" } },
    // Every field: size sm (36 px, the height of a Button) and the field radius.
    Select: { defaultProps: { size: "sm", radius: "md" } },
    MultiSelect: { defaultProps: { size: "sm", radius: "md" } },
    TextInput: { defaultProps: { size: "sm", radius: "md" } },
    PasswordInput: { defaultProps: { size: "sm", radius: "md" } },
    NumberInput: { defaultProps: { size: "sm", radius: "md" } },
    Textarea: { defaultProps: { size: "sm", radius: "md" } },
    // A form-level error is an Alert; a light chip is a ThemeIcon (shell/ui).
    Alert: { defaultProps: { variant: "light", radius: "md" } },
    ThemeIcon: { defaultProps: { variant: "light", radius: "md" } },
    // The one link style: the accent colour (--mantine-color-anchor, the link token in roles above),
    // underlined on hover; shell.css's base `a` rule gives plain anchors and router Links the same
    // look, and the focus ring.
    Anchor: { defaultProps: { underline: "hover" } },
    Modal: sheet,
    // A drawer sits on a viewport edge: square corners (bottom sheets round their top in runs.css).
    Drawer: { defaultProps: { ...sheet.defaultProps, radius: 0 } },
    Popover: overlay,
    Menu: overlay,
    Combobox: overlay,
    Card: { defaultProps: { radius: "lg" } },
    Paper: { defaultProps: { radius: "lg" } },
    // A Mantine Badge reads as a kit Tag (sentence case: shell.css).
    Badge: { defaultProps: { radius: "sm", variant: "light" } },
    Table: { defaultProps: { horizontalSpacing: "md" } },
    Tooltip: { defaultProps: { withArrow: false } },
    Input: { defaultProps: { size: "sm", radius: "md" } },
  },
});

/** The scheme is kept in localStorage; Mantine's manager wraps each read and write in try/catch. */
export const THEME_KEY = "spectio-color-scheme";

/** What `MantineProvider` takes, for the app and its tests. Until the reader picks a scheme, it
 * follows the system's (`auto`). */
export const providerProps = {
  theme,
  cssVariablesResolver,
  colorSchemeManager: localStorageColorSchemeManager({ key: THEME_KEY }),
  defaultColorScheme: "auto",
} as const;
