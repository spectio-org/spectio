import { Button, Paper, Text } from "@mantine/core";
import { type Prefill, loadingLabel } from "./formModel";

/** Copy to a new launch's banner (no live region): where the values come from and which differ
 * from the defaults, what is not sent, and what loads code or configuration (dev-env §15.3 req. 16). */
export function PrefillBanner({ prefill, onClear }: { prefill: Prefill; onClear?: () => void }) {
  const names = prefill.template.non_default;
  const differ = names.length === 1 ? "1 value differs" : `${names.length} values differ`;
  const profiles = prefill.template.profiles;
  return (
    <Paper className="launch-prefill" p="sm" withBorder>
      <Text size="sm">
        {`Prefilled from ${prefill.run}: ${differ} from the pipeline's defaults${names.length ? `: ${names.join(", ")}` : ""}.`}
      </Text>
      {prefill.left.length > 0 && <Text size="sm">{`Not in this pipeline's form, and not sent: ${prefill.left.join(", ")}.`}</Text>}
      {profiles.length > 1 && <Text size="sm">{`Profiles ${profiles.join(", ")}: the form takes one, ${profiles[0]} is kept.`}</Text>}
      {prefill.template.environment_notice && <Text size="sm">{prefill.template.environment_notice}</Text>}
      {prefill.template.code_loading.length > 0 && (
        <ul className="launch-loading">
          {prefill.template.code_loading.map((c) => (
            <li key={c.field}>
              <span>{`${loadingLabel(c.field)}: loads code or configuration${c.writable_by_others ? " · writable by others" : ""}`}</span>{" "}
              <code>{c.value}</code>
            </li>
          ))}
        </ul>
      )}
      {onClear && (
        <Button variant="default" onClick={onClear}>
          Clear and start empty
        </Button>
      )}
    </Paper>
  );
}
