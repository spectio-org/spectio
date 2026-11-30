// Adapted from depictio depictio/viewer/src/admin/CreateUserModal.tsx (MIT, same author)
import { Alert, Button, Modal, TextInput } from "@mantine/core";
import { type FormEvent, useEffect, useState } from "react";
import { type AdminUser, inviteUser } from "../api";
import { Icon } from "../icons";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Users, Invite user. Spectio is invite-only: the admin gives an email address and the person
 * signs in with it through the identity provider (no password is set here). */
export function CreateUserModal({ opened, onClose, onCreated }: {
  opened: boolean;
  onClose: () => void;
  /** Called once the invitation exists, so the page reloads its list. */
  onCreated: (user: AdminUser) => void;
}) {
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!opened) return;
    setEmail("");
    setSubmitting(false);
    setError(null);
  }, [opened]);

  const trimmed = email.trim();
  const valid = EMAIL_PATTERN.test(trimmed);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    setError(null);
    try {
      onCreated(await inviteUser(trimmed));
    } catch (err) {
      setError(`The invitation failed. ${err instanceof Error ? err.message : ""}`.trim());
      setSubmitting(false);
    }
  };
  return (
    <Modal opened={opened} onClose={() => !submitting && onClose()} title="Invite a user" returnFocus centered closeOnClickOutside={false} closeOnEscape={!submitting} classNames={{ title: "sp-sheet-title" }}>
      <form onSubmit={submit} noValidate>
        <TextInput
          label="Email address"
          description="The address they sign in with"
          placeholder="name@example.org"
          type="email"
          required
          autoComplete="off"
          disabled={submitting}
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          error={email.length > 0 && !valid ? "Enter a valid email address" : null}
          leftSection={<Icon name="userPlus" />}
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
          <Button type="submit" loading={submitting} disabled={!valid}>
            Invite
          </Button>
        </div>
      </form>
    </Modal>
  );
}
