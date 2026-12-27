import "./shell.css";
import { useMediaQuery } from "@mantine/hooks";
import { Outlet, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AccessContext, SINGLE, type Who } from "../access";
import { NO_ACCESS, type ServerVersion, getAccess, getAuthConfig, getVersion } from "../api";
import { useLiveStatus } from "../live";
import { ServerContext } from "../server";
import { sharedMe } from "../shared";
import { CrumbContext, NO_CRUMB, type PageCrumb } from "./crumb";
import { LayoutContext } from "./layout";
import { Sidebar } from "./Sidebar";
import { TabBar } from "./TabBar";
import { TopBar } from "./TopBar";

// The breakpoints of ui-spec §4.11: phone < 768 px (tab bar), tablet 768–1199 px (sidebar folded
// to the rail by default), desktop ≥ 1200 px. Read at first render, so a phone never shows the
// sidebar for a frame.
export const PHONE = "(max-width: 767.98px)";
export const TABLET = "(max-width: 1199.98px)";
const NOW = { getInitialValueInEffect: false };

/** The section a path belongs to, as NAV names it (Home on `/` only); null for the pages outside the
 * sections (Account, Admin, not found). */
export function sectionOf(pathname: string): string | null {
  const first = pathname.split("/")[1];
  if (!first) return "home";
  return { runs: "runs", performance: "performance", review: "review", launch: "launch", catalog: "catalog", compute: "environments", profiles: "environments" }[first] ?? null;
}

/** The Paper shell (ui-spec §7): top bar, foldable sidebar or phone tab bar, and the page. On desktop
 * and tablet the top bar and the sidebar are fixed and only the page scrolls. */
export function AppShell() {
  const [server, setServer] = useState<ServerVersion | null>(null);
  const [down, setDown] = useState<string | null>(null);
  // The status follows the live stream (FU-P3-79): while it reconnects the server is not
  // reached, and each reconnection reads GET /version again, as the server may have changed.
  const live = useLiveStatus();
  const [reads, setReads] = useState(0);
  const lost = useRef(false);
  useEffect(() => {
    if (live === "reconnecting") lost.current = true;
    else if (live === "live" && (lost.current || down)) {
      lost.current = false;
      setReads((n) => n + 1);
    }
    // `down` is read, not watched: a failed re-read while live must not trigger another one.
  }, [live]);
  useEffect(() => {
    const controller = new AbortController();
    getVersion(controller.signal)
      .then((v) => {
        setServer(v);
        setDown(null);
      })
      .catch((e: Error) => controller.signal.aborted || setDown(e.message));
    return () => controller.abort();
  }, [reads]);
  // The multi-user mode and who the caller is in it (P4): single mode answers no `auth/config`.
  const [who, setWho] = useState<Who>(SINGLE);
  useEffect(() => {
    let current = true;
    getAuthConfig()
      .then((config) => (config?.mode === "central" ? getAccess(sharedMe) : null))
      .then((access) => current && setWho({ central: access !== null, access: access ?? NO_ACCESS, ready: true }));
    return () => {
      current = false;
    };
  }, []);
  const reached = live === "reconnecting" || down ? null : server;
  const unreached = live === "reconnecting" ? "The live stream is reconnecting." : down;

  // The section colour: one attribute on <html>, so shell.css gives every button of the page, and of
  // its dialogs, the section's colour.
  const section = useRouterState({ select: (s) => sectionOf(s.location.pathname) });
  useEffect(() => {
    const root = document.documentElement;
    if (section) root.dataset.pageSection = section;
    else delete root.dataset.pageSection;
    return () => void delete root.dataset.pageSection;
  }, [section]);

  const phone = useMediaQuery(PHONE, false, NOW) ?? false;
  const tablet = useMediaQuery(TABLET, false, NOW) ?? false;
  // The reader's own fold wins over the breakpoint's default.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? !tablet;
  const [crumb, setCrumb] = useState<PageCrumb>(NO_CRUMB);
  const [titleRow, setTitleRow] = useState<HTMLElement | null>(null);
  const [headSlot, setHeadSlot] = useState<HTMLElement | null>(null);
  // Only the page scrolls on desktop and tablet (shell.css): a new page starts at its top.
  const main = useRef<HTMLElement>(null);
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  useEffect(() => {
    if (main.current) main.current.scrollTop = 0;
  }, [pathname]);

  return (
    <ServerContext.Provider value={server}>
      <AccessContext.Provider value={who}>
        <CrumbContext.Provider value={setCrumb}>
          <LayoutContext.Provider value={{ phone, titleRow: phone ? titleRow : null, headSlot: phone ? null : headSlot }}>
            <div className="sp-shell" data-layout={phone ? "phone" : tablet ? "tablet" : "desktop"}>
              <TopBar phone={phone} server={reached} down={unreached} crumb={crumb} titleRow={setTitleRow} headSlot={setHeadSlot} />
              <div className="sp-body">
                {!phone && <Sidebar open={open} onFold={() => setChosen(!open)} server={reached} down={unreached} />}
                <main className="sp-main" ref={main}>
                  <Outlet />
                </main>
              </div>
              {phone && <TabBar />}
            </div>
          </LayoutContext.Provider>
        </CrumbContext.Provider>
      </AccessContext.Provider>
    </ServerContext.Provider>
  );
}
