// Adapted from depictio depictio/viewer/src/admin/BulkDeleteModal.tsx (MIT, same author)
import { Alert, Button, List, Modal, Progress } from "@mantine/core";
import { type ReactNode, useEffect, useRef, useState } from "react";

export interface BulkItem {
  id: string;
  /** What the admin sees in the list (an email, a name, a host). */
  label: string;
}

/** The three forms of the action's verb: "Disable", "Disabling", "disabled". */
export interface BulkVerb {
  base: string;
  ing: string;
  done: string;
}

interface Failure {
  item: BulkItem;
  message: string;
}

/** Confirm, then run one action on several rows, one after the other: a failure is listed with the
 * server's message and keeps the dialog open, a clean run closes it. Cancel has focus first. */
export function BulkActionModal({ opened, verb, noun, nounSingular, items, note, onRun, onDone, onClose }: {
  opened: boolean;
  verb: BulkVerb;
  /** Plural and singular noun, for the title and the button ("users", "user"). */
  noun: string;
  nounSingular: string;
  items: BulkItem[];
  /** What the action takes with it, under the warning. */
  note?: ReactNode;
  /** The action on one item; throws on failure. */
  onRun: (id: string) => Promise<unknown>;
  /** Called once the run ends, success or not, so the page reloads. */
  onDone: () => void;
  onClose: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [progress, setProgress] = useState(0);
  const [succeeded, setSucceeded] = useState(0);
  const [failures, setFailures] = useState<Failure[]>([]);
  // The list is frozen at open: the page reloads (and prunes the selection) mid-run, which must not
  // change what the summary talks about.
  const [frozen, setFrozen] = useState<BulkItem[]>([]);
  const wasOpened = useRef(false);
  useEffect(() => {
    if (opened && !wasOpened.current) {
      setRunning(false);
      setFinished(false);
      setProgress(0);
      setSucceeded(0);
      setFailures([]);
      setFrozen(items);
    }
    wasOpened.current = opened;
  }, [opened, items]);

  const list = frozen.length > 0 ? frozen : items;
  const count = list.length;
  const label = count === 1 ? nounSingular : noun;

  const run = async () => {
    setRunning(true);
    const failed: Failure[] = [];
    let ok = 0;
    for (const [i, item] of list.entries()) {
      setProgress(i + 1);
      try {
        await onRun(item.id);
        ok += 1;
        setSucceeded(ok);
      } catch (err) {
        failed.push({ item, message: err instanceof Error ? err.message : `${verb.base} failed` });
      }
    }
    setFailures(failed);
    setRunning(false);
    setFinished(true);
    onDone();
    if (failed.length === 0) onClose();
  };

  return (
    <Modal
      opened={opened}
      onClose={running ? () => undefined : onClose}
      title={`${verb.base} ${count} ${label}?`}
      returnFocus
      centered
      closeOnClickOutside={false}
      closeOnEscape={!running}
      withCloseButton={!running}
      classNames={{ title: "sp-sheet-title" }}
    >
      {!finished && (
        <>
          <p>
            {count === 1 ? "This" : "These"} {count} {label} will be {verb.done}.
          </p>
          {note && <p className="sp-muted">{note}</p>}
          <List size="sm" spacing={2} aria-label={`The ${noun} to ${verb.base.toLowerCase()}`}>
            {list.map((it) => (
              <List.Item key={it.id}>{it.label}</List.Item>
            ))}
          </List>
        </>
      )}
      {running && (
        <div role="status">
          <p>
            {verb.ing} {progress} of {count}
          </p>
          <Progress value={(progress / count) * 100} aria-hidden="true" />
        </div>
      )}
      {finished && (
        <>
          <p role="status">
            {succeeded} of {count} {count === 1 ? nounSingular : noun} {verb.done}.
          </p>
          {failures.length > 0 && (
            <Alert color="failed" variant="light" role="alert" title={`${failures.length} failed`}>
              <List size="sm" spacing={4}>
                {failures.map((f) => (
                  <List.Item key={f.item.id}>
                    <strong>{f.item.label}</strong>: {f.message}
                  </List.Item>
                ))}
              </List>
            </Alert>
          )}
        </>
      )}
      <div className="sp-dialog-foot">
        {finished ? (
          <Button variant="default" data-autofocus onClick={onClose}>
            Close
          </Button>
        ) : (
          <>
            <Button variant="default" data-autofocus disabled={running} onClick={onClose}>
              Cancel
            </Button>
            <Button color="failed" loading={running} disabled={count === 0} onClick={run}>
              {verb.base} {count} {label}
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
