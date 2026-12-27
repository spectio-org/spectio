import "../runs/runs.css";
import "./compute.css";
import { Button } from "@mantine/core";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { useWho } from "../access";
import { ApiError, type Compute, type ExecutionProfile, type StoreFile, deleteCompute, getCompute, listComputes, listExecutionProfiles } from "../api";
import { usePhone } from "../shell/layout";
import { useServer } from "../server";
import { PageHead } from "../shell/PageHead";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { Toolbar, ToolbarSearch } from "../shell/Toolbar";
import { ComputeTile } from "./Cards";
import { ComputeForm } from "./ComputeForm";
import { idleNow, useClusterFacts } from "./Environment";
import { ComputeTable, ProfileTable, ViewToggle } from "./ComputeTables";
import { EMPTY_COMPUTE, computeFromItem } from "./fields";
import { type Item, type Kind, type Leaving, DeleteAsk, FILE_LINES, ManagedItem, WAITS, Waiting, focusAfter, itemId, takeNext } from "./Managed";
import { PROFILE_KIND, ProfileCards } from "./ProfilesPage";
import { computeSearch, computeTo } from "./search";
import { useBack } from "./back";
import { YourRunner, runnerName, useMyRunners } from "./Runner";
import { Tabs, tabIds } from "./Tabs";

// The Compute page (#408; ui-spec §4.8.1; Thomas 2026-12-01): the computes as one table (or cards,
// `?view=`), and the All profiles view (`?show=profiles`) for every profile at once. A compute opens
// its own page, where its profiles live. A phone always reads the cards.

const KIND: Kind<Compute> = {
  noun: "compute",
  nounPlural: "computes",
  newLabel: "New compute",
  sub: "Where runs execute, and what one run may ask for there",
  tag: "",
  idPrefix: "c",
  deleteNote: "A compute that a profile uses cannot be deleted: delete or move its profiles first.",
  list: (signal) => listComputes(signal),
  get: getCompute,
  remove: deleteCompute,
  duplicateHref: (c) => `/compute/new?from=${encodeURIComponent(c.name)}`,
  form: ({ item, duplicate, ...rest }) => (
    <ComputeForm
      initial={{ ...(item ? computeFromItem(item) : EMPTY_COMPUTE), ...(duplicate && { name: duplicate.name, ...(duplicate.clearLabel && { label: "" }) }) }}
      {...rest}
    />
  ),
};

export { computeSearch };

const fileNote = (file: StoreFile, noun: string) => FILE_LINES[file.state]?.(noun, file.path, file.detail ?? "") ?? null;

