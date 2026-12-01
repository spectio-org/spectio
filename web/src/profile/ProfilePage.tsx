import "../runs/runs.css";
import "./profile.css";
import { Button, type MantineColorScheme, Radio, useMantineColorScheme } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { useWho } from "../access";
import { type Me, signOut } from "../api";
import { nextSeq } from "../live";
import { sharedMe } from "../shared";
import { Icon, type IconName } from "../icons";
import { copyText } from "../runs/CopyMenu";
import { Ago } from "../shell/Ago";
import { usePageCrumb } from "../shell/crumb";
import { usePhone } from "../shell/layout";
import { CardHead } from "../shell/CardHead";
import { PageHead } from "../shell/PageHead";
import { Avatar } from "../shell/account/Avatar";
import { nameOf } from "../shell/account/ProfileBadge";
import { ErrorPanel, SkeletonRows } from "../shell/States";

// The Account page of 0.0.1 (FU-P3-112; ui-spec §4.10.1; boards LiteProfile, MLiteProfile), from
// the avatar in the top bar, in single-user mode: who the server runs as, this session and Sign
// out, the config paths (read-only, each with Copy) and the theme. `GET /me` answers paths only.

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
const THEMES: { value: MantineColorScheme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "auto", label: "System" },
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

/** The profile card (ui-spec §4.10.1): who you are on this server, from the `/me` principal. In
 * single mode that is the Unix user; in central mode the account, its role and its groups. */
function Identity({ me, focus }: { me: Me; focus: boolean }) {
  const { central } = useWho();
  const p = me.principal;
  const name = nameOf(me);
  const role = p.role ? ROLES[p.role] : null;
  const groups = p.groups ?? [];
  return (
    <Card id="prof-id" icon="person" title="Your account" focus={focus}>
      <div className="sp-prof-id">
        <Avatar name={name} size="lg" />
        <div className="sp-prof-id-text">
          <p className="sp-prof-name">{name}</p>
          {central && role && <p className="sp-prof-role">{role}</p>}
        </div>
      </div>
      <dl className="sp-facts">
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
        {THEMES.map(({ value, label }) => (
          <Radio key={value} size="sm" name="theme" value={value} label={label} checked={colorScheme === value} onChange={() => setColorScheme(value)} />
        ))}
      </div>
      <p className="sp-sub">Kept in this browser. System follows your device's setting.</p>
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
  const leave = () => {
    setOut("busy");
    signOut().then(
      () => setOut("yes"),
      (e: Error) => (setOutError(e.message), setOut("failed")),
    );
  };
  return (
    <div className="sp-page sp-prof">
      <PageHead section="home" icon="person" title={TITLE} sub={phone ? me && `${central ? "Central mode" : "Single-user mode"} · ${nameOf(me)}` : central ? SUB_CENTRAL : SUB} />
      {error ? (
        <ErrorPanel onRetry={() => (setRetried(true), load(nextSeq()))}>Your profile could not be read. {error}</ErrorPanel>
      ) : !me ? (
        <div tabIndex={-1} ref={retried ? focusIt : undefined}>
          <SkeletonRows label="Loading your profile…" />
        </div>
      ) : (
        <>
          <Identity me={me} focus={retried} />
          {!central && (
          <Card id="prof-who" icon="person" title="Who the server runs as">
            <dl className="sp-facts">
              <div><dt>Unix user</dt><dd>{me.principal.user}</dd></div>
              <div><dt>UID</dt><dd>{me.principal.uid}</dd></div>
            </dl>
            <p className="sp-sub">You are the only principal: runs, files and settings are this user's.</p>
          </Card>
          )}
          <Card id="prof-session" icon="clock" title="This session">
            {out === "yes" ? (
              <p role="status" className="sp-note" tabIndex={-1} ref={focusIt}>{SIGNED_OUT}</p>
            ) : (
              <>
                <dl className="sp-facts">
                  <div><dt>Started</dt><dd><Ago iso={me.session.started_at} /></dd></div>
                  <div>
                    <dt>Expires</dt>
                    <dd>{me.session.expires_at ? <Ago iso={me.session.expires_at} /> : "Ends when you sign out"}</dd>
                  </div>
                </dl>
                {out === "failed" && <p role="alert" className="sp-note sp-alert">Could not sign out. {outError}</p>}
                <Button variant="default" className="sp-prof-out" loading={out === "busy"} onClick={leave}>
                  Sign out of this session
                </Button>
              </>
            )}
          </Card>
          <Paths paths={me.paths} />
        </>
      )}
      <Theme />
      <p className="sp-sub">
        <Link to="/about">About Spectio</Link>
      </p>
    </div>
  );
}
