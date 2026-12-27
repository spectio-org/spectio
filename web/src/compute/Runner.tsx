import "./environment.css";
import { ActionIcon, Button, Modal } from "@mantine/core";
import { useCallback, useEffect, useState } from "react";
import { type RunnerRow, listRunners, registerRunnerToken, revokeRunner } from "../api";
import { Icon } from "../icons";
import { CopyButton } from "../runs/CopyMenu";
import { Ago } from "../shell/Ago";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";

// The caller's own runner on a server with several users (P4 plan §3; ui-spec §4.8.2): its state, the
// command that connects one, and revoke. The one place of the app that connects a runner.

/** While none is online, so that one that connects shows soon; else now and then. */
const WAITING_MS = 5000;
const EVERY_MS = 30_000;

export interface MyRunners {
  /** The runners that have connected and are not revoked; null until the first read. */
  runners: RunnerRow[] | null;
  failed: string;
  reread: () => void;
}

export function useMyRunners(enabled: boolean): MyRunners {
  const [runners, setRunners] = useState<RunnerRow[] | null>(null);
  const [failed, setFailed] = useState("");
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () =>
      listRunners().then(
        (r) => {
          if (!live) return;
          const mine = r.runners.filter((x) => x.status !== "revoked" && x.status !== "pending");
          setRunners(mine);
          setFailed("");
          timer = setTimeout(read, mine.some((x) => x.online) ? EVERY_MS : WAITING_MS);
        },
        (e: Error) => {
          if (!live) return;
          setFailed(e.message);
          timer = setTimeout(read, EVERY_MS);
        },
      );
    read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [enabled, round]);
  return { runners, failed, reread: useCallback(() => setRound((r) => r + 1), []) };
}

export const runnerName = (r: RunnerRow) => r.host ?? r.id;
export const RunnerState = ({ online }: { online: boolean }) => <Tag tone={online ? "ok" : "danger"}>{online ? "Online" : "Offline"}</Tag>;

/** `spectio runner connect` needs the server's address; with the stored credential it needs no token. */
const reconnect = () => `spectio runner connect ${window.location.protocol.startsWith("http") ? window.location.origin : "https://<this server>"}`;

const focusIt = (el: HTMLElement | null) => el?.focus();

export function YourRunner({ mine, onRetry }: { mine: MyRunners; /** Reads the page again. */ onRetry?: () => void }) {
  // The token is kept in this component's memory only and the server cannot show it again: it stays
  // while the card folds, and while the card turns from the first connect steps into the runner's.
  const [made, setMade] = useState<{ command: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [asking, setAsking] = useState<RunnerRow | null>(null);
  const { runners, failed, reread } = mine;
  const get = () => {
    setBusy(true);
    setError("");
    registerRunnerToken()
      .then(setMade, (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  const revoke = (r: RunnerRow) =>
    revokeRunner(r.id).then(
      () => (setAsking(null), reread()),
      (e: Error) => (setAsking(null), setError(`Could not revoke ${runnerName(r)}. ${e.message}`)),
    );
  if (!runners) {
    return failed ? <ErrorPanel onRetry={reread}>Your runners could not be read. {failed}</ErrorPanel> : <SkeletonRows rows={1} label="Loading your runner…" />;
  }
  const first = runners.length === 0;
  const offline = !first && !runners.some((r) => r.online);
  const command = made && (
    <>
      <p className="sp-env-hint" role="status" aria-label="Connect command" tabIndex={-1} ref={focusIt}>
        Copy this command now: it is shown once, its token works once and expires 15 minutes after it was made.
      </p>
      <div className="sp-runner-cmd">
        <code>{made.command}</code>
        <CopyButton text={made.command} label="Copy" name="Copy the connect command" />
      </div>
    </>
  );
  return (
    <SectionCard
      title={first ? "Connect your runner" : "Your runner"}
      icon="terminal"
      section="environments"
      collapsible
      description={first ? "It runs on your login node or workstation, as you, and starts your runs from there" : "Starts your runs, as you"}
      actions={
        !first && !made ? (
          <Button variant="default" className="sp-touch" leftSection={<Icon name="plus" />} loading={busy} onClick={get}>
            Connect another
          </Button>
        ) : undefined
      }
    >
      {first && (
        <>
          <ol className="sp-runner-steps">
            <li>Install spectio on that machine.</li>
            <li>Get a command and run it there, for example in tmux. It is shown once and works once, for 15 minutes.</li>
            <li>This page shows your computes when it connects.</li>
          </ol>
          {!made && (
            <Button className="sp-touch" leftSection={<Icon name="terminal" />} loading={busy} onClick={get}>
              Get the command
            </Button>
          )}
        </>
      )}
      {offline && (
        <div role="alert" className="sp-note">
          <p>
            <Icon name="warn" /> <strong>{runners.length === 1 ? `Your runner on ${runnerName(runners[0])} is offline.` : `Your ${runners.length} runners are offline.`}</strong>{" "}
            Computes cannot be read and launches are refused until one reconnects. On its machine, run:
          </p>
          <div className="sp-runner-cmd">
            <code>{reconnect()}</code>
            <CopyButton text={reconnect()} label="Copy" name="Copy the reconnect command" />
          </div>
          <Button variant="default" className="sp-touch" onClick={() => (reread(), onRetry?.())}>
            Retry
          </Button>
        </div>
      )}
      <div role="status" aria-label="Your runners">
        {runners.map((r) => (
          <div key={r.id} className="sp-runner-row">
            <Icon name="terminal" />
            <strong>{runnerName(r)}</strong>
            <RunnerState online={r.online} />
            {!r.online && r.last_seen_at && <span className="sp-env-hint">last heard <Ago iso={r.last_seen_at} /></span>}
            {r.version && <span className="sp-env-hint">version {r.version}</span>}
            <ActionIcon variant="subtle" color="failed" aria-label={`Revoke ${runnerName(r)}`} onClick={() => setAsking(r)}>
              <Icon name="cross" />
            </ActionIcon>
          </div>
        ))}
      </div>
      {command}
      {first && made && <p className="sp-env-hint" role="status">Waiting for the runner…</p>}
      {failed && <p className="sp-env-hint">The state could not be read again. {failed}</p>}
      {error && <p role="alert" className="sp-env-hint">{made ? error : `Could not get a command. ${error}`}</p>}
      <Modal opened={!!asking} onClose={() => setAsking(null)} title={asking ? `Revoke ${runnerName(asking)}?` : ""} returnFocus>
        <p>Its credential ends. To use it again, connect it with a new command.</p>
        <div className="sp-runner-cmd">
          <Button variant="default" className="sp-touch" onClick={() => setAsking(null)}>Cancel</Button>
          <Button color="failed" className="sp-touch" onClick={() => asking && revoke(asking)}>Revoke</Button>
        </div>
      </Modal>
    </SectionCard>
  );
}
