import "../runs/runs.css";
import "./compute.css";
import { Button } from "@mantine/core";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useIsAdmin, useWho } from "../access";
import { ApiError, type Compute, type ExecutionProfile, type StoreFile, deleteCompute, getCompute, listComputes, listExecutionProfiles } from "../api";
import { label, memWords } from "../environments/fields";
import { type IconName, Icon } from "../icons";
import { useServer } from "../server";
import { usePhone } from "../shell/layout";
import { usePageCrumb } from "../shell/crumb";
import { PageHead } from "../shell/PageHead";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard, Tag } from "../shell/ui";
import { ComputeState, executorOf, figures, plural } from "./Cards";
import { ComputeForm } from "./ComputeForm";
import { EngineSettingsTab } from "./EngineSettingsTab";
import { LastWeekCard, PartitionsCard, freeOf, useClusterFacts, useFreeDisk } from "./Environment";
import { ProfileTable, ViewToggle } from "./ComputeTables";
import { EMPTY_COMPUTE, computeFromItem } from "./fields";
import { type Item, type Kind, DeleteAsk, FILE_LINES, WAITS, Waiting, duplicateWords, focusAfter, itemId, setNext, takeNext } from "./Managed";
import { PROFILE_KIND, ProfileCards } from "./ProfilesPage";
import { RulesTab } from "./RulesTab";
import { RunnerState, YourRunner, runnerName, useMyRunners } from "./Runner";
import { type Tab, computeTo, detailSearch, profileTo, tabOf, withDetail } from "./search";
import { Tabs, tabIds } from "./Tabs";

// A compute's page (Thomas 2026-12-01): a profile always belongs to one compute, so the profiles are
// below it. Tabs (`?tab=`): Overview (the facts), Profiles (its profiles as a table or cards), Engine
// settings (api §5.14 layer 1), Rules (layer 4, instance admins only) and Settings (the edit form, read
// only for a built-in). The head holds what applies to all of it.

const COMPUTE_KIND: Pick<Kind<Compute>, "noun" | "remove" | "deleteNote"> = {
  noun: "compute",
  remove: deleteCompute,
  deleteNote: "A compute that a profile uses cannot be deleted: delete or move its profiles first.",
};

type Profiles = { items: ExecutionProfile[]; file: StoreFile; default?: string };
type Data = { compute: Compute; file: StoreFile | null; profiles: Profiles | string };

