import "../runs/runs.css";
import "./profile.css";
import { Button, type MantineColorScheme, Radio, useMantineColorScheme } from "@mantine/core";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useWho } from "../access";
import { ApiError, type Me, type RunnerRow, deleteAvatar, listRunners, putAvatar, registerRunnerToken, signOut } from "../api";
import { nextSeq } from "../live";
import { announceMeChanged, sharedMe } from "../shared";
import { Icon, type IconName } from "../icons";
import { CopyButton, copyText } from "../runs/CopyMenu";
import { Ago } from "../shell/Ago";
import { usePageCrumb } from "../shell/crumb";
import { usePhone } from "../shell/layout";
import { CardHead } from "../shell/CardHead";
import { PageHead } from "../shell/PageHead";
import { Avatar } from "../shell/account/Avatar";
import { nameOf } from "../shell/account/ProfileBadge";
import { PHOTO_TYPES, PhotoError, preparePhoto } from "../shell/account/photo";
import { ErrorPanel, SkeletonRows } from "../shell/States";

// The Account page of 0.0.1 (FU-P3-112; ui-spec §4.10.1; boards LiteProfile, MLiteProfile), from
// the avatar in the top bar or the account entry of the sidebar: Sign out in the head, who the
// server runs as, this session, the config paths (read-only, each with Copy), and this browser's
// settings: the theme and the remembered views. `GET /me` answers paths only.

const TITLE = "Account";
const SUB = "Single-user mode: this server runs as your Unix user";
const SUB_CENTRAL = "Your account on this server";
const SIGNED_OUT =
  "Signed out of this session. To sign in again, open the link that spectio serve printed, or run spectio login --print-link.";

const PATHS: { key: keyof Me["paths"]; label: string; what: string }[] = [
  { key: "config_file", label: "Config file", what: "the config file path" },
  { key: "data_dir", label: "Data directory", what: "the data directory path" },
  { key: "db_dir", label: "Database directory", what: "the database directory path" },
  { key: "observed_dir", label: "Observed runs directory", what: "the observed runs directory path" },
];
const THEMES: { value: MantineColorScheme; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "auto", label: "System", icon: "laptop" },
];

const focusIt = (el: HTMLElement | null) => el?.focus();

/** A card with the shared head (ui-spec §12.7, UI-16): tile, title, fold. `focus` moves focus to
 * its title once it shows (UX-P3FU112-01); CardHead's h3 takes it through a tabindex of -1. */
function Card({ id, icon, title, focus, children }: { id: string; icon: IconName; title: string; focus?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    const h = focus ? document.getElementById(`${id}-title`) : null;
    h?.setAttribute("tabindex", "-1");
    h?.focus();
  }, [id, focus]);
  return (
    <section className="sp-card sp-prof-card" aria-labelledby={`${id}-title`}>
      <CardHead id={id} icon={icon} title={title} open={open} onToggle={() => setOpen((o) => !o)} />
      {open && <div id={`${id}-body`} className="sp-prof-body">{children}</div>}
    </section>
  );
}

const ROLES = { admin: "Admin", user: "User" } as const;

/** The picture and what changes it: a file to choose (previewed, then saved or cancelled), and going back
 * to the sign-in provider's picture or to the initials. A refusal is written under the buttons. */
