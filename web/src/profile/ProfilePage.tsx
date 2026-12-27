import "../runs/runs.css";
import "./profile.css";
import { Link } from "@tanstack/react-router";
import { ActionIcon, Button, type MantineColorScheme, SegmentedControl, useMantineColorScheme } from "@mantine/core";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useWho } from "../access";
import { ApiError, type Me, deleteAvatar, putAvatar, signOut } from "../api";
import { nextSeq } from "../live";
import { announceMeChanged, sharedMe } from "../shared";
import { Icon, type IconName } from "../icons";
import { CopyButton, copyText } from "../runs/CopyMenu";
import { Ago } from "../shell/Ago";
import { usePageCrumb } from "../shell/crumb";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { Avatar } from "../shell/account/Avatar";
import { nameOf } from "../shell/account/ProfileBadge";
import { PHOTO_TYPES, PhotoError, preparePhoto } from "../shell/account/photo";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard } from "../shell/ui";
import { Tokens } from "./Tokens";

// The Account page (ui-spec §4.10; board Proposal-Profile-A): Sign out in the head, then Account
// (who you are and this session), Access tokens, Preferences (this browser's theme and remembered
// views) and, on a one-user server, Server: the folders it keeps its files in.

const TITLE = "Account";
const SUB = "You, your access tokens and your preferences";
const SIGN_IN_COMMAND = "spectio login --print-link";
/** Central mode's sign-in page, served by the server, outside the app. */
const SIGN_IN_PAGE = "/auth/link";

const PATHS: { key: keyof NonNullable<Me["paths"]>; label: string; what: string }[] = [
  { key: "config_file", label: "Config file", what: "the config file path" },
  { key: "data_dir", label: "Data", what: "the data directory path" },
  { key: "db_dir", label: "Database", what: "the database directory path" },
  { key: "observed_dir", label: "Observed runs", what: "the observed runs directory path" },
];
const THEMES: { value: MantineColorScheme; label: string; icon: IconName }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "auto", label: "System", icon: "laptop" },
];

const focusIt = (el: HTMLElement | null) => el?.focus();
const ROLES = { admin: "Admin", user: "User" } as const;

/** The picture and what changes it: a file to choose (previewed, then saved or cancelled), and going back
 * to the sign-in provider's picture or to the initials. A refusal is written under the buttons. */
