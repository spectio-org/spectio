import { Button, SegmentedControl, TextInput } from "@mantine/core";
import { useState } from "react";
import { type Compute, type Engine, type EngineSettingsBody, type EngineSettingsItem, getEngineSettings, putEngineSettings } from "../api";
import { label as labelOf } from "../environments/fields";
import { Icon } from "../icons";
import { CodeEditor } from "../launch/config/CodeEditor";
import { Token } from "../launch/config/parts";
import { Ago } from "../shell/Ago";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";
import { EngineTabs, LevelLine, LintBar, ProblemWords, type SaveProblem, engineName, saveProblem, useLintFormat, useStored } from "./layerKit";
import { tabIds } from "./Tabs";

// Compute › Engine settings (api §5.14 layer 1, board Proposal-ConfigLayers frame c): per engine, the
// compute admins' text in the engine's own language, or a path on the cluster that Spectio snapshots
// at each launch. Saved whole over If-Match; the file at a path is never edited here.

const FILE: Record<Engine, string> = { nextflow: "1-engine.config", snakemake: "1-engine/config.yaml" };
const SHA_SHOWN = 12;

export function EngineSettingsTab({ compute, engine, onEngine }: { compute: Compute; engine: Engine; onEngine: (engine: Engine) => void }) {
  const ids = tabIds("engine-settings", engine);
  return (
    <>
      <EngineTabs base="engine-settings" label={`Engine settings of ${labelOf(compute)}, by engine`} value={engine} onChange={onEngine} />
      <div role="tabpanel" id={ids.panel} aria-labelledby={ids.tab} className="sp-ctab-panel">
        <EngineSettingsCard key={engine} compute={compute} engine={engine} />
      </div>
    </>
  );
}

function EngineSettingsCard({ compute, engine }: { compute: Compute; engine: Engine }) {
  const { stored, reload, set } = useStored((signal) => getEngineSettings(compute.name, engine, signal), `${compute.name}/${engine}`);
  const [said, setSaid] = useState("");
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const word = engineName(engine);
  const again = () => (setProblem(null), reload());
  return (
    <SectionCard
      title={`Engine settings · ${word}`}
      icon="braces"
      section="environments"
      description={
        <>
          {`What ${word} reads first on this compute, as `}
          <Token kind="file">{FILE[engine]}</Token>
        </>
      }
      error={problem && (problem.text || problem.stale) ? <ProblemWords problem={problem} onReload={again} /> : null}
    >
      <p role="status" className="sp-sr">
        {said}
      </p>
      <LevelLine level="Cluster">level: applies to every pipeline run on this compute.</LevelLine>
      {stored.state === "loading" ? (
        <SkeletonRows rows={2} height={96} label={`Loading the ${word} settings…`} />
      ) : stored.state === "failed" ? (
        <ErrorPanel onRetry={reload}>{`The ${word} settings could not be read. ${stored.text}`}</ErrorPanel>
      ) : (
        <EngineForm
          key={stored.data.etag}
          compute={compute}
          engine={engine}
          saved={stored.data}
          fields={problem?.fields ?? {}}
          onSaved={(data) => (set(data), setProblem(null), setSaid(`Saved the ${word} settings`))}
          onProblem={setProblem}
        />
      )}
    </SectionCard>
  );
}

const SHOWN_FIELDS = new Set(["text", "path"]);

