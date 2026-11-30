// Adapted from depictio depictio/viewer/src/chrome/ThemeToggle.tsx (MIT, same author)
import { useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { Icon } from "../../icons";

/** The theme switch of the sidebar's foot: a native switch button, light or dark. Its name differs
 * from the top bar's "Dark theme" so each control stays unique in the accessibility tree. */
export function ThemeToggle() {
  const { setColorScheme } = useMantineColorScheme();
  const dark = useComputedColorScheme("light") === "dark";
  return (
    <button
      type="button"
      className="sp-key sp-acct-theme"
      role="switch"
      aria-checked={dark}
      aria-label="Dark mode"
      onClick={() => setColorScheme(dark ? "light" : "dark")}
    >
      <span className="sp-key-face">
        <Icon name={dark ? "sun" : "moon"} size="nav" />
      </span>
    </button>
  );
}