function Photo({ me, name, onChanged, children }: { me: Me; name: string; onChanged: () => void; children: ReactNode }) {
  const p = me.principal;
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<{ blob: Blob; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const change = useRef<HTMLButtonElement>(null);
  useEffect(() => () => (chosen ? URL.revokeObjectURL(chosen.url) : undefined), [chosen]);
  // after Save or Remove the button pressed is gone: focus goes back to Change photo
  useEffect(() => (done ? change.current?.focus() : undefined), [done]);
  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    setDone("");
    try {
      const blob = await preparePhoto(file);
      setChosen({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setChosen(null);
      setError(e instanceof PhotoError ? e.message : "Could not read that file.");
    }
  };
  const run = (work: () => Promise<unknown>, failure: string, said: string) => {
    setBusy(true);
    setError("");
    setDone("");
    work().then(
      () => (setChosen(null), setDone(said), onChanged()),
      (e: Error) => setError(e instanceof ApiError && e.status === 415 ? "The server does not accept that image: use a PNG, JPEG or WebP photo." : `${failure} ${e.message}`),
    ).finally(() => setBusy(false));
  };
  const uploaded = p.avatar_source === "upload";
  return (
    <div className="sp-photo">
      <Avatar name={name} src={chosen?.url ?? p.avatar_url} size="lg" decorative />
      <div className="sp-photo-who">{children}</div>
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
              <Button size="xs" loading={busy} onClick={() => run(() => putAvatar(chosen.blob), "Could not save the photo.", "Photo saved.")}>
                Save photo
              </Button>
              <Button size="xs" variant="default" disabled={busy} onClick={() => (flushSync(() => setChosen(null)), change.current?.focus())}>
                Cancel
              </Button>
            </>
          ) : (
            <>
              <Button ref={change} size="xs" variant="default" leftSection={<Icon name="image" />} onClick={() => input.current?.click()}>
                Change photo
              </Button>
              {uploaded && (
                <Button size="xs" variant="subtle" loading={busy} onClick={() => run(deleteAvatar, "Could not remove the photo.", "Photo removed.")}>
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
      <p role="status" className="sp-acct-done sp-photo-done">
        {done && <><Icon name="check" /> {done}</>}
      </p>
    </div>
  );
}

/** Who you are (the `/me` principal) and this session. In single mode that is the Unix user; with
 * several users the account, its role and its groups with your role in each. */
function Identity({ me, central, onChanged }: { me: Me; central: boolean; onChanged: () => void }) {
  const p = me.principal;
  const name = nameOf(me);
  const role = central ? (p.role ? ROLES[p.role] : null) : "Only user of this server";
  const groups = p.groups ?? [];
  return (
    <SectionCard id="prof-id" icon="person" title="Account" description="Who you are signed in as" collapsible>
      <Photo me={me} name={name} onChanged={onChanged}>
        <p className="sp-prof-name">{name}</p>
        {role && <p className="sp-prof-role">{role}</p>}
      </Photo>
      <dl className="sp-acct-facts">
        {p.email && <div><dt>Email</dt><dd>{p.email}</dd></div>}
        <div><dt>Sign-in</dt><dd>{central ? (p.provider ?? "Single sign-on") : "Unix account"}</dd></div>
        {!central && <div><dt>Unix user</dt><dd>{p.user} ({p.uid})</dd></div>}
        <div><dt>Signed in</dt><dd><Ago iso={me.session.started_at} /></dd></div>
        <div>
          <dt>Session ends</dt>
          <dd>{me.session.expires_at ? <><Ago iso={me.session.expires_at} />, if not used</> : "When you sign out"}</dd>
        </div>
        {central && (
          <div>
            <dt>Groups</dt>
            <dd>
              {groups.length
                ? groups.map((g, i) => (
                    <span key={g.id}>
                      {i > 0 && ", "}
                      {g.name} {g.role && <span className="sp-acct-grole">{g.role}</span>}
                    </span>
                  ))
                : "None"}
            </dd>
          </div>
        )}
      </dl>
    </SectionCard>
  );
}

/** The one-user server's folders, read-only, folded at first. */
function Server({ paths }: { paths: NonNullable<Me["paths"]> }) {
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
    <SectionCard id="prof-server" icon="server" title="Server" description="Where it keeps its files, on this machine" collapsible defaultOpen={false}>
      <dl className="sp-prof-paths">
        {PATHS.map(({ key, label, what }) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>
              <code>{paths[key]}</code>
              <ActionIcon variant="subtle" aria-label={`Copy ${what}`} onClick={() => copy(key, paths[key], what)}>
                <Icon name={copied === key ? "check" : "copy"} />
              </ActionIcon>
            </dd>
          </div>
        ))}
      </dl>
      <p className="sp-sub">Read-only. Change them in spectio.toml, then restart the server.</p>
      <p role="status" className="sp-sub">{said}</p>
    </SectionCard>
  );
}

/** The views the pages remember in this browser: table columns, their order and density, folded
 * sections, the graph's side panel. The theme (`spectio-color-scheme`) is not one of them. */
const VIEW_KEY = /^spectio(\.|-open:)/;

/** This browser's settings: the theme, and forgetting the remembered views so every page opens as it
 * does the first time. */
function Preferences() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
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
    <SectionCard id="prof-prefs" icon="sliders" title="Preferences" description="Only for you, saved in this browser" collapsible>
      <div className="sp-pref">
        <span id="prof-theme-label" className="sp-pref-name">Theme</span>
        <SegmentedControl
          aria-labelledby="prof-theme-label"
          name="theme"
          value={colorScheme}
          onChange={(v) => setColorScheme(v as MantineColorScheme)}
          data={THEMES.map(({ value, label, icon }) => ({
            value,
            label: <span className="sp-prof-theme"><Icon name={icon} />{label}</span>,
          }))}
        />
      </div>
      <div className="sp-pref">
        <span className="sp-pref-name">Remembered views</span>
        <span className="sp-muted sp-pref-what">Table columns, density, folded sections</span>
        <Button variant="default" className="sp-pref-act" leftSection={<Icon name="reload" />} aria-label="Forget remembered views" onClick={forget}>
          Forget
        </Button>
      </div>
      <p role="status" className="sp-sub">{said}</p>
    </SectionCard>
  );
}