function Photo({ me, name, onChanged, children }: { me: Me; name: string; onChanged: () => void; children: ReactNode }) {
  const p = me.principal;
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => (chosen ? URL.revokeObjectURL(chosen.url) : undefined), [chosen]);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try {
      const blob = await preparePhoto(file);
      setChosen({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setChosen(null);
      setError(e instanceof PhotoError ? e.message : "Could not read that file.");
    }
  };
  const run = (work: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    setError("");
    work().then(
      () => (setChosen(null), onChanged()),
      (e: Error) => setError(e instanceof ApiError && e.status === 415 ? "The server does not accept that image: use a PNG, JPEG or WebP photo." : `${failure} ${e.message}`),
    ).finally(() => setBusy(false));
  };
  const uploaded = p.avatar_source === "upload";
  return (
    <div className="sp-photo">
      <Avatar name={name} src={chosen?.url ?? p.avatar_url} size="lg" decorative />
      <div className="sp-photo-side">
        {children}
        <div className="sp-photo-actions">
          <input
            ref={input}
            type="file"
            hidden
            accept={PHOTO_TYPES.join(",")}
            aria-label="Photo file"
            onChange={(e) => (choose(e.target.files?.[0]), (e.target.value = ""))}
          />
          {chosen ? (
            <>
              <Button size="xs" loading={busy} onClick={() => run(() => putAvatar(chosen.blob), "Could not save the photo.")}>
                Save photo
              </Button>
              <Button size="xs" variant="default" disabled={busy} onClick={() => setChosen(null)}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button size="xs" variant="default" leftSection={<Icon name="image" />} onClick={() => input.current?.click()}>
                Change photo
              </Button>
              {uploaded && (
                <Button size="xs" variant="subtle" loading={busy} onClick={() => run(deleteAvatar, "Could not remove the photo.")}>
                  {p.avatar_has_provider ? "Use my sign-in photo" : "Remove photo"}
                </Button>
              )}
            </>
          )}
        </div>
        {error && (
          <p role="alert" className="sp-photo-error">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/** The profile card (ui-spec §4.10.1): who you are on this server, from the `/me` principal. In
 * single mode that is the Unix user; in central mode the account, its role and its groups. */
function Identity({ me, focus, onChanged }: { me: Me; focus: boolean; onChanged: () => void }) {
  const { central } = useWho();
  const p = me.principal;
  const name = nameOf(me);
  const role = p.role ? ROLES[p.role] : null;
  const groups = p.groups ?? [];
  return (
    <Card id="prof-id" icon="person" title="Your account" focus={focus}>
      <Photo me={me} name={name} onChanged={onChanged}>
        <p className="sp-prof-name">{name}</p>
        {central && role && <p className="sp-prof-role">{role}</p>}
      </Photo>
      <dl className="sp-facts sp-facts-rows">
        {p.email && <div><dt>Email</dt><dd>{p.email}</dd></div>}
        <div><dt>Sign-in</dt><dd>{central ? (p.provider ?? "Single sign-on") : "Unix account (single-user mode)"}</dd></div>
        {central && role && <div><dt>Role</dt><dd>{role}</dd></div>}
        {central && (
          <div>
            <dt>Groups</dt>
            <dd>{groups.length ? groups.map((g) => g.name).join(", ") : "None"}</dd>
          </div>
        )}
      </dl>
    </Card>
  );
}

const RUNNERS_EVERY = 5000;

/** The caller's own runners and whether each is connected, read again while the page is open: a plain
 * user has no other place that says so (Administration → Runners is the admin's). */
function MyRunners() {
  const [runners, setRunners] = useState<RunnerRow[] | null>(null);
  const [failed, setFailed] = useState("");
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () =>
      listRunners()
        .then(
          (r) => live && (setRunners(r.runners.filter((x) => x.status !== "revoked")), setFailed("")),
          (e: Error) => live && setFailed(e.message),
        )
        .finally(() => {
          if (live) timer = setTimeout(read, RUNNERS_EVERY);
        });
    read();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, []);
  if (failed) return <p className="sp-sub">Your runners could not be read. {failed}</p>;
  if (!runners) return null;
  return (
    <div role="status" aria-label="Your runners">
      {runners.length === 0 && <p className="sp-sub">No runner has connected yet.</p>}
      {runners.map((r) => (
        <p key={r.id} className="sp-sub">
          {r.online
            ? `Runner on ${r.host ?? r.id}: online.`
            : `Runner on ${r.host ?? r.id}: offline. Run spectio runner connect again on that machine.`}
        </p>
      ))}
    </div>
  );
}

/** Central mode: the command that binds a runner to this account (P4 plan §3). Its token is kept in
 * this page's memory only and the server cannot show it again, so it outlives a fold of the card. */
function ConnectRunner() {
  const [made, setMade] = useState<{ command: string; expires_at: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const get = () => {
    setBusy(true);
    setError("");
    registerRunnerToken()
      .then(setMade, (e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <Card id="prof-runner" icon="terminal" title="Connect a runner">
      <p className="sp-sub">
        A runner is a spectio process on your own machine or cluster login node that runs your pipelines for this server.
        Install spectio there, then run the command and leave it running, for example in tmux.
      </p>
      {made ? (
        <>
          <p className="sp-sub" role="status" aria-label="Connect command" tabIndex={-1} ref={focusIt}>
            Copy this command now: it is shown once, its token works once and expires 15 minutes after it was made.
          </p>
          <dl className="sp-prof-paths">
            <div>
              <dt>Command</dt>
              <dd>
                <code>{made.command}</code>
                <CopyButton text={made.command} label="Copy" name="Copy the connect command" />
              </dd>
            </div>
          </dl>
        </>
      ) : (
        <Button size="sm" className="sp-prof-action" leftSection={<Icon name="terminal" />} loading={busy} onClick={get}>
          Get the command
        </Button>
      )}
      {error && <p role="alert" className="sp-photo-error">Could not get a command. {error}</p>}
      <MyRunners />
    </Card>
  );
}

function Paths({ paths }: { paths: Me["paths"] }) {
  const phone = usePhone();
  const [said, setSaid] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(""), 2000); // "Copied" for 2 s (ui-spec §12.4)
    return () => clearTimeout(t);
  }, [copied]);
  const copy = (key: string, text: string, what: string) =>
    copyText(text).then(
      () => (setSaid(`Copied ${what}`), setCopied(key)),
      () => setSaid(`Could not copy ${what}: the browser gave no clipboard`),
    );
  return (
    <Card id="prof-paths" icon="folder" title="Config paths">
      <dl className="sp-prof-paths">
        {PATHS.map(({ key, label, what }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              <code>{paths[key]}</code>
              <Button
                variant="default"
                size={phone ? "md" : "sm"}
                leftSection={<Icon name="copy" />}
                aria-label={`Copy ${what}`}
                onClick={() => copy(key, paths[key], what)}
              >
                {copied === key ? "Copied" : "Copy"}
              </Button>
            </dd>
          </div>
        ))}
      </dl>
      <p className="sp-sub">Read-only here: change them in spectio.toml, then restart spectio serve.</p>
      <p role="status" className="sp-sub">{said}</p>
    </Card>
  );
}

function Theme() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  return (
    <Card id="prof-theme" icon="sun" title="Theme">
      <div role="radiogroup" aria-labelledby="prof-theme-title" className="sp-prof-themes">
        {THEMES.map(({ value, label, icon }) => (
          <Radio
            key={value}
            size="sm"
            name="theme"
            value={value}
            label={<span className="sp-prof-theme"><Icon name={icon} />{label}</span>}
            checked={colorScheme === value}
            onChange={() => setColorScheme(value)}
          />
        ))}
      </div>
      <p className="sp-sub">Kept in this browser. System follows your device's setting.</p>
    </Card>
  );
}

/** The views the pages remember in this browser: table columns, their order and density, folded
 * sections, the graph's side panel. The theme (`spectio-color-scheme`) is not one of them. */
const VIEW_KEY = /^spectio(\.|-open:)/;

/** Forgets the remembered views, so every page opens as it does the first time. */
function Views() {
  const [said, setSaid] = useState("");
  const forget = () => {
    try {
      const keys = Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? "").filter((k) => VIEW_KEY.test(k));
      keys.forEach((k) => window.localStorage.removeItem(k));
      setSaid(keys.length ? "Forgotten: the pages open with their default views." : "Nothing was remembered.");
    } catch {
      setSaid("This browser blocks its storage: nothing is remembered.");
    }
  };
  return (
    <Card id="prof-views" icon="table" title="Remembered views">
      <p className="sp-sub">Table columns, their order and density, and folded sections are kept in this browser.</p>
      <Button variant="default" size="sm" className="sp-prof-action" leftSection={<Icon name="reload" />} onClick={forget}>
        Forget remembered views
      </Button>
      <p role="status" className="sp-sub">{said}</p>
    </Card>
  );
}

export function AccountPage() {
  const phone = usePhone();
  const { central } = useWho();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [out, setOut] = useState<"no" | "busy" | "failed" | "yes">("no");
  const [outError, setOutError] = useState("");
  usePageCrumb(TITLE);
  useEffect(() => {
    document.title = `${TITLE} · Spectio`;
  }, []);
  // UX-P3FU112-01: the control that had focus is replaced (Retry by "Loading…", Sign out by its
  // status), so focus moves to the text that replaces it rather than falling back to the page.
  const [retried, setRetried] = useState(false);
  const load = useCallback((since = 0) => {
    setError(null);
    sharedMe(since).then(setMe, (e: Error) => setError(e.message));
  }, []);
  useEffect(() => load(), [load]);
  // the picture changed: this page and the sidebar and top bar read `/me` again
  const changed = () => {
    const seq = nextSeq();
    announceMeChanged(seq);
    load(seq);
  };
  const leave = () => {
    setOut("busy");
    signOut().then(
      () => setOut("yes"),
      (e: Error) => (setOutError(e.message), setOut("failed")),
    );
  };
  const signOutButton = (
    <Button variant="default" leftSection={<Icon name="power" />} loading={out === "busy"} onClick={leave}>
      Sign out
    </Button>
  );
  return (
    <div className="sp-page sp-prof">
      <PageHead
        section="home"
        icon="person"
        title={TITLE}
        sub={phone ? me && `${central ? "Central mode" : "Single-user mode"} · ${nameOf(me)}` : central ? SUB_CENTRAL : SUB}
        secondary={out === "yes" ? undefined : [signOutButton]}
      />
      {out === "yes" && (
        <p role="status" className="sp-note" tabIndex={-1} ref={focusIt}>{SIGNED_OUT}</p>
      )}
      {out === "failed" && <p role="alert" className="sp-note sp-alert">Could not sign out. {outError}</p>}
      {error ? (
        <ErrorPanel onRetry={() => (setRetried(true), load(nextSeq()))}>Your profile could not be read. {error}</ErrorPanel>
      ) : !me ? (
        <div tabIndex={-1} ref={retried ? focusIt : undefined}>
          <SkeletonRows label="Loading your profile…" />
        </div>
      ) : (
        <>
          <Identity me={me} focus={retried} onChanged={changed} />
          {!central && (
          <Card id="prof-who" icon="terminal" title="Who the server runs as">
            <dl className="sp-facts sp-facts-rows">
              <div><dt>Unix user</dt><dd>{me.principal.user}</dd></div>
              <div><dt>UID</dt><dd>{me.principal.uid}</dd></div>
            </dl>
            <p className="sp-sub">You are the only principal: runs, files and settings are this user's.</p>
          </Card>
          )}
          {out !== "yes" && (
          <Card id="prof-session" icon="clock" title="This session">
            <dl className="sp-facts sp-facts-rows">
              <div><dt>Started</dt><dd><Ago iso={me.session.started_at} /></dd></div>
              <div>
                <dt>Expires</dt>
                <dd>{me.session.expires_at ? <Ago iso={me.session.expires_at} /> : "Ends when you sign out"}</dd>
              </div>
            </dl>
          </Card>
          )}
          {central && out !== "yes" && <ConnectRunner />}
          <Paths paths={me.paths} />
        </>
      )}
      <Theme />
      <Views />
    </div>
  );
}
