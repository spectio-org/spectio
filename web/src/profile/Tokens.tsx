import "../runs/runs.css";
import "./profile.css";
import { ActionIcon, Alert, Button, Checkbox, Drawer, Modal, NativeSelect, TextInput } from "@mantine/core";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ConfirmModal } from "../admin/ConfirmModal";
import { type AccessToken, ApiError, createToken, listTokens, revokeToken } from "../api";
import { Icon } from "../icons";
import { CopyButton } from "../runs/CopyMenu";
import { Ago, isoDay } from "../shell/Ago";
import { usePhone } from "../shell/layout";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { RowActions, SectionCard, Tag } from "../shell/ui";

// The caller's personal access tokens (ui-spec §4.10, auth §3.2; board Proposal-Profile-A). A new
// token's secret lives in the state of its dialog only, which is gone after Done.

const DAY = 86_400_000;
const LIFETIMES = [7, 30, 90, 365];
/** Above this many live tokens the list gets a search box. */
const SEARCH_ABOVE = 10;
/** A token that ends within this many days says so. */
const SOON_DAYS = 7;

const rightsWords = (t: AccessToken) => {
  const see = t.scopes.includes("runs:read");
  const launch = t.scopes.includes("runs:launch");
  return see && launch ? "See and launch runs" : launch ? "Launch runs" : "See runs";
};
const daysLeft = (t: AccessToken) => Math.max(1, Math.ceil((Date.parse(t.expires_at) - Date.now()) / DAY));
const soon = (t: AccessToken) => Date.parse(t.expires_at) - Date.now() <= SOON_DAYS * DAY;
const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const isLive = (t: AccessToken) => !t.revoked_at && Date.parse(t.expires_at) > Date.now();
const endOf = (t: AccessToken) => t.revoked_at ?? t.expires_at;
const EndTag = ({ token }: { token: AccessToken }) => (token.revoked_at ? <Tag tone="danger">Revoked</Tag> : <Tag>Expired</Tag>);

const nameCell = (t: AccessToken) => (
  <span className="sp-tok-name">
    <strong>{t.name}</strong>
    <span className="sp-muted">created {isoDay(new Date(t.created_at))}</span>
  </span>
);
const LIVE_COLUMNS: AdminTableColumn<AccessToken, "name" | "can" | "used" | "expires">[] = [
  { key: "name", label: "Name", alwaysVisible: true, sortValue: (t) => t.name.toLowerCase(), render: nameCell },
  {
    key: "can",
    label: "Can",
    render: (t) => (
      <span className="sp-tok-rights">
        {t.scopes.includes("runs:read") && <Tag>See runs</Tag>}
        {t.scopes.includes("runs:launch") && <Tag>Launch runs</Tag>}
      </span>
    ),
  },
  {
    key: "used",
    label: "Last used",
    sortValue: (t) => (t.last_used_at ? Date.parse(t.last_used_at) : null),
    render: (t) =>
      t.last_used_at ? (
        <span className="sp-tok-name">
          <Ago iso={t.last_used_at} />
          {t.last_ip && <span className="sp-mono sp-muted">{t.last_ip}</span>}
        </span>
      ) : (
        "Never"
      ),
  },
  {
    key: "expires",
    label: "Expires",
    sortValue: (t) => Date.parse(t.expires_at),
    render: (t) => (soon(t) ? <Tag tone="warn">In {days(daysLeft(t))}</Tag> : isoDay(new Date(t.expires_at))),
  },
];
const ENDED_COLUMNS: AdminTableColumn<AccessToken, "name" | "ended">[] = [
  { key: "name", label: "Name", alwaysVisible: true, sortValue: (t) => t.name.toLowerCase(), render: nameCell },
  {
    key: "ended",
    label: "Ended",
    sortValue: (t) => Date.parse(endOf(t)),
    render: (t) => (
      <span className="sp-tok-rights">
        <EndTag token={t} /> <Ago iso={endOf(t)} dateOnly />
      </span>
    ),
  },
];