/** The settings of a compute as facts: only the ones it has. */
function facts(c: Compute, serverNode: string): { key: string; icon: IconName; value: ReactNode }[] {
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

const fileNote = (file: StoreFile | null, noun: string) => (file ? (FILE_LINES[file.state]?.(noun, file.path, file.detail ?? "") ?? null) : null);

export function ComputeDetailPage({ name }: { name: string }) {
  const server = useServer();
  const phone = usePhone();
  const navigate = useNavigate();
  const search = detailSearch(useSearch({ strict: false }));
  const admin = useIsAdmin();
  const asked = tabOf(search);
  const tab = asked === "rules" && !admin ? "overview" : asked;
  const engine = search.engine ?? "nextflow";
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<{ missing: boolean; text: string; slug?: string | null } | null>(null);
  const who = useWho();
  const { central } = who;
  const runners = useMyRunners(central);
  const online = !!runners.runners?.some((r) => r.online);
  const [said, setSaid] = useState("");
  const [asking, setAsking] = useState<{ kind: Pick<Kind<Item>, "noun" | "remove" | "deleteNote">; item: Item; compute: boolean } | null>(null);
  const [query, setQuery] = useState("");
  const load = useCallback(
    () =>
      Promise.all([getCompute(name), listComputes().then((l) => l.file, () => null), listExecutionProfiles().catch((e: Error) => e.message)]).then(
        ([compute, file, profiles]) => (setData({ compute, file, profiles }), setFailed(null)),
        (e: Error) => setFailed(e instanceof ApiError && e.status === 404 ? { missing: true, text: `No compute named ${name}` } : { missing: false, text: e.message, slug: e instanceof ApiError ? e.slug : null }),
      ),
    [name],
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
  const compute = data?.compute ?? null;
  // where the runs start says its cluster and its disk: the server with one user, else the runner
  const oneUser = who.ready && !central;
  const cluster = useClusterFacts(who.ready && (oneUser ? compute?.executor === "slurm" : online));
  const free = useFreeDisk(oneUser);
  usePageCrumb(compute ? label(compute) : "…");
  const go = (patch: Parameters<typeof withDetail>[0], replace = false) => navigate({ to: "/compute/$name", params: { name }, search: withDetail(patch), replace });

  if (failed?.missing) {
    return (
      <div className="sp-page">
        <h1 className="sp-page-title" tabIndex={-1}>{failed.text}</h1>
        <p>It may have been deleted in another tab. <Link to="/compute">All computes</Link></p>
      </div>
    );
  }
  if (failed && (failed.slug === "no-runner-connected" || (failed.slug === "runner-offline" && central && !online))) {
    return (
      <div className="sp-page">
        <PageHead section="environments" title={name} />
        <YourRunner mine={runners} onRetry={load} />
      </div>
    );
  }
  if (failed) {
    return (
      <div className="sp-page">
        <PageHead section="environments" title={name} />
        <ErrorPanel onRetry={() => (setFailed(null), load())}>{name} could not be read. {failed.text}</ErrorPanel>
      </div>
    );
  }
  if (!data || !compute) {
    return (
      <div className="sp-page">
        <SkeletonRows rows={2} height={120} label="Loading the compute…" />
      </div>
    );
  }

  const cWhy = WAITS[data.file?.state ?? "ok"] ?? null;
  const pData = typeof data.profiles === "string" ? null : data.profiles;
  const pWhy = WAITS[pData?.file.state ?? "ok"] ?? null;
  const mine = (pData?.items ?? []).filter((p) => p.compute === name);
  const cards = phone || search.view === "cards";
  const node = server?.executor === "slurm" ? (server.node ?? "the server") : "this machine";
  const serverRuns = server?.runs_root;
  const myRunner = runners.runners?.find((r) => r.online) ?? runners.runners?.[0];
  const where: { key: string; icon: IconName; value: ReactNode }[] = central
    ? myRunner
      ? [
          { key: "Runner", icon: "terminal", value: <span>{runnerName(myRunner)} <RunnerState online={myRunner.online} /> {!online && "Launches are refused until it reconnects."}</span> },
          ...(cluster.facts?.runs ? [{ key: "Runs folder", icon: "folder" as IconName, value: <span className="sp-mono">{cluster.facts.runs.path}</span> }] : []),
          ...(freeOf(cluster.facts?.runs) ? [{ key: "Free on that disk", icon: "rack" as IconName, value: freeOf(cluster.facts?.runs) }] : []),
        ]
      : []
    : who.ready && server
      ? [
          { key: "Runner", icon: "terminal", value: <span>{server.node} · built into this server <RunnerState online /></span> },
          { key: "Runs folder", icon: "folder", value: <span className="sp-mono">{serverRuns}</span> },
          ...(free ? [{ key: "Free on that disk", icon: "rack" as IconName, value: free }] : []),
        ]
      : [];
  const duplicateTo = `/compute/new?from=${encodeURIComponent(name)}`;
  const noProfiles = `No profile uses ${label(compute)} yet.${central ? "" : " New profile saves the CPUs, memory, time and GPU a pipeline asks for here."}`;
  const removedProfile = (item: Item) => {
    const i = mine.findIndex((e) => e.name === item.name);
    const after = mine[i + 1] ?? mine[i - 1];
    setAsking(null);
    load().then(() => (setSaid(`Deleted ${item.name}`), focusAfter(after ? itemId(PROFILE_KIND, after.name) : "env-new-profile")));
  };
  const removedCompute = (item: Item) => {
    setAsking(null);
    setNext({ say: `Deleted ${item.name}`, focus: null });
    navigate({ to: "/compute" });
  };
  const saved = (item: Compute) => {
    load().then(() => (setSaid(`Saved ${item.name}`), focusAfter(null)));
    go({ tab: "overview" }, true);
  };

  const newProfile = central ? undefined : <Waiting why={pWhy} to={`/compute/${encodeURIComponent(name)}/profiles/new`} primary icon="plus" id="env-new-profile">New profile</Waiting>;
  const tabs = [
    { key: "overview", label: "Overview", icon: "info" },
    { key: "profiles", label: "Profiles", icon: "sliders", count: pData ? mine.length : null },
    { key: "engine", label: "Engine settings", icon: "braces" },
    ...(admin ? [{ key: "rules", label: "Rules", icon: "shield" } as const] : []),
    { key: "settings", label: "Settings", icon: "pencil" },
  ] as const;
  const panel = (key: Tab, children: ReactNode) => (
    <div role="tabpanel" id={tabIds("compute", key).panel} aria-labelledby={tabIds("compute", key).tab} className="sp-ctab-panel">
      {children}
    </div>
  );
  const toggle = phone ? null : <ViewToggle name="profiles" cards={cards} onChange={(v) => go({ view: v ? "cards" : "table" }, true)} />;

  return (
    <div className="sp-page sp-ws-page">
      <PageHead
        section="environments"
        icon={executorOf(compute.executor).icon}
        title={label(compute)}
        sub={
          <span className="sp-detail-sub">
            <ComputeState compute={compute} />
            <Tag>{executorOf(compute.executor).word}</Tag>
            {compute.label && <span className="sp-mono sp-env-hint">{compute.name}</span>}
            {compute.builtin && <Tag icon="lock">Built-in</Tag>}
          </span>
        }
        primary={tab === "profiles" ? newProfile : undefined}
        secondary={compute.builtin && !central ? [<Button key="dup" component={Link} to={duplicateTo} variant="default" leftSection={<Icon name="copy" />} aria-label={`Duplicate to edit ${name}`}>{duplicateWords(compute)}</Button>] : undefined}
        more={
          compute.builtin || central
            ? undefined
            : [
                { label: "Duplicate", icon: "copy", onClick: () => navigate({ to: "/compute/new", search: { from: name } }) },
                { label: "Delete", icon: "trash", destructive: true, onClick: () => setAsking({ kind: COMPUTE_KIND, item: compute, compute: true }) },
              ]
        }
      />
      <p role="status" className="sp-sr">{said}</p>
      {!compute.usable && (
        <p className="sp-detail-why">
          <Icon name="alert" />
          {`Not usable: ${compute.unusable_reason}`}
        </p>
      )}
      {fileNote(data.file, "computes") && <div className="sp-note" role={data.file?.state === "unreachable" ? undefined : "note"}>{fileNote(data.file, "computes")}{" "}{data.file?.state === "unreachable" && <Button variant="default" size="xs" onClick={load}>Retry</Button>}</div>}
      {cWhy && <p id="env-waits" className="sp-env-hint">Edit, Duplicate and Delete: {cWhy.toLowerCase()}</p>}
      <Tabs label={`${label(compute)}`} base="compute" tabs={[...tabs]} value={tab} onChange={(key) => go({ tab: key })} />

      {tab === "overview" &&
        panel(
          "overview",
          <>
          <SectionCard title="Details" icon={executorOf(compute.executor).icon} section="environments" description="Where runs execute, and what they may ask for here">
            <dl className="sp-facts">
              {[
                ...facts(compute, node),
                ...where,
                { key: "Profiles", icon: "sliders" as IconName, value: pData ? <Link {...computeTo(name, "profiles")}>{mine.length === 0 ? "No profile yet" : plural(mine.length, "profile")}</Link> : "Could not be read" },
              ].map((f) => (
                <div key={f.key}>
                  <dt>{f.key}</dt>
                  <dd>
                    <Icon name={f.icon} />
                    {f.value}
                  </dd>
                </div>
              ))}
            </dl>
          </SectionCard>
          {(oneUser || (central && online)) && compute.executor === "slurm" && <PartitionsCard cluster={cluster} profiles={mine} />}
          {pData && mine.length > 0 && (
            <SectionCard
              title="Profiles"
              icon="sliders"
              section="environments"
              description="What a run asks for on this compute"
              actions={<Button component={Link} to={`/compute/${encodeURIComponent(name)}?tab=profiles`} variant="default">{`All ${mine.length}`}</Button>}
            >
              <ul className="sp-minilist" aria-label="Profiles">
                {mine.slice(0, 4).map((p) => (
                  <li key={p.name}>
                    <Link {...profileTo(p.compute, p.name)}>{label(p)}</Link>
                    <span className="sp-env-hint">{figures(p).map((f) => `${f.value}${f.unit ? ` ${f.unit}` : ""} ${f.caption}`).join(" · ") || "The engine's own defaults"}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}
          {pData && mine.length > 0 && <LastWeekCard profiles={mine.map((p) => p.name)} />}
          </>,
        )}

      {tab === "profiles" &&
        panel(
          "profiles",
          <>
            {pData && fileNote(pData.file, "profiles") && <div className="sp-note">{fileNote(pData.file, "profiles")}</div>}
            {pWhy && <p id="env-waits-p" className="sp-env-hint">New profile, Edit, Duplicate and Delete on a profile: {pWhy.toLowerCase()}</p>}
            {pData === null ? (
              <ErrorPanel onRetry={load}>{`Profiles could not be read. ${data.profiles as string}`}</ErrorPanel>
            ) : cards ? (
              <ProfileCards profiles={mine} computes={null} query={query} onQuery={setQuery} toggle={toggle} defaultName={pData.default} waitsFor={pWhy ? "env-waits-p" : undefined} empty={noProfiles} onDelete={(p) => setAsking({ kind: PROFILE_KIND, item: p, compute: false })} />
            ) : (
              <ProfileTable
                profiles={mine}
                computes={[compute]}
                defaultName={pData.default}
                showCompute={false}
                emptyLabel={noProfiles}
                waitsFor={pWhy ? "env-waits-p" : undefined}
                query={query}
                onQuery={setQuery}
                toolbarExtra={toggle}
                onDelete={(p) => setAsking({ kind: PROFILE_KIND, item: p, compute: false })}
              />
            )}
          </>,
        )}

      {tab === "engine" && panel("engine", <EngineSettingsTab compute={compute} engine={engine} onEngine={(e) => go({ engine: e }, true)} />)}
      {tab === "rules" && panel("rules", <RulesTab compute={compute} engine={engine} onEngine={(e) => go({ engine: e }, true)} />)}

      {tab === "settings" &&
        panel(
          "settings",
          <ComputeForm key={compute.etag} initial={{ ...EMPTY_COMPUTE, ...computeFromItem(compute) }} etag={compute.etag} readOnly={compute.builtin || central} onSaved={saved} onCancel={() => go({ tab: "overview" }, true)} onReload={load} />,
        )}

      <DeleteAsk
        item={asking?.item ?? null}
        kind={asking?.kind ?? COMPUTE_KIND}
        onClose={() => setAsking(null)}
        onDeleted={() => asking && (asking.compute ? removedCompute : removedProfile)(asking.item)}
        onReload={load}
      />
    </div>
  );
}
