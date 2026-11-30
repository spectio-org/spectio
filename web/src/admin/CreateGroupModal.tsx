// Adapted from depictio depictio/viewer/src/groups/CreateGroupModal.tsx (MIT, same author)
import { Alert, Button, Modal, TextInput } from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import { type AdminGroup, createGroup } from "../api";
import { Icon } from "../icons";

/** Groups, Create group: a name; members are added from the group's row once it exists. */
export function CreateGroupModal({ opened, onClose, onCreated }: {
  opened: boolean;
  onClose: () => void;
  /** Receives the new group, so the page reloads its list. */
  onCreated: (group: AdminGroup) => void;
}) {
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!opened) return;
    setName("");
    setSubmitting(false);
    setError(null);
  }, [opened]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      onCreated(await createGroup(name.trim()));
    } catch (err) {
      setError(`Creating the group failed. ${err instanceof Error ? err.message : ""}`.trim());
      setSubmitting(false);
    }
  };
  return (
    <Modal opened={opened} onClose={() => !submitting && onClose()} title="New group" returnFocus centered closeOnClickOutside={false} closeOnEscape={!submitting} classNames={{ title: "sp-sheet-title" }}>
      <form onSubmit={submit}>
        <TextInput
          label="Group name"
          description="A short, unique name"
          required
          disabled={submitting}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          leftSection={<Icon name="person" />}
          data-autofocus
        />
        {error && (
          <Alert color="failed" variant="light" role="alert" mt="sm">
            {error}
          </Alert>
        )}
        <div className="sp-dialog-foot">
          <Button variant="default" disabled={submitting} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting} disabled={!name.trim()}>
            Create group
          </Button>
        </div>
      </form>
    </Modal>
  );
}