/** A dialog, a bottom sheet on the phone. The caller returns focus to the opener. */
function Sheet({ title, closable, onClose, children }: { title: string; closable: boolean; onClose: () => void; children: ReactNode }) {
  const phone = usePhone();
  const props = {
    opened: true,
    onClose,
    title,
    returnFocus: false,
    closeOnClickOutside: false,
    closeOnEscape: closable,
    withCloseButton: closable,
    closeButtonProps: { "aria-label": "Close" },
    classNames: { title: "sp-sheet-title", content: phone ? "sp-tok-sheet sp-bottom-sheet" : "sp-tok-sheet" },
  };
  return phone ? (
    <Drawer {...props} position="bottom" size="auto">
      {children}
    </Drawer>
  ) : (
    <Modal {...props} centered>
      {children}
    </Modal>
  );
}

const focusIt = (el: HTMLElement | null) => el?.focus();
/** The server's address for the example; the in-page demo is a file and has none. */
const origin = () => (window.location.protocol.startsWith("http") ? window.location.origin : "https://<this server>");

/** Names a new token, then shows its secret once. Mounted only while open: Done (the one way to
 * close it once the secret shows) drops it, and the secret with it. */
function NewToken({ onCreated, onClose }: { onCreated: () => void; onClose: () => void }) {
  const phone = usePhone();
  const [name, setName] = useState("");
  const [see, setSee] = useState(true);
  const [launch, setLaunch] = useState(false);
  const [lifetime, setLifetime] = useState("90");
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState<{ name?: string; rights?: string; form?: string }>({});
  const [made, setMade] = useState<Awaited<ReturnType<typeof createToken>> | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const missing = {
      name: name.trim() ? undefined : "Give it a name.",
      rights: see || launch ? undefined : "Choose at least one right.",
    };
    setWrong(missing);
    if (missing.name || missing.rights) return;
    setBusy(true);
    const scopes = [...(see ? ["runs:read"] : []), ...(launch ? ["runs:launch"] : [])];
    createToken({ name: name.trim(), scopes, expires_in_days: Number(lifetime) }).then(
      (answer) => (setMade(answer), setBusy(false), onCreated()),
      (error: Error) => {
        setBusy(false);
        const first = error instanceof ApiError ? error.errors[0] : undefined;
        if (first?.field === "name") setWrong({ name: first.message });
        else if (first?.field === "token") setWrong({ form: "You have 50 live tokens, the most allowed. Revoke one first." });
        else setWrong({ form: `Could not create the token. ${first?.message ?? error.message}` });
      },
    );
  };
  if (made) {
    const example = `curl ${origin()}/api/v1/runs \\\n  -H "Authorization: Bearer $SPECTIO_TOKEN"`;
    return (
      <Sheet title={`${made.name} is ready`} closable={false} onClose={() => {}}>
        <p className="sp-tok-once" tabIndex={-1} ref={focusIt}>
          <Icon name="warn" /> <strong>Copy it now.</strong> It is not shown again.
        </p>
        <div className="sp-tok-secret">
          <code>{made.token}</code>
          {!phone && <CopyButton text={made.token} name="Copy the token" />}
        </div>
        {phone && (
          <div className="sp-tok-copy">
            <CopyButton text={made.token} label="Copy the token" name="Copy the token" />
          </div>
        )}
        {made.scopes.includes("runs:read") && (
          <>
            <p className="sp-tok-try">
              Try it, with the token in <code>SPECTIO_TOKEN</code>
            </p>
            <div className="sp-tok-secret">
              <code>{example}</code>
              <CopyButton text={example} name="Copy the example" />
            </div>
          </>
        )}
        <div className="sp-dialog-foot" data-stack={phone || undefined}>
          <Button variant={phone ? "default" : "filled"} onClick={onClose}>
            Done
          </Button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet title="New access token" closable={!busy} onClose={onClose}>
      <form onSubmit={submit} noValidate className="sp-tok-form">
        <TextInput
          label="Name"
          placeholder="laptop, nightly script"
          maxLength={100}
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          error={wrong.name}
          data-autofocus
        />
        <Checkbox.Group label="It can" error={wrong.rights} value={[...(see ? ["see"] : []), ...(launch ? ["launch"] : [])]} onChange={(v) => (setSee(v.includes("see")), setLaunch(v.includes("launch")))}>
          <Checkbox value="see" label={<><strong>See runs</strong> their state, tasks and performance</>} />
          <Checkbox value="launch" label={<><strong>Launch runs</strong> as you</>} />
        </Checkbox.Group>
        <NativeSelect
          label="Expires after"
          value={lifetime}
          onChange={(e) => setLifetime(e.currentTarget.value)}
          data={LIFETIMES.map((n) => ({ value: String(n), label: `${days(n)} (${isoDay(new Date(Date.now() + n * DAY))})` }))}
        />
        {wrong.form && (
          <Alert color="failed" variant="light" role="alert">
            {wrong.form}
          </Alert>
        )}
        <div className="sp-dialog-foot" data-stack={phone || undefined}>
          <Button variant="default" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="filled" loading={busy}>
            Create
          </Button>
        </div>
      </form>
    </Sheet>
  );
}

