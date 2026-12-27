import { Button } from "@mantine/core";
import { type Ref, useEffect, useRef, useState } from "react";
import { type ConfigLevel, type ConfigPreview, type ConfigRule, type ConfigViolation, getConfigRules } from "../../api";
import { Icon } from "../../icons";
import { Disclosure } from "../../runs/Disclosure";
import { PillTabs } from "../../runs/RunVisuals";
import "../../runs/run-c.css";
import { ErrorPanel, SkeletonRows } from "../../shell/States";
import { SectionCard, Tag } from "../../shell/ui";
import { FilesView } from "./FilesView";
import { CodeEditor } from "./CodeEditor";
import { CommandLine, LEVELS, LayerMark, LevelChip, LevelOrder, LinePreview, Locked, Token } from "./parts";
import { ResourceHelper } from "./ResourceHelper";
import type { ConfigState } from "./useConfigPreview";
import "./config.css";

// Config layers at Launch › Where & resources (board Proposal-ConfigSimple, frames a, b, d, e, f):
// the result first ("What the engine will use", each line's level and lock, the conflicts), the
// detail on demand (the three levels, their text, the files and the command), the Files view for
// experts, and a blocked launch that quotes the rule it breaks. Result or Files is remembered for
// the viewer.

type View = "result" | "files";
const VIEW_KEY = "spectio-config-view";

function rememberedView(): View {
  try {
    return window.localStorage.getItem(VIEW_KEY) === "files" ? "files" : "result";
  } catch {
    return "result";
  }
}
function rememberView(view: View) {
  try {
    window.localStorage.setItem(VIEW_KEY, view);
  } catch {
    // storage blocked: the choice lasts for this page only
  }
}

/** The summary lines a violation makes wrong: its file's lines that show the refused value. */
const breaks = (v: ConfigViolation, line: ConfigPreview["summary"][number]) =>
  line.layer_id === v.layer_id && new RegExp(`(^|\\W)${v.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\W|$)`).test(line.value);

export function ConfigSection({ config, compute }: { config: ConfigState; compute: string | null }) {
  const { preview, error, loading } = config;
  const [view, setView] = useState<View>(rememberedView);
  const [detail, setDetail] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const [draft, setDraft] = useState(config.text);
  const [helper, setHelper] = useState(false);
  const [rules, setRules] = useState<ConfigRule[] | null>(null);
  const [editNow, setEditNow] = useState(0);
  const detailHead = useRef<HTMLHeadingElement>(null);
  useEffect(() => setDraft(config.text), [config.text]);
  useEffect(() => {
    if (detail) detailHead.current?.focus();
  }, [detail]);
  useEffect(() => {
    if (!helper || !compute || !preview) return;
    const controller = new AbortController();
    getConfigRules(compute, preview.engine, controller.signal).then(
      (found) => setRules(found.rules),
      () => controller.signal.aborted || setRules(null),
    );
    return () => controller.abort();
  }, [helper, compute, preview?.engine]);

  const show = (next: View) => {
    setView(next);
    rememberView(next);
  };
  const runLayer = preview?.layers.find((l) => l.group === "run");
  const openFile = (id: string | undefined, line: number | null = null) => {
    show("files");
    if (id) setSelected(id);
    setFocusLine(line);
  };
  const changeForRun = () => {
    openFile(runLayer?.id);
    setEditNow((n) => n + 1);
  };

  const tabs = (
    <PillTabs<View>
      id="cfg-view"
      label="Config view"
      value={view}
      onChange={show}
      tabs={[
        { key: "result", label: "Result", icon: "list" },
        { key: "files", label: "Files", icon: "fileCode" },
      ]}
    />
  );
  let body;
  if (!preview) {
    body = error ? (
      <ErrorPanel onRetry={config.refresh}>{`The config could not be checked: ${error}`}</ErrorPanel>
    ) : (
      <SkeletonRows rows={4} label="Checking the config…" />
    );
  } else {
    body = (
      <div role="tabpanel" id={`cfg-view-panel-${view}`} aria-labelledby={`cfg-view-${view}`} className="cfg-panel" aria-busy={loading || undefined}>
        {preview.blocked && preview.violations[0] && (
          <Blocked
            preview={preview}
            violation={preview.violations[0]}
            onShow={(v) => openFile(v.layer_id, v.line)}
            onOpen={(id) => (id === runLayer?.id ? changeForRun() : openFile(id))}
          />
        )}
        {error && <p className="sp-alert">{`Not checked again: ${error}`}</p>}
        {view === "files" ? (
          <>
            <FilesView
              preview={preview}
              selected={selected ?? runLayer?.id ?? preview.layers[preview.layers.length - 1].id}
              onSelect={(id) => (setSelected(id), setFocusLine(null))}
              focusLine={focusLine}
              saved={config.text}
              draft={draft}
              onDraft={setDraft}
              onSave={() => config.setText(draft)}
              onHelper={() => setHelper(true)}
              focusKey={editNow}
            />
            <p className="cfg-note" data-tone="ok">
              <strong>Spectio never edits a file it does not own:</strong> the pipeline's, yours on the cluster or your home config. It adds its own layers on top
              {runLayer ? (
                <>
                  {", such as "}
                  <Token kind="file">{runLayer.file}</Token>.
                </>
              ) : (
                "."
              )}
            </p>
          </>
        ) : detail ? (
          <Detail preview={preview} onBack={() => setDetail(false)} headRef={detailHead} />
        ) : (
          <Result preview={preview} onChange={changeForRun} onDetail={() => setDetail(true)} />
        )}
      </div>
    );
  }
  return (
    <SectionCard
      id="launch-config"
      icon="layers"
      section="launch"
      title="Config"
      description="What the engine will use, and the files it reads"
      actions={
        <>
          <span className="sp-muted cfg-remembered">Remembered for you</span>
          {tabs}
        </>
      }
    >
      {body}
      {preview && runLayer && (
        <ResourceHelper
          opened={helper}
          onClose={() => setHelper(false)}
          engine={preview.engine}
          text={draft}
          onInsert={setDraft}
          rules={rules}
          locked={preview.summary.filter((s) => s.locked)}
          target={firstTarget(preview)}
          file={runLayer.file}
        />
      )}
    </SectionCard>
  );
}

