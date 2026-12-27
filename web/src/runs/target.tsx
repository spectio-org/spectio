import type { RunTarget } from "../api";
import { Icon } from "../icons";
import { Tag, type TagTone } from "../shell/ui";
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

/** The scope colours and cells (ui-spec §4.15): three cells for a pipeline, one for a module, the
 * second of two lit for a rule or a file. */
const SCOPES: Record<string, { label: string; tone: TagTone; cells: boolean[] }> = {
  pipeline: { label: "Pipeline", tone: "neutral", cells: [false, false, false] },
  module: { label: "Module", tone: "brand", cells: [true] },
  rule: { label: "Rule", tone: "sky", cells: [false, true] },
  file: { label: "File", tone: "sky", cells: [false, true] },
};

/** The runs list's target (ui-spec §4.15): the module or rule the run was limited to, and a
 * changed checksum, as Tags so both show without opening the run. */
export function TargetTail({ target, compact = false }: { target: RunTarget | null | undefined; /** The grid's cell: the warning is its icon, the words for a screen reader. */ compact?: boolean }) {
  if (!target) return null;
  const scope = own(SCOPES, target.kind);
  const kind = scope?.label ?? String(target.kind);
  const more = target.more > 0 ? ` + ${target.more}` : "";
  // a module reads by its last segment (`fastqc`); its namespace stays in the text
  const cut = target.kind === "module" ? target.name.lastIndexOf("/") + 1 : 0;
  return (
    <>
      <Tag tone={scope?.tone} icon="step">
        {`${kind} · `}
        {cut > 0 && <span className="sp-sr">{target.name.slice(0, cut)}</span>}
        {`${target.name.slice(cut)}${more}`}
      </Tag>
      {target.checksum_changed && (
        <Tag tone="warn" icon={compact ? "warn" : undefined}>
          {compact ? <span className="sp-sr">checksum changed</span> : "checksum changed"}
        </Tag>
      )}
    </>
  );
}

/** The header's target (ui-spec §4.15): a badge of its parts (kind, name, version, a registry
 * module's checksum), then a changed checksum as a warning with what it means. */
export function TargetLine({ target }: { target: RunTarget }) {
  const registry = target.kind === "module" && target.source === "registry";
  const scope = own(SCOPES, target.kind);
  const kind = scope?.label ?? String(target.kind);
  return (
    <span className="sp-lines sp-target">
      <span className="sp-target-tags" aria-label={`Target: ${targetText(target)}`} role="group">
        <Tag tone={scope?.tone}>
          {scope && (
            <span className="sp-cells" aria-hidden="true">
              {scope.cells.map((lit, i) => (
                <i key={i} data-lit={lit || undefined} />
              ))}
            </span>
          )}
          {kind}
        </Tag>
        <span className="sp-mono sp-target-name">{target.name}</span>
        {target.kind === "module" && <Tag className="sp-mono">{target.version ?? "no version"}</Tag>}
        {target.source === "local" && <Tag>local</Tag>}
        {target.more > 0 && <Tag>+ {plural(target.more, "more target", "more targets")}</Tag>}
        {target.flag && target.flag !== "target" && <Tag className="sp-mono">{own(FLAG, target.flag)?.trim() ?? target.flag}</Tag>}
        {registry &&
          (target.hash && /^[0-9a-f]{64}$/i.test(target.hash) ? (
            <span className="sp-target-checksum">
              <span className="sp-mono sp-muted">checksum {target.hash.slice(0, 8)}…</span>
              <CopyButton text={target.hash} name="Copy the module checksum" />
            </span>
          ) : (
            <span className="sp-mono sp-muted">{target.hash ? "checksum: not valid" : "checksum: after install"}</span>
          ))}
      </span>
      {registry && target.checksum_changed && (
        <span role="status" className="sp-target-warn">
          <Icon name="alert" />
          <span>
            <strong>Same version, different content</strong>
            <span>
              This version's checksum differs from an earlier run of {target.name} {target.version}: the registry served
              other files, so results may not match.
            </span>
          </span>
        </span>
      )}
    </span>
  );
}