export function ComputePage() {
  const server = useServer();
  const phone = usePhone();
  const navigate = useNavigate();
  const search = computeSearch(useSearch({ strict: false }));
  const all = search.show === "profiles";
  // The profiles are read with the computes but fail on their own: the list of computes still works
  const [data, setData] = useState<{ computes: { items: Compute[]; file: StoreFile }; profiles: { items: ExecutionProfile[]; file: StoreFile; default?: string } | string } | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const who = useWho();
  const { central } = who;
  const mine_ = useMyRunners(central);
  const online = !!mine_.runners?.some((r) => r.online);
  const [said, setSaid] = useState("");
  const [query, setQuery] = useState("");
  const [asking, setAsking] = useState<{ kind: Pick<Kind<Item>, "noun" | "remove" | "deleteNote">; item: Item; compute: boolean } | null>(null);
  const load = useCallback(
    () => Promise.all([listComputes(), listExecutionProfiles().catch((e: Error) => e.message)]).then(
        ([computes, profiles]) => (setData({ computes, profiles }), setError(null)),
        (e: Error) => setError(e),
      ),
    [],
  );
  useEffect(() => {
    load().then(() => {
      const n = takeNext();
      if (n) (setSaid(n.say), focusAfter(n.focus, n.opener));
    });
  }, [load]);
  // the runner came back: read again what only it can answer
  const was = useRef(online);
  useEffect(() => {
    if (was.current === false && online) load();
    was.current = online;
  }, [online, load]);
  const items = data?.computes.items ?? [];
  // the facts are those of where the runs start (the server, or the runner while it is online)
  const slurmHere = who.ready && (!central || online) && items.some((i) => i.executor === "slurm");
  const cluster = useClusterFacts(slurmHere);
  // Every change of the page's search keeps the rest of it: the view and the segment
  const go = (patch: { view?: "table" | "cards"; show?: "profiles" }, replace = false) =>
    navigate({ to: "/compute", search: (prev: Record<string, unknown>) => Object.fromEntries(Object.entries({ ...computeSearch(prev), c: undefined, on: undefined, ...patch }).filter(([, v]) => v !== undefined)), replace });

  // no runner yet, or an offline one: the runner's card says so, not an error panel
  const slug = error instanceof ApiError ? error.slug : null;
  const noRunner = slug === "no-runner-connected" || (slug === "runner-offline" && central && !online);
  const cWhy = WAITS[data?.computes.file.state ?? "ok"] ?? null;
  const pData = data && typeof data.profiles !== "string" ? data.profiles : null;
  const pWhy = WAITS[pData?.file.state ?? "ok"] ?? null;
  const allProfiles = pData?.items ?? [];
  const cards = phone || search.view === "cards";
  const mine = items.filter((i) => !i.builtin).length;
  const profilesOf = (name: string) => allProfiles.filter((p) => p.compute === name);
  const idle = cluster.facts && pData ? (c: Compute) => (c.executor === "slurm" ? idleNow(cluster.facts, profilesOf(c.name)) : null) : undefined;
  // the column shows from the start where it can be filled, a dash until the facts are known
  // (a table keeps the columns it first had, so one learnt later, the mode or a runner, adds none)
  const idleColumn = items.some((i) => i.executor === "slurm") ? (idle ?? (() => null)) : undefined;
  const host = mine_.runners?.find((r) => r.online);
  const q = query.trim().toLowerCase();
  const shown = items.filter((i) => !q || [i.name, i.label ?? "", i.executor].some((t) => t.toLowerCase().includes(q))).sort((a, b) => (a.label ?? a.name).localeCompare(b.label ?? b.name));
  const countOf = (name: string) => (pData ? allProfiles.filter((p) => p.compute === name).length : null);
  // A new profile from here starts on the compute the server runs on, else the first one that works
  const first = items.find((c) => c.usable && c.name === server?.executor) ?? items.find((c) => c.usable) ?? items[0];
  const removedCompute = (item: Item) => {
    const i = items.findIndex((e) => e.name === item.name);
    const after = items[i + 1] ?? items[i - 1];
    setAsking(null);
    load().then(() => (setSaid(`Deleted ${item.name}`), focusAfter(after ? itemId(KIND, after.name) : null)));
  };
  const removedProfile = (item: Item) => {
    const i = allProfiles.findIndex((e) => e.name === item.name);
    const after = allProfiles[i + 1] ?? allProfiles[i - 1];
    setAsking(null);
    load().then(() => (setSaid(`Deleted ${item.name}`), focusAfter(after ? itemId(PROFILE_KIND, after.name) : "env-new-profile")));
  };
  const toggle = phone ? null : <ViewToggle name={all ? "profiles" : "computes"} cards={cards} onChange={(v) => go({ view: v ? "cards" : "table" }, true)} />;
  const primary = all ? (
    <Waiting why={pWhy} to={first ? `/compute/${encodeURIComponent(first.name)}/profiles/new` : "/compute"} primary icon="plus" id="env-new-profile">New profile</Waiting>
  ) : (
    <Waiting why={cWhy} to="/compute/new" primary icon="plus">New compute</Waiting>
  );

  return (
    <div className="sp-page sp-ws-page">
      <PageHead section="environments" title="Compute" sub={(data || noRunner) && KIND.sub} primary={data && !central ? primary : undefined} />
      <p role="status" className="sp-sr">{said}</p>
      {central && <YourRunner mine={mine_} onRetry={load} />}
      {error && !noRunner && <ErrorPanel onRetry={() => (setError(null), load())}>Compute could not be read. {error.message}</ErrorPanel>}
      {data === null && !error && <SkeletonRows rows={2} height={120} label="Loading computes…" />}
      {data && (
        <>
          {central && (
            <p className="sp-env-hint">
              Read from {host ? runnerName(host) : "your runner"}. To change them, edit <code>{all ? (pData?.file.path ?? "execution-profiles.toml") : data.computes.file.path}</code> there.
            </p>
          )}
          <Tabs
            label="Show"
            base="computes"
            value={all ? "profiles" : "computes"}
            onChange={(key) => go({ show: key === "profiles" ? "profiles" : undefined })}
            tabs={[
              { key: "computes", label: "Computes", icon: "rack", count: items.length },
              { key: "profiles", label: "All profiles", icon: "sliders", count: pData ? allProfiles.length : null },
            ]}
          />
          <div role="tabpanel" id={tabIds("computes", all ? "profiles" : "computes").panel} aria-labelledby={tabIds("computes", all ? "profiles" : "computes").tab} className="sp-ctab-panel">
            {!all && (
              <>
                {fileNote(data.computes.file, "computes") && (
                  <div className="sp-note" role={data.computes.file.state === "unreachable" ? undefined : "note"}>
                    {fileNote(data.computes.file, "computes")}{" "}
                    {data.computes.file.state === "unreachable" && <Button variant="default" size="xs" onClick={load}>Retry</Button>}
                  </div>
                )}
                {cWhy && <p id="env-waits" className="sp-env-hint">New compute, Edit, Duplicate and Delete: {cWhy.toLowerCase()}</p>}
                {cards ? (
                  <div className="sp-ws-list">
                    <Toolbar
                      label="Computes: search and display"
                      search={<ToolbarSearch label="Search computes" value={query} onChange={setQuery} placeholder="Search computes…" />}
                      actions={toggle}
                    />
                    {shown.length === 0 ? (
                      <p className="sp-env-hint sp-ws-none">No compute matches “{query}”.</p>
                    ) : (
                      <ul className="sp-tiles" aria-label="All computes">
                        {shown.map((item) => (
                          <li key={item.name}>
                            <ComputeTile compute={item} profiles={countOf(item.name)} idle={idle?.(item)} waitsFor={cWhy ? "env-waits" : undefined} onDelete={(c) => setAsking({ kind: KIND, item: c, compute: true })} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  <ComputeTable
                    computes={items}
                    profileCount={countOf}
                    idle={idleColumn}
                    waitsFor={cWhy ? "env-waits" : undefined}
                    query={query}
                    onQuery={setQuery}
                    toolbarExtra={toggle}
                    onDelete={(c) => setAsking({ kind: KIND, item: c, compute: true })}
                  />
                )}
                {mine === 0 && !central && !fileNote(data.computes.file, "computes") && (
                  <p className="sp-env-hint sp-ws-none">Only the built-in computes so far. New compute adds your own; its profiles say what a run asks for on it.</p>
                )}
              </>
            )}
            {all && (
              <>
                {pData && fileNote(pData.file, "profiles") && <div className="sp-note">{fileNote(pData.file, "profiles")}</div>}
                {pWhy && <p id="env-waits-p" className="sp-env-hint">New profile, Edit, Duplicate and Delete on a profile: {pWhy.toLowerCase()}</p>}
                {pData === null ? (
                  <ErrorPanel onRetry={load}>{`Profiles could not be read. ${data.profiles as string}`}</ErrorPanel>
                ) : cards ? (
                  <ProfileCards profiles={allProfiles} computes={items} query={query} onQuery={setQuery} toggle={toggle} defaultName={pData.default} waitsFor={pWhy ? "env-waits-p" : undefined} empty={central ? "No profile yet." : "No profile yet. A profile lives on a compute: open one and use New profile."} onDelete={(p) => setAsking({ kind: PROFILE_KIND, item: p, compute: false })} />
                ) : (
                  <ProfileTable
                    profiles={allProfiles}
                    computes={items}
                    defaultName={pData.default}
                    showCompute
                    emptyLabel={central ? "No profile yet." : "No profile yet. A profile lives on a compute: open one and use New profile."}
                    waitsFor={pWhy ? "env-waits-p" : undefined}
                    query={query}
                    onQuery={setQuery}
                    toolbarExtra={toggle}
                    onDelete={(p) => setAsking({ kind: PROFILE_KIND, item: p, compute: false })}
                  />
                )}
              </>
            )}
          </div>
        </>
      )}
      <DeleteAsk item={asking?.item ?? null} kind={asking?.kind ?? KIND} onClose={() => setAsking(null)} onDeleted={() => asking && (asking.compute ? removedCompute : removedProfile)(asking.item)} onReload={load} />
    </div>
  );
}

/** `/compute/new` (`?from=<name>` to duplicate): the form of a new compute. Save opens the new compute; Back and Cancel
 * return to where the user came from. */
export function NewComputePage({ from }: { from?: string }) {
  const navigate = useNavigate();
  const back = useBack();
  const leave = (how: Leaving, saved: Compute | null) =>
    how === "saved" && saved ? navigate({ ...computeTo(saved.name), replace: true }) : back(() => navigate({ to: "/compute", replace: true }));
  return <ManagedItem kind={KIND} name={null} from={from} leave={leave} />;
}
