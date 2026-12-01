import "../runs/runs.css";
import "./compute.css";
import { ActionIcon, Button } from "@mantine/core";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Compute, type ExecutionProfile, type StoreFile, deleteCompute, getCompute, listComputes, listExecutionProfiles } from "../api";
import { label, memWords } from "../environments/fields";
import { type IconName, Icon } from "../icons";
import { useServer } from "../server";
import { usePhone } from "../shell/layout";
import { PageHead } from "../shell/PageHead";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";
import { Toolbar, ToolbarSearch } from "../shell/Toolbar";
import { ComputeChip, ComputeState, ComputeTile, executorOf } from "./Cards";
import { type ComputeSearch as Search, computeSearch, withSearch } from "./search";
import { ComputeTable, ProfileTable, ViewToggle } from "./ComputeTables";
import { ComputeForm } from "./ComputeForm";
import { EMPTY_COMPUTE, computeFromItem } from "./fields";
import { type Item, type Kind, DeleteAsk, FILE_LINES, ManagedItem, WAITS, Waiting, duplicateWords, focusAfter, itemId, rowLabel, takeNext, waits } from "./Managed";
import { PROFILE_KIND, ProfileReceipts } from "./ProfilesPage";

// The Compute page (#408; ui-spec §4.8.1): two collapsible sections, Computes (the selected one's
// settings under its table) and Execution profiles, each a table by default or cards (`?view=`,
// `?pview=`; a phone always reads the cards). The selection is `?c=<name>`, so a reload keeps it.

const KIND: Kind<Compute> = {
  path: "/compute",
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
  owner: (c) => c.name,
  form: ({ item, duplicate, ...rest }) => (
    <ComputeForm
      initial={{ ...(item ? computeFromItem(item) : EMPTY_COMPUTE), ...(duplicate && { name: duplicate.name, ...(duplicate.clearLabel && { label: "" }) }) }}
      {...rest}
    />
  ),
};

export { computeSearch };

const kindWord = (c: Compute) => executorOf(c.executor).word;

/** The settings of a compute as facts: only the ones it has. */
function facts(c: Compute, serverNode: string): { key: string; icon: IconName; value: string }[] {
  const limits = [c.local?.cpus && `${c.local.cpus} CPUs`, c.local?.mem_mib && memWords(c.local.mem_mib)].filter(Boolean).join(" and ");
  return [
    { key: "Executor", icon: executorOf(c.executor).icon, value: c.executor === "slurm" ? "SLURM" : `Local, on ${serverNode}` },
    c.executor === "slurm"
      ? { key: "SLURM account", icon: "person", value: c.slurm?.account ?? "Your default account" }
      : { key: "Limits", icon: "cpu", value: limits ? `At most ${limits}` : "No limit" },
    { key: "Software", icon: "box", value: c.software.length ? c.software.join(" and ") : "None deployed" },
    ...(c.apptainer_args ? [{ key: "Apptainer arguments", icon: "terminal" as IconName, value: c.apptainer_args }] : []),
  ];
}

const fileNote = (file: StoreFile, noun: string) => FILE_LINES[file.state]?.(noun, file.path, file.detail ?? "") ?? null;

