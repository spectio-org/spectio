import { Button } from "@mantine/core";
import { useEffect, useState } from "react";
import { type ConfigDiagnostic, type ConfigLayer, type ConfigPreview, formatConfig, lintConfig } from "../../api";
import { Icon } from "../../icons";
import { copyText } from "../../runs/CopyMenu";
import { EngineMark } from "../../shell/EngineMark";
import { EmptyState } from "../../shell/States";
import { Tag } from "../../shell/ui";
import { CodeEditor } from "./CodeEditor";
import { EditBadge, LayerMark, LayerName, Token, engineWord, strongestFirst } from "./parts";

// Files, the expert view of config layers (board frame f): every file the engine reads, strongest on
// top, each Editable or Read-only; the selected one in the editor (this run's own file editable, with
// lint on every edit and Format; every other file read-only); the effective config the engine
// resolves; and the rule that Spectio never edits a file it does not own.

interface Props {
  preview: ConfigPreview;
  selected: string;
  onSelect: (id: string) => void;
  /** A line to show in the selected file: a violation's. */
  focusLine: number | null;
  /** This run's text as saved, its draft and their setters. */
  saved: string;
  draft: string;
  onDraft: (text: string) => void;
  onSave: () => void;
  onHelper: () => void;
  /** Focuses this run's editor each time it changes. */
  focusKey: number;
}

/** The id the viewer uses for the effective config, which is not a layer. */
export const EFFECTIVE = "effective";

/** A file's own diagnostics, with the rule it breaks and the lines the cluster replaces. */
function diagnosticsOf(preview: ConfigPreview, layer: ConfigLayer): ConfigDiagnostic[] {
  const whole = (line: number, severity: ConfigDiagnostic["severity"], message: string) => ({ line, col: 1, end_col: 1, severity, message });
  return [
    ...(layer.diagnostics ?? []),
    ...preview.violations.filter((v) => v.layer_id === layer.id && v.line).map((v) => whole(v.line!, "error", `Not allowed: ${v.message}`)),
    ...preview.conflicts.filter((c) => c.layer_id === layer.id && c.line).map((c) => whole(c.line!, "warning", c.message)),
  ];
}

/** This run's draft linted 400 ms after the last edit; null until asked, or when the server has no lint. */
function useLint(engine: ConfigPreview["engine"], text: string, saved: string): [ConfigDiagnostic[] | null, (d: ConfigDiagnostic[]) => void] {
  const [found, setFound] = useState<ConfigDiagnostic[] | null>(null);
  useEffect(() => {
    if (text === saved && found === null) return; // the preview's own diagnostics stand for the saved text
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        lintConfig(engine, text, controller.signal).then(
          (r) => setFound(r.diagnostics),
          () => undefined, // no lint on this server: the preview's diagnostics stay
        ),
      400,
    );
    return () => (clearTimeout(timer), controller.abort());
  }, [engine, text]);
  return [found, setFound];
}