export function AccountPage() {
  const phone = usePhone();
  const { central } = useWho();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  // "yes": signed out, one user; "gone": signed out, on the way to the sign-in page
  const [out, setOut] = useState<"no" | "busy" | "failed" | "yes" | "gone">("no");
  const [outError, setOutError] = useState("");
  // several users: the mode, or `/me` keeping the server's folders back
  const many = central || me?.paths === null;
  const signedOut = out === "yes" || out === "gone";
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
  useEffect(() => {
    const title = retried && me ? document.getElementById("prof-id-title") : null;
    title?.setAttribute("tabindex", "-1");
    title?.focus();
  }, [retried, !me]);
  // the picture changed: this page and the sidebar and top bar read `/me` again
  const changed = () => {
    const seq = nextSeq();
    announceMeChanged(seq);
    load(seq);
  };
  const leave = () => {
    setOut("busy");
    signOut().then(
      () => {
        setOut(many ? "gone" : "yes");
        setMe(null);
        announceMeChanged(nextSeq()); // the sidebar and top bar read `/me`, get 401 and drop the name
        if (many) window.location.replace(SIGN_IN_PAGE);
      },
      (e: Error) => (setOutError(e.message), setOut("failed")),
    );
  };
  const signOutButton = (
    <Button variant="default" leftSection={<Icon name="power" />} loading={out === "busy"} fullWidth={phone} onClick={leave}>
      Sign out
    </Button>
  );
  const failure = out === "failed" && <p role="alert" className="sp-note sp-alert">Could not sign out. {outError}</p>;
  const role = many ? (me?.principal.role ? ROLES[me.principal.role] : "") : "Only user";
  return (
    <div className="sp-page sp-prof">
      <PageHead
        section="home"
        icon="person"
        title={TITLE}
        sub={phone ? me && [nameOf(me), role].filter(Boolean).join(" · ") : SUB}
        secondary={signedOut || phone ? undefined : [signOutButton]}
      />
      {out === "gone" && (
        <p role="status" className="sp-note" tabIndex={-1} ref={focusIt}>Signed out. Opening the sign-in page…</p>
      )}
      {out === "yes" && (
        <div className="sp-note sp-acct-out">
          <p role="status" tabIndex={-1} ref={focusIt}>Signed out of this session.</p>
          <p>To sign in again, open the link the server printed, or run:</p>
          <div className="sp-acct-cmd">
            <code>{SIGN_IN_COMMAND}</code>
            <CopyButton text={SIGN_IN_COMMAND} name="Copy the sign-in command" />
          </div>
        </div>
      )}
      {!phone && failure}
      {!signedOut &&
        (error ? (
          <ErrorPanel onRetry={() => (setRetried(true), load(nextSeq()))}>Your account could not be read. {error}</ErrorPanel>
        ) : !me ? (
          <div tabIndex={-1} ref={retried ? focusIt : undefined}>
            <SkeletonRows label="Loading your account…" />
          </div>
        ) : (
          <Identity me={me} central={many} onChanged={changed} />
        ))}
      {!signedOut && <Tokens />}
      {out !== "gone" && <Preferences />}
      {!signedOut && !many && me?.paths && <Server paths={me.paths} />}
      {!signedOut && many && (
        <p className="sp-sub">
          Looking for your runner? It is in <Link to="/compute">Compute</Link>.
        </p>
      )}
      {phone && failure}
      {phone && !signedOut && signOutButton}
    </div>
  );
}
