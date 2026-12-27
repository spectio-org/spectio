import { Button } from "@mantine/core";
import { useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import type { CheckItem, CheckReport } from "../api";
import { Icon, type IconName } from "../icons";
import { EngineMark } from "../shell/EngineMark";
import { usePhone } from "../shell/layout";
import { SkeletonRows } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";
import { ENGINES } from "./entry";
import type { Read } from "./PipelinePage";

// "Can it run here?" (board Proposal-CheckCapabilities, panel A; ui-spec §4.7): the `check` report of
// `workflows:inspect` (cli §7.5). Three counts and no grade; the words are the report's own.

const ANCHOR = "can-it-run";
const SHOWN = 8;

/** The capability keys of check.py, in words; a key not listed reads as itself (cli §7.4). */
const LABELS: Record<string, string> = {
  parameter_schema: "Parameter schema",
  validated: "Schema validated",
  profiles: "Profiles",
  test_profiles: "Test profiles",
  test_configs: "Test configs",
  configfile: "Config file",
  containers: "Modules with a container",
  conda: "Modules with conda",
  modules: "Modules",
  entry_scripts: "Entry scripts",
  checkpoints: "Checkpoints",
  min_engine: "Min. engine",
  plugins: "Plugins",
  syntax: "Syntax",
  conda_envs: "Conda environments",
  conda_directives: "conda: directives",
  rule_containers: "container: directives",
  global_container: "Global container",
  wrappers: "Wrappers",
  rules: "Rules",
  smk_files: "Snakemake files",
  engine_modules: "Engine Python modules",
};
const labelOf = (key: string) => LABELS[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

function words(value: unknown): string {
  if (value === null || value === undefined || value === "") return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) {
    if (value.length === 0) return "None";
    const shown = value.slice(0, SHOWN).map(words).join(", ");
    const more = value.length > SHOWN ? `, +${value.length - SHOWN} more` : "";
    return value.length > 1 ? `${value.length} · ${shown}${more}` : shown;
  }
  if (typeof value === "object") {
    const found = value as Record<string, unknown>;
    // the Nextflow parameter schema (check.py `_schema`)
    if (typeof found.file === "string") return typeof found.parameters === "number" ? `${found.file} · ${found.parameters} parameters` : found.file;
    const parts = Object.entries(found).filter(([, v]) => v !== 0);
    return parts.length ? parts.map(([k, v]) => `${k} ${words(v)}`).join(" · ") : "None";
  }
  return String(value);
}

/** name and version are in the page's header; checkpoints is null for Nextflow, which has none. */
const rowsOf = (caps: Record<string, unknown>) => Object.entries(caps).filter(([key, value]) => key !== "name" && key !== "version" && !(key === "checkpoints" && value === null));

type Line = { key: string; what?: string; why: string };
const itemLines = (items: CheckItem[]): Line[] => items.map((i) => ({ key: `${i.what}|${i.detail ?? i.why}`, what: i.what, why: i.detail ? `${i.why}: ${i.detail}` : i.why }));
const textLines = (texts: string[]): Line[] => texts.map((t) => ({ key: t, why: t }));

function Lines({ lines, icon, tone, label }: { lines: Line[]; icon: IconName; tone: "ok" | "warn" | "danger" | "neutral"; label: string }) {
  const [all, setAll] = useState(false);
  if (lines.length === 0) return <p className="sp-muted sp-ck-none">None.</p>;
  return (
    <>
      <ul className="sp-ck-list" aria-label={label}>
        {(all ? lines : lines.slice(0, SHOWN)).map((line) => (
          <li key={line.key} data-tone={tone}>
            <Icon name={icon} />
            <span>
              {line.what && <strong className="sp-mono">{line.what}</strong>}
              <span className="sp-ck-why">{line.why}</span>
            </span>
          </li>
        ))}
      </ul>
      {lines.length > SHOWN && (
        <Button variant="default" size="xs" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show ${lines.length - SHOWN} more`}
        </Button>
      )}
    </>
  );
}

function Capabilities({ check }: { check: CheckReport }) {
  const rows = rowsOf(check.capabilities);
  if (rows.length === 0) return <p className="sp-muted sp-ck-none">None read.</p>;
  return (
    <dl className="sp-ck-caps">
      {rows.map(([key, value]) => (
        <div key={key}>
          <dt>{labelOf(key)}</dt>
          <dd>{words(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Report({ check }: { check: CheckReport }) {
  const phone = usePhone();
  const engine = check.engine;
  const title = engine ? `${ENGINES[engine] ?? engine} capabilities` : "Capabilities";
  const heading = (
    <>
      {engine && <EngineMark engine={engine} size={16} named />}
      {title}
    </>
  );
  const sets = <Lines label="Spectio sets at launch" lines={itemLines(check.launch_values)} icon="check" tone="ok" />;
  const overlay = <Lines label="Needs an overlay" lines={itemLines(check.overlay)} icon="warn" tone="warn" />;
  const blocked = <Lines label="Cannot run here" lines={textLines(check.unsupported)} icon="cross" tone="danger" />;
  const notes = check.notes.length > 0 && (
    <details className="sp-ck-fold">
      <summary>
        <Icon name="chevronRight" />
        {`Notes · ${check.notes.length}`}
      </summary>
      <Lines label="Notes" lines={textLines(check.notes)} icon="info" tone="neutral" />
    </details>
  );
  // the phone (board): what needs an action first, the rest folded
  if (phone)
    return (
      <div className="sp-ck-col">
        {check.overlay.length > 0 && (
          <>
            <h4>Needs an overlay</h4>
            {overlay}
          </>
        )}
        {check.unsupported.length > 0 && (
          <>
            <h4>Cannot run here</h4>
            {blocked}
          </>
        )}
        <details className="sp-ck-fold">
          <summary>
            <Icon name="chevronRight" />
            {heading}
          </summary>
          <Capabilities check={check} />
        </details>
        {check.launch_values.length > 0 && (
          <details className="sp-ck-fold">
            <summary>
              <Icon name="chevronRight" />
              {`Spectio sets at launch · ${check.launch_values.length}`}
            </summary>
            {sets}
          </details>
        )}
        {notes}
      </div>
    );
  return (
    <div className="sp-ck-grid">
      <div className="sp-ck-col">
        <h4>{heading}</h4>
        <Capabilities check={check} />
      </div>
      <div className="sp-ck-col">
        <h4>Spectio sets at launch</h4>
        {sets}
        {check.overlay.length > 0 && (
          <>
            <h4>Needs an overlay</h4>
            {overlay}
          </>
        )}
        {check.unsupported.length > 0 && (
          <>
            <h4>Cannot run here</h4>
            {blocked}
          </>
        )}
        {notes}
      </div>
    </div>
  );
}

export function CheckCard({ read, location, revision, onRetry }: { read: Read; location: string; revision: string | null; onRetry: () => void }) {
  const check = read.state === "ok" ? read.data.check : null;
  // Launch's line links here (`#can-it-run`): taken once the report is there, after the page's heading
  const hash = useRouterState({ select: (s) => s.location.hash });
  const at = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hash !== ANCHOR || read.state === "loading") return;
    at.current?.scrollIntoView?.();
    at.current?.focus();
  }, [hash, read.state]);
  const counts: [number, string, "ok" | "warn" | "danger"][] = check
    ? [
        [check.launch_values.length, "set at launch", "ok"],
        [check.overlay.length, check.overlay.length === 1 ? "overlay" : "overlays", "warn"],
        [check.unsupported.length, check.unsupported.length === 1 ? "blocker" : "blockers", "danger"],
      ]
    : [];
  return (
    <div ref={at} id={ANCHOR} tabIndex={-1} className="sp-ck-anchor">
      <SectionCard
        title="Can it run here?"
        icon={check?.unsupported.length ? "cross" : check?.overlay.length ? "warn" : check ? "check" : "info"}
        section="catalog"
        className="sp-ck"
        collapsible
        actions={
          check && (
            <>
              {check.overlay.length + check.unsupported.length === 0 && <Tag tone="ok">No blocker found</Tag>}
              {counts.filter(([n]) => n > 0).map(([n, word, tone]) => <Tag key={word} tone={tone}>{`${n} ${word}`}</Tag>)}
            </>
          )
        }
      >
        {read.state === "loading" ? (
          <SkeletonRows rows={3} height={24} label="Loading the check report" />
        ) : read.state === "failed" ? (
          // not ErrorPanel: the Parameters card below already has a Retry, and two would read the same
          <div role="alert" className="sp-ck-col">
            <p>Could not read the pipeline: {read.text}</p>
            <Button variant="default" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : check ? (
          <Report check={check} />
        ) : (
          <div className="sp-ck-col sp-ck-unchecked">
            <p>This version was not checked.</p>
            <Button variant="default" onClick={onRetry}>
              Check this version
            </Button>
            <p className="sp-muted">
              Same as <span className="sp-mono">{`spectio check ${location}${revision ? ` --rev ${revision}` : ""}`}</span>
            </p>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