/** The process or rule the helper offers first: the first one a file of the stack names. */
function firstTarget(preview: ConfigPreview): string {
  const pattern = preview.engine === "nextflow" ? /withName:\s*['"]?([\w:*]+)/ : /^ {2}([a-z_]\w*):/m;
  for (const l of [...preview.layers].reverse()) {
    const found = l.text && pattern.exec(l.text);
    if (found) return found[1];
  }
  return "";
}

/** (a) What the engine will use: one line per key, its level and lock, then the conflicts. */
function Result({ preview, onChange, onDetail }: { preview: ConfigPreview; onChange: () => void; onDetail: () => void }) {
  return (
    <>
      <div className="cfg-result" data-blocked={preview.blocked || undefined}>
        <div className="cfg-result-head">
          <h4 className="cfg-result-title">What the engine will use</h4>
          {preview.blocked ? (
            <Tag tone="danger" icon="cross">
              Blocked
            </Tag>
          ) : (
            <Tag tone="ok" icon="check">
              Checked
            </Tag>
          )}
        </div>
        <dl className="cfg-lines">
          {preview.summary.map((s) => {
            const broken = preview.violations.some((v) => breaks(v, s));
            return (
              <div key={s.key} className="cfg-line" data-broken={broken || undefined}>
                <dt>{s.label}</dt>
                <dd className="cfg-line-value">{s.value}</dd>
                <dd className="cfg-line-src">
                  {broken && <span className="sp-sr">Not allowed. </span>}
                  {s.locked && <Locked what={s.label} />}
                  <LevelChip level={s.level} />
                </dd>
              </div>
            );
          })}
        </dl>
        <LevelOrder note="the later one wins" />
      </div>
      {preview.conflicts.map((c) => (
        <p key={c.message} className="cfg-note" data-tone="warn">
          {c.message}
        </p>
      ))}
      <div className="cfg-actions">
        <Button variant="light" leftSection={<Icon name="pencil" size="button" />} onClick={onChange}>
          Change for this run
        </Button>
        <Button variant="default" rightSection={<Icon name="chevronRight" size="button" />} onClick={onDetail}>
          See the detail
        </Button>
      </div>
    </>
  );
}

/** (b) The three levels, strongest first, each with its lines and its text behind Show text; then
 * the files Spectio writes, with their sha, and the command. */
function Detail({ preview, onBack, headRef }: { preview: ConfigPreview; onBack: () => void; headRef: Ref<HTMLHeadingElement> }) {
  const own = preview.layers.filter((l) => ["spectio", "cluster", "pipeline", "run"].includes(l.group) && !l.empty);
  return (
    <div className="cfg-detail">
      <div className="cfg-detail-head">
        <Button variant="default" size="xs" leftSection={<Icon name="chevronLeft" size="button" />} onClick={onBack}>
          Summary
        </Button>
        <h4 ref={headRef} tabIndex={-1} className="cfg-result-title">
          The detail
        </h4>
      </div>
      <p className="sp-muted">The level on top wins over the ones below.</p>
      {LEVELS.map((level) => (
        <Level key={level} preview={preview} level={level} />
      ))}
      <h5 className="cfg-sub">Files and command</h5>
      <ul className="cfg-filelist" aria-label="Files Spectio writes">
        {own.map((l) => (
          <li key={l.id}>
            <LayerMark layer={l} />
            <Token kind={l.file.startsWith("-") ? "profile" : "file"}>{l.file}</Token>
            {l.sha && <span className="cfg-sha">{l.sha}</span>}
          </li>
        ))}
      </ul>
      {preview.command && <CommandLine command={preview.command} />}
    </div>
  );
}

function Level({ preview, level }: { preview: ConfigPreview; level: ConfigLevel }) {
  // weakest first, as the files are passed; the admin rules are the lock, not a file of their own
  const layers = preview.layers.filter((l) => l.level === level);
  const lines = preview.summary.filter((s) => s.level === level);
  const texts = layers.filter((l) => l.text);
  return (
    <section className="cfg-levelcard" data-level={level === "This run" ? "run" : level.toLowerCase()} aria-label={level}>
      <div className="cfg-levelcard-head">
        <LevelChip level={level} />
        <span className="sp-grow" />
        {layers
          .filter((l) => l.group !== "admin")
          .map((l) => (
            <LayerMark key={l.id} layer={l} />
          ))}
        {(lines.some((s) => s.locked) || layers.some((l) => l.group === "admin")) && <Locked what={level} />}
      </div>
      <p className="sp-muted">{layers.map((l) => l.origin).join(" · ") || "No file at this level"}</p>
      {lines.length > 0 ? (
        <dl className="cfg-pairs">
          {lines.map((s) => (
            <div key={s.key}>
              <dt>{s.label}</dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="cfg-nothing">{level === "This run" ? "Nothing changed for this run." : "Nothing set at this level."}</p>
      )}
      {texts.length > 0 && (
        <Disclosure label="Show text" name={`Show the text of ${level}`}>
          {texts.map((l) => (
            <CodeEditor key={l.id} readOnly engine={preview.engine} label={`${l.file}, read-only`} value={l.text!} />
          ))}
        </Disclosure>
      )}
    </section>
  );
}

/** (d) The launch is blocked: the rule broken, in words, the line that breaks it, and where to change it. */
function Blocked({ preview, violation: v, onShow, onOpen }: { preview: ConfigPreview; violation: ConfigViolation; onShow: (v: ConfigViolation) => void; onOpen: (id: string) => void }) {
  const layer = preview.layers.find((l) => l.id === v.layer_id);
  const line = v.line && layer?.text ? layer.text.split("\n")[v.line - 1] : null;
  const where = layer?.group === "run" ? "this run's text" : layer?.group === "pipeline" ? "Run settings" : null;
  return (
    <>
      <div className="launch-banner cfg-blocked" role="alert">
        <Icon name="alert" />
        <div className="cfg-blocked-text">
          <p className="cfg-blocked-title">{`Launch blocked. ${v.message}`}</p>
          <p>
            {`Allowed: ${v.allowed}. `}
            {where && layer ? (
              <>
                {"Change it in "}
                <Token kind="file">{layer.file}</Token>
                {` (${where})`}
              </>
            ) : (
              "Change it"
            )}
            {" or ask your admin."}
          </p>
          <div className="cfg-actions">
            <Button id="launch-config-blocked" variant="light" size="xs" leftSection={<Icon name="eye" size="button" />} onClick={() => onShow(v)}>
              Show the line
            </Button>
            {where && layer && (
              <Button variant="default" size="xs" onClick={() => onOpen(layer.id)}>
                {layer.group === "run" ? "Change for this run" : "Open Run settings"}
              </Button>
            )}
          </div>
        </div>
      </div>
      {line !== null && layer && (
        <div className="cfg-blocked-line">
          <p className="cfg-frow-line">
            <Token kind="file">{layer.file}</Token> {layer.origin}
          </p>
          <LinePreview label="The line that breaks the rule" n={v.line} text={line} tone="del" note="not allowed" />
        </div>
      )}
    </>
  );
}
