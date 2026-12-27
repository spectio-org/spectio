import type { RunTarget } from "../api";
import { Tag } from "../shell/ui";
import { CopyButton } from "./CopyMenu";
import { plural } from "./stateWord";

// The target of a run (ui-spec §4.15; api §5.10): one Nextflow module or one Snakemake rule. The
// run header and the runs list write it the same way; null is the whole pipeline.

const FLAG = { target: "", until: " (--until)", allowed_rules: " (--allowed-rules)" };
/** `table[key]` for its own keys only: a kind or flag this screen does not know (even "toString")
 * gives undefined, not an inherited member. */
const own = <T,>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

/** "module nf-core/fastqc 0.0.0-6d1763b", "rule qc_report (--until)": the version is always written. */
export function targetText(t: RunTarget): string {
  if (t.kind === "module") {
    return `module ${t.name} ${t.version ?? "(no version)"}${t.source === "local" ? " · local" : ""}`;
  }
  const more = t.more > 0 ? ` + ${plural(t.more, "more target", "more targets")}` : "";
  return `${t.kind} ${t.name}${more}${own(FLAG, t.flag ?? "target") ?? ` (${t.flag})`}`;
}

const SCOPES = {
  pipeline: { label: "Pipeline" },
  module: { label: "Module" },
  rule: { label: "Rule" },
  file: { label: "File" },
};

/** The runs list's target (ui-spec §4.15): the module or rule the run was limited to, and a
 * changed checksum, as Tags so both show without opening the run. */
export function TargetTail({ target }: { target: RunTarget | null | undefined }) {
  if (!target) return null;
  const kind = own(SCOPES, target.kind)?.label ?? String(target.kind);
  const more = target.more > 0 ? ` + ${target.more}` : "";
  // a module reads by its last segment (`fastqc`); its namespace stays in the text
  const cut = target.kind === "module" ? target.name.lastIndexOf("/") + 1 : 0;
  return (
    <>
      <Tag tone="brand" icon="step">
        {`${kind} · `}
        {cut > 0 && <span className="sp-sr">{target.name.slice(0, cut)}</span>}
        {`${target.name.slice(cut)}${more}`}
      </Tag>
      {target.checksum_changed && <Tag tone="warn">checksum changed</Tag>}
    </>
  );
}

/** The header's target (ui-spec §4.15): a badge of its parts (kind, name, version, a registry
 * module's checksum), then a changed checksum as a warning with what it means. */
export function TargetLine({ target }: { target: RunTarget }) {
  const registry = target.kind === "module" && target.source === "registry";
  const kind = own(SCOPES, target.kind)?.label ?? String(target.kind);
  return (
    <span className="sp-lines sp-target">
      <span className="sp-target-badge" aria-label={`Target: ${targetText(target)}`} role="group">
        <span className="sp-target-kind" data-scope={target.kind}>
          {kind}
        </span>
        <span className="sp-mono">{target.name}</span>
        {target.kind === "module" && <span className="sp-mono">{target.version ?? "no version"}</span>}
        {target.source === "local" && <span>local</span>}
        {target.more > 0 && <span>+ {plural(target.more, "more target", "more targets")}</span>}
        {target.flag && target.flag !== "target" && <span className="sp-mono">{own(FLAG, target.flag)?.trim() ?? target.flag}</span>}
        {registry &&
          (target.hash && /^[0-9a-f]{64}$/i.test(target.hash) ? (
            <span className="sp-copy-line">
              <span className="sp-mono sp-muted">checksum {target.hash.slice(0, 8)}…</span>
              <CopyButton text={target.hash} label="Copy" name="Copy the module checksum" />
            </span>
          ) : (
            <span className="sp-muted">{target.hash ? "checksum: not valid" : "checksum: after install"}</span>
          ))}
      </span>
      {registry && target.checksum_changed && (
        <span role="status" className="sp-target-warn">
          <strong>Same version, different content</strong>
          <span>
            This version's checksum differs from an earlier run of {target.name} {target.version}: the registry served
            other files, so results may not match.
          </span>
        </span>
      )}
    </span>
  );
}