export function FilesView({ preview, selected, onSelect, focusLine, saved, draft, onDraft, onSave, onHelper, focusKey }: Props) {
  const engine = engineWord(preview.engine);
  const layers = strongestFirst(preview);
  const effective = selected === EFFECTIVE;
  const layer = layers.find((l) => l.id === selected) ?? layers[0];
  const runFile = !effective && layer.group === "run" && layer.editable;
  const runLayer = layers.find((l) => l.group === "run");
  const dirty = draft !== saved;
  const [linted, setLinted] = useLint(preview.engine, draft, saved);
  const [formatting, setFormatting] = useState<string | null>(null);
  const open = (id: string) => (onSelect(id), document.getElementById("cfg-viewer")?.scrollIntoView?.({ block: "nearest" }));
  const runDiagnostics = linted ?? (runLayer ? diagnosticsOf(preview, runLayer) : []);
  const errors = runDiagnostics.filter((d) => d.severity === "error").length;

  async function format() {
    setFormatting(null);
    try {
      const done = await formatConfig(preview.engine, draft);
      setLinted(done.diagnostics);
      if (!done.diagnostics.some((d) => d.severity === "error")) onDraft(done.text); // on errors the text stays
    } catch (e) {
      setFormatting(`Not formatted: ${(e as Error).message}`);
    }
  }

  return (
    <div className="cfg-files">
      <div className="cfg-files-side">
        <div className="cfg-files-title">
          <EngineMark engine={preview.engine} named />
          <h4>{preview.engine === "nextflow" ? "Files for Nextflow" : "Profiles for Snakemake"}</h4>
          <span className="sp-muted">strongest on top</span>
        </div>
        <ul className="cfg-stack" aria-label={`Files for ${engine}, strongest on top`}>
          {layers.map((l) => (
            <li key={l.id}>
              <button type="button" className="cfg-frow" aria-current={(!effective && l.id === layer.id) || undefined} aria-controls="cfg-viewer" onClick={() => open(l.id)}>
                <LayerMark layer={l} />
                <span className="cfg-frow-text">
                  <span className="cfg-frow-file">
                    <LayerName layer={l} />
                  </span>
                  <span className="cfg-frow-line">{l.origin}</span>
                  {!effective && l.id === layer.id && <span className="cfg-frow-line">{l.why}</span>}
                </span>
                <span className="cfg-frow-side">
                  <EditBadge layer={l} />
                  {l.changed_since_last_run ? <span className="cfg-changed">changed since last run</span> : l.sha && <span className="cfg-sha">{l.sha}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Effective preview={preview} current={effective} onOpen={() => open(EFFECTIVE)} />
      </div>
      <div className="cfg-viewer" id="cfg-viewer">
        {effective ? (
          <>
            <div className="cfg-viewer-head">
              <h4 className="cfg-viewer-file">Effective config</h4>
              <Token kind="param">{preview.effective.produced_by}</Token>
              <Tag icon="lock">Read-only</Tag>
            </div>
            <p className="sp-muted">{`What ${engine} will use: one generated file, read-only.`}</p>
            {preview.effective.text ? (
              <CodeEditor readOnly engine={preview.engine} value={preview.effective.text} label="Effective config, read-only" />
            ) : (
              <p className="sp-alert">{preview.effective.error ?? "Not produced."}</p>
            )}
          </>
        ) : (
          <>
            <div className="cfg-viewer-head">
              <LayerMark layer={layer} />
              <h4 className="cfg-viewer-file">
                {layer.group === "admin" ? layer.file : <Token kind={layer.file.startsWith("-") ? "profile" : "file"}>{layer.file}</Token>}
              </h4>
              <EditBadge layer={layer} />
              {runFile && dirty && <Tag tone="brand">Editing</Tag>}
            </div>
            {runFile ? (
              <>
                <CodeEditor
                  id="cfg-run-text"
                  engine={preview.engine}
                  value={draft}
                  onChange={onDraft}
                  label={`This run's config, ${layer.file}`}
                  diagnostics={runDiagnostics}
                  focusKey={focusKey}
                  focusLine={focusLine}
                />
                <div className="cfg-viewer-state">
                  {errors ? <Tag tone="danger" icon="alert">{errors === 1 ? "1 error" : `${errors} errors`}</Tag> : <Tag tone="ok" icon="check">Valid</Tag>}
                  <span className="sp-muted">It applies to this run only.</span>
                </div>
                <div className="cfg-viewer-foot">
                  <Button variant="default" size="xs" leftSection={<Icon name="wrap" size="button" />} onClick={() => void format()} disabled={!draft.trim()}>
                    Format
                  </Button>
                  <Button variant="default" size="xs" leftSection={<Icon name="sliders" size="button" />} onClick={onHelper}>
                    Change a resource
                  </Button>
                  <span className="sp-grow" />
                  {dirty && (
                    <Button variant="default" size="xs" onClick={() => onDraft(saved)}>
                      Cancel
                    </Button>
                  )}
                  <Button variant="light" size="xs" disabled={!dirty} onClick={onSave}>
                    Save
                  </Button>
                </div>
                {formatting && <p className="sp-alert">{formatting}</p>}
              </>
            ) : layer.text ? (
              <>
                <CodeEditor readOnly engine={preview.engine} value={layer.text} label={`${layer.file}, read-only`} diagnostics={diagnosticsOf(preview, layer)} focusLine={focusLine} />
                <p className="sp-muted">{layer.editable ? `${layer.editable_by ?? "Its owners"} can edit this file.` : `Read-only here${layer.editable_by ? `: ${layer.editable_by} edit it` : ""}.`}</p>
              </>
            ) : (
              <EmptyState icon="file">{layer.empty ? "Empty: nothing is set in this file." : `Read from ${layer.path ?? "the cluster"}; its text is not shown here.`}</EmptyState>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The config the engine resolves, read-only: opened in the viewer, copied or downloaded. */
function Effective({ preview, current, onOpen }: { preview: ConfigPreview; current: boolean; onOpen: () => void }) {
  const [said, setSaid] = useState<string | null>(null);
  const { text, produced_by, error } = preview.effective;
  const name = preview.engine === "nextflow" ? "effective.config" : "effective-profile.yaml";
  const copy = () =>
    copyText(text ?? "")
      .then(() => setSaid("Copied"))
      .catch(() => setSaid("Could not copy: the browser gave no clipboard"));
  const download = () => {
    const url = URL.createObjectURL(new Blob([text ?? ""], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="cfg-effective" data-current={current || undefined}>
      <button type="button" className="cfg-effective-text" aria-current={current || undefined} aria-controls="cfg-viewer" onClick={onOpen}>
        <span className="cfg-frow-file">
          Effective config <Token kind="file">{name}</Token>
        </span>
        <span className="cfg-frow-line">
          {error ?? (
            <>
              {`what ${engineWord(preview.engine)} will use · `}
              <Token kind="param">{produced_by}</Token>
              {" output · read-only"}
            </>
          )}
        </span>
      </button>
      <div className="cfg-effective-actions">
        <Button variant="default" size="xs" leftSection={<Icon name="copy" size="button" />} disabled={!text} onClick={copy} aria-label="Copy the effective config">
          Copy
        </Button>
        <Button variant="default" size="xs" leftSection={<Icon name="download" size="button" />} disabled={!text} onClick={download} aria-label="Download the effective config">
          Download
        </Button>
      </div>
      <span role="status" className="cfg-effective-said">
        {said}
      </span>
    </div>
  );
}
