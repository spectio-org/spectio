// Adapted from depictio depictio/viewer/src/admin/DeleteUserModal.tsx (MIT, same author)
import { Alert, Button, Modal } from "@mantine/core";
import { type ReactNode, useEffect, useState } from "react";

/** Asks before an action that cannot be undone from the page. Cancel has focus first and focus
 * returns to the opener. `onConfirm` is the action: while it runs the buttons wait, a failure is
 * shown in the dialog (which stays open), and success closes it. */
export function ConfirmModal({ title, confirm, color = "failed", opened, onClose, onConfirm, children }: {
  title: string;
  /** The confirm button's label. */
  confirm: string;
  /** The confirm button's colour; red unless the action takes nothing away. */
  color?: string;
  opened: boolean;
  onClose: () => void;
  onConfirm: () => Promise<unknown>;
  children: ReactNode;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!opened) return;
    setSubmitting(false);
    setError(null);
  }, [opened]);
  const run = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : `${confirm} failed`);
      setSubmitting(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={title} returnFocus centered closeOnClickOutside={false} closeOnEscape={!submitting} classNames={{ title: "sp-sheet-title" }}>
      <p>{children}</p>
      {error && (
        <Alert color="failed" variant="light" role="alert">
          {error}
        </Alert>
      )}
      <div className="sp-dialog-foot">
        <Button variant="default" data-autofocus disabled={submitting} onClick={onClose}>
          Cancel
        </Button>
        <Button color={color} loading={submitting} onClick={run}>
          {confirm}
        </Button>
      </div>
    </Modal>
  );
}