function EngineForm({
  compute,
  engine,
  saved,
  fields,
  onSaved,
  onProblem,
}: {
  compute: Compute;
  engine: Engine;
  saved: EngineSettingsItem;
  fields: Record<string, string>;
  onSaved: (data: EngineSettingsItem) => void;
  onProblem: (problem: SaveProblem | null) => void;
}) {
  const [mode, setMode] = useState(saved.mode);
  const [text, setText] = useState(saved.text);
  const [path, setPath] = useState(saved.path ?? "");
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const lint = useLintFormat(engine, text, setText);
  const word = engineName(engine);
  const dirty = mode !== saved.mode || (mode === "text" ? text !== saved.text : path !== (saved.path ?? ""));
  const pathError = mode !== "path" ? null : !path ? (tried ? "Give the file's absolute path on the cluster" : null) : path.startsWith("/") ? null : "An absolute path starts with /";

  const body = (): EngineSettingsBody =>
    mode === "text"
      ? { mode, text, path: null, snapshot_sha: null, snapshot_at: null }
      : // a new path has no snapshot yet: the next launch takes one
        { mode, text: "", path, ...(path === saved.path ? { snapshot_sha: saved.snapshot_sha, snapshot_at: saved.snapshot_at } : { snapshot_sha: null, snapshot_at: null }) };
  const save = () => {
    setTried(true);
    if (mode === "path" && (!path || pathError)) return;
    setSending(true);
    onProblem(null);
    putEngineSettings(compute.name, engine, body(), saved.etag)
      .then(onSaved, (e) => onProblem(saveProblem(e, (f) => SHOWN_FIELDS.has(f))))
      .finally(() => setSending(false));
  };
  const cancel = () => (setMode(saved.mode), setText(saved.text), setPath(saved.path ?? ""), setTried(false), onProblem(null));

  return (
    <form className="sp-layer-form" onSubmit={(e) => (e.preventDefault(), save())} noValidate>
      <SegmentedControl
        className="sp-layer-mode"
        aria-label={`Where the ${word} settings come from`}
        radius="xl"
        value={mode}
        onChange={(v) => setMode(v as EngineSettingsItem["mode"])}
        data={[
          { value: "text", label: "Text" },
          { value: "path", label: "Path on the cluster" },
        ]}
      />
      {mode === "text" ? (
        <div className="sp-layer-editor">
          {!text && !saved.text && <p className="sp-env-hint">Empty: nothing is set at the cluster level yet, so the engine's own defaults apply.</p>}
          <CodeEditor id={`engine-text-${engine}`} engine={engine} value={text} onChange={setText} label={`${word} settings of ${labelOf(compute)}, ${FILE[engine]}`} diagnostics={lint.diagnostics} />
          {fields.text && <p className="sp-alert">{fields.text}</p>}
          <LintBar diagnostics={lint.diagnostics} onFormat={() => void lint.format()} canFormat={!!text.trim()} />
          {lint.formatError && <p className="sp-alert">{lint.formatError}</p>}
        </div>
      ) : (
        <div className="sp-layer-path">
          <TextInput
            label="Path on the cluster"
            description="The file itself is read-only here: edit it on the cluster."
            inputWrapperOrder={["label", "input", "description", "error"]}
            placeholder={engine === "nextflow" ? "/g/mylab/nf/cluster.config" : "/g/mylab/smk/profile/config.yaml"}
            value={path}
            onChange={(e) => setPath(e.currentTarget.value)}
            error={pathError ?? fields.path}
          />
          <dl className="sp-layer-snapshot">
            <div>
              <dt>Last snapshot</dt>
              <dd>
                {saved.mode === "path" && saved.snapshot_sha ? (
                  <>
                    <Tag icon="lock">
                      <span className="sp-mono">{saved.snapshot_sha.slice(0, SHA_SHOWN)}</span>
                      <span className="sp-sr">{` (sha256 ${saved.snapshot_sha})`}</span>
                    </Tag>
                    <Ago iso={saved.snapshot_at} />
                  </>
                ) : (
                  <span className="sp-env-hint">None yet: the next launch takes one.</span>
                )}
              </dd>
            </div>
          </dl>
          <p className="sp-layer-reads">
            <Icon name="eye" />
            Spectio reads it at each launch and warns you when it changed.
          </p>
        </div>
      )}
      <div className="sp-form-bar">
        <p className="sp-env-hint">Applies to the next runs, not to running ones.</p>
        <div className="sp-actions">
          {dirty && (
            <Button variant="default" onClick={cancel}>
              Cancel
            </Button>
          )}
          <Button type="submit" variant="filled" leftSection={<Icon name="check" />} loading={sending} disabled={!dirty}>
            {`Save ${word} settings`}
          </Button>
        </div>
      </div>
    </form>
  );
}