export function ComputePage() {
  const server = useServer();
  const phone = usePhone();
  const navigate = useNavigate();
  const search = computeSearch(useSearch({ strict: false }));
  const { c, on } = search;
  // The profiles are read with the computes but fail on their own: the list of computes still works
  const [data, setData] = useState<{ computes: { items: Compute[]; file: StoreFile }; profiles: { items: ExecutionProfile[]; file: StoreFile; default?: string } | string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [query, setQuery] = useState("");
  const [pquery, setPquery] = useState("");
  const [asking, setAsking] = useState<{ kind: Pick<Kind<Item>, "noun" | "remove" | "deleteNote">; item: Item; compute: boolean } | null>(null);
  const detail = useRef<HTMLHeadingElement>(null);
  const load = useCallback(
    () => Promise.all([listComputes(), listExecutionProfiles().catch((e: Error) => e.message)]).then(
        ([computes, profiles]) => (setData({ computes, profiles }), setError(null)),
        (e: Error) => setError(e.message),
      ),
    [],
  );
  useEffect(() => {
    load().then(() => {
      const n = takeNext();
      if (n) (setSaid(n.say), focusAfter(n.focus, n.opener));
    });
  }, [load]);
  // Every change of the page's search keeps the rest of it (the views, the filter)
  const go = useCallback((patch: Search, replace = true) => navigate({ to: "/compute", search: withSearch(patch), replace }), [navigate]);

  const items = data?.computes.items ?? [];
  const selected = items.find((i) => i.name === c) ?? items[0] ?? null;
  // The URL always names the selection, also when it is the first by default or a deleted one
  useEffect(() => {
    if (data && selected && c !== selected.name) go({ c: selected.name });
  }, [data, selected, c, go]);

  if (error) {
    return (
      <div className="sp-page">
        <PageHead section="environments" title="Compute" />
        <ErrorPanel onRetry={() => (setError(null), load())}>Compute could not be read. {error}</ErrorPanel>
      </div>
    );
  }
  const cWhy = WAITS[data?.computes.file.state ?? "ok"] ?? null;
  const pData = data && typeof data.profiles !== "string" ? data.profiles : null;
  const pWhy = WAITS[pData?.file.state ?? "ok"] ?? null;
  // A phone has no room for a table: it reads the cards
  const cCards = phone || search.view === "cards";
  const pCards = phone || search.pview === "cards";
  const onCompute = items.find((i) => i.name === on) ?? null;
  const q = query.trim().toLowerCase();
  const shown = items.filter((i) => !q || [i.name, i.label ?? "", kindWord(i)].some((t) => t.toLowerCase().includes(q)));
  const mine = items.filter((i) => !i.builtin).length;
  const allProfiles = pData?.items ?? [];
  const onProfiles = onCompute ? allProfiles.filter((p) => p.compute === onCompute.name) : allProfiles;
  const pq = pquery.trim().toLowerCase();
  const pShown = onProfiles.filter((p) => !pq || [p.name, p.label ?? "", p.compute, ...p.software].some((t) => t.toLowerCase().includes(pq)));
  const pick = () => phone && requestAnimationFrame(() => detail.current?.focus());
  const done = (say: string, focus: string | null) => load().then(() => (setSaid(say), focusAfter(focus)));
  const removedCompute = (item: Item) => {
    const i = items.findIndex((e) => e.name === item.name);
    const after = items[i + 1] ?? items[i - 1];
    setAsking(null);
    navigate({ to: "/compute", search: withSearch({ c: after?.name, ...(on === item.name && { on: undefined }) }), replace: true });
    done(`Deleted ${item.name}`, after ? itemId(KIND, after.name) : null);
  };
  const removedProfile = (item: Item) => {
    const i = onProfiles.findIndex((e) => e.name === item.name);
    const after = onProfiles[i + 1] ?? onProfiles[i - 1];
    setAsking(null);
    done(`Deleted ${item.name}`, after ? itemId(PROFILE_KIND, after.name) : "env-new-profile");
  };

  const node = server?.executor === "slurm" ? (server.node ?? "the server") : "this machine";
  const noProfiles = onCompute ? `No profile uses ${label(onCompute)} yet. New profile saves the CPUs, memory, time and GPU a pipeline asks for there.` : "No profile yet. New profile saves the CPUs, memory, time and GPU a pipeline asks for on a compute.";
  const countOf = (name: string) => (pData ? pData.items.filter((p) => p.compute === name).length : null);
  const filterChip = onCompute && (
    <Button variant="light" size="compact-sm" radius="xl" rightSection={<Icon name="cross" />} aria-label={`Show all profiles, not only those on ${onCompute.name}`} onClick={() => go({ on: undefined })}>
      On {label(onCompute)}
    </Button>
  );
  const toggle = (name: string, cards: boolean, key: "view" | "pview") =>
    phone ? null : <ViewToggle name={name} cards={cards} onChange={(v) => go({ [key]: v ? "cards" : "table" })} />;
  const countPill = (shownN: number, total: number) => <span className="sp-count">{shownN === total ? total : `${shownN} of ${total}`}</span>;

  return (
    <div className="sp-page sp-ws-page">
      <PageHead section="environments" title="Compute" sub={data && KIND.sub} />
      <p role="status" className="sp-sr">{said}</p>
      {data === null && <SkeletonRows rows={2} height={120} label="Loading computes…" />}
      {data && (
        <>
          <SectionCard
            id="env-computes"
            className="sp-ws-section"
            collapsible
            icon="cluster"
            section="environments"
            title={<>Computes {countPill(shown.length, items.length)}</>}
            description="Where a run's tasks execute"
            actions={<Waiting why={cWhy} to="/compute/new" primary icon="plus">New compute</Waiting>}
          >
            {fileNote(data.computes.file, "computes") && (
              <div className="sp-note" role={data.computes.file.state === "unreachable" ? undefined : "note"}>
                {fileNote(data.computes.file, "computes")}{" "}
                {data.computes.file.state === "unreachable" && <Button variant="default" size="xs" onClick={load}>Retry</Button>}
              </div>
            )}
            {cWhy && <p id="env-waits" className="sp-env-hint">New compute, Edit, Duplicate and Delete: {cWhy.toLowerCase()}</p>}
            {cCards ? (
              <div className="sp-ws-list">
                <Toolbar
                  label="Computes: search and display"
                  search={<ToolbarSearch label="Search computes" value={query} onChange={setQuery} placeholder="Search computes…" />}
                  actions={toggle("computes", true, "view")}
                />
                {shown.length === 0 ? (
                  <p className="sp-env-hint sp-ws-none">No compute matches “{query}”.</p>
                ) : (
                  <ul className="sp-tiles" aria-label="All computes">
                    {shown.map((item) => (
                      <li key={item.name}>
                        <ComputeTile compute={item} kind={KIND} profiles={countOf(item.name)} onPick={pick} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <ComputeTable
                computes={items}
                profileCount={countOf}
                selected={selected?.name ?? null}
                why={cWhy}
                query={query}
                onQuery={setQuery}
                toolbarExtra={toggle("computes", false, "view")}
                onPick={(item) => go({ c: item.name }, false)}
                onFilterProfiles={(item) => go({ on: item.name })}
                onDelete={(item) => setAsking({ kind: KIND, item, compute: true })}
              />
            )}
            {mine === 0 && !fileNote(data.computes.file, "computes") && (
              <p className="sp-env-hint sp-ws-none">Only the built-in computes so far. New compute adds your own; profiles say what a run asks for on it.</p>
            )}

            {selected && (
              <section className="sp-detail" aria-labelledby="env-detail">
                <div className="sp-detail-head">
                  <ComputeChip compute={selected} size="xl" />
                  <div className="sp-detail-title">
                    <h2 id="env-detail" ref={detail} tabIndex={-1}>{label(selected)}</h2>
                    <span className="sp-detail-sub">
                      {selected.label && <span className="sp-mono sp-env-hint">{selected.name}</span>}
                      <ComputeState compute={selected} />
                      <Tag>{kindWord(selected)}</Tag>
                      {selected.builtin && <Tag icon="lock">Built-in</Tag>}
                    </span>
                  </div>
                  <div className="sp-actions sp-ws-actions">
                    {!selected.builtin && <Waiting why={cWhy} to={`/compute/${encodeURIComponent(selected.name)}`} icon="pencil" aria-label={rowLabel(KIND, "Edit", selected.name)}>Edit</Waiting>}
                    <Waiting why={cWhy} to={`/compute/new?from=${encodeURIComponent(selected.name)}`} icon="copy" aria-label={rowLabel(KIND, duplicateWords(selected), selected.name)}>{duplicateWords(selected)}</Waiting>
                    {!selected.builtin && (
                      <ActionIcon variant="light" color="failed" size="lg" aria-label={rowLabel(KIND, "Delete", selected.name)} onClick={() => !cWhy && setAsking({ kind: KIND, item: selected, compute: true })} {...waits(cWhy)}>
                        <Icon name="trash" />
                      </ActionIcon>
                    )}
                  </div>
                </div>
                {!selected.usable && (
                  <p className="sp-detail-why">
                    <Icon name="alert" />
                    {`Not usable: ${selected.unusable_reason}`}
                  </p>
                )}
                <dl className="sp-facts">
                  {facts(selected, node).map((f) => (
                    <div key={f.key}>
                      <dt>{f.key}</dt>
                      <dd>
                        <Icon name={f.icon} />
                        {f.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}
          </SectionCard>

          <SectionCard
            id="env-profiles"
            className="sp-ws-section"
            collapsible
            icon="sliders"
            section="brand"
            title={<>Execution profiles {countPill(pShown.length, allProfiles.length)}</>}
            description="What a run asks for on a compute: CPUs, memory, time and GPU"
            actions={<Waiting why={pWhy} to={`/compute/profiles/new${onCompute ? `?compute=${encodeURIComponent(onCompute.name)}` : selected ? `?compute=${encodeURIComponent(selected.name)}` : ""}`} primary icon="plus" id="env-new-profile">New profile</Waiting>}
          >
            {pData && fileNote(pData.file, "profiles") && <div className="sp-note">{fileNote(pData.file, "profiles")}</div>}
            {pWhy && <p id="env-waits-p" className="sp-env-hint">New profile, Edit, Duplicate and Delete on a profile: {pWhy.toLowerCase()}</p>}
            {pData === null ? (
              <ErrorPanel onRetry={load}>{`Profiles could not be read. ${data.profiles as string}`}</ErrorPanel>
            ) : pCards ? (
              <div className="sp-ws-list">
                <Toolbar
                  label="Profiles: search and display"
                  search={<ToolbarSearch label="Search profiles" value={pquery} onChange={setPquery} placeholder="Search profiles…" />}
                  actions={<>{filterChip}{toggle("profiles", true, "pview")}</>}
                />
                {pShown.length === 0 ? (
                  <p className="sp-env-hint sp-ws-none">
                    {onProfiles.length === 0 ? noProfiles : "No profile matches."}
                  </p>
                ) : (
                  <ProfileReceipts computes={items} profiles={pShown} defaultName={pData.default} why={pWhy} onDelete={(p) => setAsking({ kind: PROFILE_KIND, item: p, compute: false })} />
                )}
              </div>
            ) : (
              <ProfileTable
                profiles={onProfiles}
                computes={items}
                defaultName={pData.default}
                emptyLabel={noProfiles}
                why={pWhy}
                query={pquery}
                onQuery={setPquery}
                toolbarExtra={<>{filterChip}{toggle("profiles", false, "pview")}</>}
                onFilterCompute={(name) => go({ on: name })}
                onDelete={(p) => setAsking({ kind: PROFILE_KIND, item: p, compute: false })}
              />
            )}
          </SectionCard>
        </>
      )}
      <DeleteAsk item={asking?.item ?? null} kind={asking?.kind ?? KIND} onClose={() => setAsking(null)} onDeleted={() => asking && (asking.compute ? removedCompute : removedProfile)(asking.item)} onReload={load} />
    </div>
  );
}

export const ComputeItemPage = ({ name, from }: { name: string | null; from?: string }) => <ManagedItem kind={KIND} name={name} from={from} />;
