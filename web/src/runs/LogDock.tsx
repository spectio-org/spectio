import { SegmentedControl } from "@mantine/core";
import { useEffect, useId, useState } from "react";
import { type ApiError, type LogSource, type RunState, getLog } from "../api";
import { Icon } from "../icons";
import { useFrames } from "../live";
import { LogViewer, ToolButton } from "./LogViewer";
import { isTerminal } from "./stateWord";

// The run's log as a docked, collapsible panel at the bottom of the page (direction A "Ops
// console"): open while the run is active, collapsed once it has ended, whichever tab is shown.
// The header is one native button with aria-expanded. The text is read only while the panel is
// open, again on each frame of an active run; the Logs tab keeps the full view.

export function LogDock({
  runId,
  state,
  sources,
  onOpenLogs,
}: {
  runId: string;
  state: RunState;
  sources: { source: LogSource; label: string }[];
  /** Open the Logs tab on this source. */
  onOpenLogs: (source: LogSource) => void;
}) {
  const ended = isTerminal(state);
  // the viewer's own choice wins; before it, open while running and collapsed once ended
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? !ended;
  const [source, setSource] = useState<LogSource>("engine");
  const [text, setText] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [frames, setFrames] = useState(0);
  const body = useId();
  useFrames(() => setFrames((n) => n + 1), runId, open && !ended);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setFailure(null);
    getLog(runId, source, controller.signal)
      .then(setText)
      .catch((e: ApiError) => {
        if (controller.signal.aborted) return;
        setText(null);
        setFailure(e.status === 404 ? "Not written yet." : `Could not read it: ${e.message}`);
      });
    return () => controller.abort();
  }, [runId, source, open, frames]);
  const label = sources.find((l) => l.source === source)?.label ?? "Log";
  return (
    <section className="sp-logdock" data-open={open} aria-label="Run log">
      <div className="sp-logdock-head">
        <button type="button" className="sp-logdock-toggle" aria-expanded={open} aria-controls={body} onClick={() => setChosen(!open)}>
          <Icon name="chevronDown" />
          <span>Log</span>
          <span className="sp-muted">{open ? label : ended ? "collapsed, the run has ended" : "collapsed"}</span>
        </button>
        {open && (
          <>
            <SegmentedControl size="xs" aria-label="Log source" value={source} onChange={(v) => setSource(v as LogSource)} data={sources.map((l) => ({ value: l.source, label: l.label }))} />
            <ToolButton label="Open the full log" icon="arrowRight" onClick={() => onOpenLogs(source)} />
          </>
        )}
      </div>
      <div id={body} className="sp-logdock-body" hidden={!open}>
        {open && (
          <LogViewer
            text={text}
            label={label}
            placeholder={failure ? <p className="sp-muted">{failure}</p> : undefined}
          />
        )}
      </div>
    </section>
  );
}