/** The phone's list: a token a row, no table, so nothing scrolls sideways. */
function PhoneList({ label, tokens, onRevoke }: { label: string; tokens: AccessToken[]; onRevoke?: (t: AccessToken) => void }) {
  return (
    <ul className="sp-tok-list" aria-label={label}>
      {tokens.map((t) => (
        <li key={t.id}>
          <span className="sp-tok-name">
            <strong>{t.name}</strong>
            {onRevoke ? (
              <>
                <span className="sp-muted">{rightsWords(t)}</span>
                <span className="sp-muted">
                  {t.last_used_at ? <>Used <Ago iso={t.last_used_at} /></> : "Never used"} ·{" "}
                  {soon(t) ? <strong className="sp-tok-soon">ends in {days(daysLeft(t))}</strong> : `until ${isoDay(new Date(t.expires_at))}`}
                </span>
              </>
            ) : (
              <span className="sp-tok-rights">
                <EndTag token={t} /> <Ago iso={endOf(t)} dateOnly />
              </span>
            )}
          </span>
          {onRevoke && (
            <ActionIcon variant="subtle" color="failed" aria-label={`Revoke ${t.name}`} onClick={() => onRevoke(t)}>
              <Icon name="cross" />
            </ActionIcon>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Tokens() {
  const phone = usePhone();
  const [items, setItems] = useState<AccessToken[] | null>(null);
  const [failed, setFailed] = useState("");
  const [showEnded, setShowEnded] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [asking, setAsking] = useState<AccessToken | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [revoked, setRevoked] = useState<{ name: string } | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  const load = useCallback(
    () =>
      listTokens().then(
        (answer) => (setItems(answer.items), setFailed("")),
        (e: Error) => setFailed(e.message),
      ),
    [],
  );
  useEffect(() => void load(), [load]);
  useEffect(() => said.current?.focus(), [revoked]); // its row, and the button that had focus, are gone
  const retry = () => {
    const title = document.getElementById("acct-tokens-title");
    title?.setAttribute("tabindex", "-1");
    title?.focus();
    setFailed("");
    setItems(null);
    void load();
  };
  const close = () => {
    setCreating(false);
    setTimeout(() => opener.current?.focus(), 0); // once the dialog's focus trap is gone
  };
  const ask = (t: AccessToken) => (setAsking(t), setConfirming(true));

  const live = (items ?? []).filter(isLive);
  const ended = (items ?? []).filter((t) => !isLive(t)).sort((a, b) => Date.parse(endOf(b)) - Date.parse(endOf(a)));
  const newButton = (
    <Button ref={opener} variant="filled" leftSection={<Icon name="plus" />} fullWidth={phone} onClick={() => (setRevoked(null), setCreating(true))}>
      New token
    </Button>
  );
  const endedButton = ended.length > 0 && (
    <Button variant="default" fullWidth={phone} aria-expanded={showEnded} onClick={() => setShowEnded((s) => !s)}>
      {showEnded ? "Hide ended" : `Show ${ended.length} ended`}
    </Button>
  );
  const searched = live.filter((t) => t.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <SectionCard
        id="acct-tokens"
        icon="terminal"
        title="Access tokens"
        description="Let a script or another tool use Spectio as you"
        collapsible
        actions={
          !items ? undefined : phone ? (
            <Tag tone="brand">{live.length}</Tag>
          ) : (
            <>
              {endedButton}
              {newButton}
            </>
          )
        }
      >
        {failed ? (
          <ErrorPanel onRetry={retry}>Your tokens could not be read. They still work. {failed}</ErrorPanel>
        ) : !items ? (
          <SkeletonRows label="Loading your tokens…" />
        ) : (
          <div className="sp-tok">
            {phone && newButton}
            {revoked && (
              <p className="sp-acct-done" role="status" tabIndex={-1} ref={said}>
                <Icon name="check" /> {revoked.name} is revoked.
              </p>
            )}
            {live.length === 0 ? (
              <EmptyState icon="terminal">
                {items.length === 0 ? "No access token. You need one only for a script or another tool: this page and the command line work without." : "No live access token."}
              </EmptyState>
            ) : phone ? (
              <>
                {live.length > SEARCH_ABOVE && (
                  <TextInput aria-label="Search tokens" placeholder="Search tokens" leftSection={<Icon name="search" />} value={query} onChange={(e) => setQuery(e.currentTarget.value)} />
                )}
                <PhoneList label="Access tokens" tokens={searched} onRevoke={ask} />
                {searched.length === 0 && <p className="sp-muted">No match</p>}
              </>
            ) : (
              <AdminTable
                label="Access tokens"
                rows={live}
                rowKey={(t) => t.id}
                rowLabel={(t) => t.name}
                columns={LIVE_COLUMNS}
                storageKey="spectio.account.tokens.columns.v1"
                defaultSort={{ key: "name" }}
                searchText={(t) => t.name}
                searchPlaceholder="Search tokens"
                embedded
                hideToolbar={live.length <= SEARCH_ABOVE}
                rowActions={(t) => <RowActions name={t.name} main={{ label: "Revoke", icon: "cross", destructive: true, onClick: () => ask(t) }} />}
              />
            )}
            {showEnded && ended.length > 0 &&
              (phone ? (
                <PhoneList label="Ended tokens" tokens={ended} />
              ) : (
                <AdminTable
                  label="Ended tokens"
                  rows={ended}
                  rowKey={(t) => t.id}
                  rowLabel={(t) => t.name}
                  columns={ENDED_COLUMNS}
                  storageKey="spectio.account.tokens.ended.columns.v1"
                  defaultSort={{ key: "ended", dir: "desc" }}
                  searchText={(t) => t.name}
                  searchPlaceholder="Search ended tokens"
                  embedded
                  hideToolbar
                />
              ))}
            {phone && endedButton}
          </div>
        )}
      </SectionCard>
      {creating && <NewToken onCreated={() => void load()} onClose={close} />}
      <ConfirmModal
        title={asking ? `Revoke ${asking.name}?` : ""}
        confirm="Revoke"
        opened={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          if (!asking) return;
          await revokeToken(asking.id);
          await load();
          setRevoked({ name: asking.name });
        }}
      >
        What uses it stops working at once.{" "}
        {asking?.last_used_at ? (
          <>
            Last used <Ago iso={asking.last_used_at} />
            {asking.last_ip && <> from <span className="sp-mono">{asking.last_ip}</span></>}.
          </>
        ) : (
          "Never used."
        )}
        <span className="sp-tok-note">Runs it started go on.</span>
      </ConfirmModal>
    </>
  );
}
