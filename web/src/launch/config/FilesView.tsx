import { Button } from "@mantine/core";
import { type Ref, useState } from "react";
import type { ConfigLayer, ConfigPreview } from "../../api";
import { Icon } from "../../icons";
import { copyText } from "../../runs/CopyMenu";
import { EngineMark } from "../../shell/EngineMark";
import { EmptyState } from "../../shell/States";
import { Tag } from "../../shell/ui";
import { CodeEditor, CodeView, EditBadge, LayerMark, engineWord, rowsOf, strongestFirst } from "./parts";

// Files, the expert view of config layers (board frame f): every file the engine reads, strongest on
// top, each Editable or Read-only with who may edit it and why; the selected one's text with line
// numbers (this run's own file as an editor); the effective config the engine resolves; and the rule
// that Spectio never edits a file it does not own.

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
  editorRef: Ref<HTMLTextAreaElement>;
}

/** The id the viewer uses for the effective config, which is not a layer. */
export const EFFECTIVE = "effective";

/** The marks on a file's lines: what breaks a rule, what the cluster replaces. */
function marksOf(preview: ConfigPreview, layer: ConfigLayer) {
  const marks: Record<number, { tone: "del" | "lose"; note: string }> = {};
  for (const c of preview.conflicts) if (c.layer_id === layer.id && c.line) marks[c.line] = { tone: "lose", note: "replaced" };
  for (const v of preview.violations) if (v.layer_id === layer.id && v.line) marks[v.line] = { tone: "del", note: "not allowed" };
  return marks;
}

export function FilesView({ preview, selected, onSelect, focusLine, saved, draft, onDraft, onSave, onHelper, editorRef }: Props) {
  const engine = engineWord(preview.engine);
  const layers = strongestFirst(preview);
  const effective = selected === EFFECTIVE;
  const layer = layers.find((l) => l.id === selected) ?? layers[0];
  const runFile = !effective && layer.group === "run" && layer.editable;
  const open = (id: string) => (onSelect(id), document.getElementById("cfg-viewer")?.scrollIntoView?.({ block: "nearest" }));
  const dirty = draft !== saved;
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
                  <span className="cfg-frow-file">{l.file}</span>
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
              <Tag icon="lock">Read-only</Tag>
            </div>
            <p className="sp-muted">{`What ${engine} will use: one generated file, the ${preview.effective.produced_by} output.`}</p>
            {preview.effective.text ? <CodeView label="Effective config" rows={rowsOf(preview.effective.text)} /> : <p className="sp-alert">{preview.effective.error ?? "Not produced."}</p>}
          </>
        ) : (
          <>
        <div className="cfg-viewer-head">
          <LayerMark layer={layer} />
          <h4 className="cfg-viewer-file">{layer.file}</h4>
          <EditBadge layer={layer} />
          {runFile && dirty && <Tag tone="brand">Editing</Tag>}
        </div>
        {runFile ? (
          <>
            <CodeEditor id="cfg-run-text" value={draft} onChange={onDraft} label={`This run's config, ${layer.file}`} editorRef={editorRef} />
            <div className="cfg-viewer-foot">
              {preview.effective.error ? <Tag tone="danger" icon="alert">Not valid</Tag> : <Tag tone="ok" icon="check">Valid</Tag>}
              <span className="sp-muted sp-grow">You can edit this file. It applies to this run only.</span>
              <Button variant="default" size="xs" leftSection={<Icon name="sliders" size="button" />} onClick={onHelper}>
                Change a resource
              </Button>
              {dirty && (
                <Button variant="default" size="xs" onClick={() => onDraft(saved)}>
                  Cancel
                </Button>
              )}
              <Button variant="light" size="xs" disabled={!dirty} onClick={onSave}>
                Save
              </Button>
            </div>
            {preview.effective.error && <p className="sp-alert">{preview.effective.error}</p>}
          </>
        ) : layer.text ? (
          <>
            <CodeView label={layer.file} rows={rowsOf(layer.text, marksOf(preview, layer))} focusLine={focusLine} />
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
        <span className="cfg-frow-file">Effective config</span>
        <span className="cfg-frow-line">
          {error ?? `what ${engineWord(preview.engine)} will use · ${produced_by} output · read-only`}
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
