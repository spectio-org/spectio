import "../runs/runs.css";
import "../compute/compute.css";
import "./catalog.css";
import "./pipeline.css";
import { ActionIcon, Button, Menu } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { ApiError, type CatalogItem, type Inspected, type Run, getCatalogEntry, inspect, listCatalog, listRuns } from "../api";
import { Icon } from "../icons";
import { Tabs, tabIds } from "../compute/Tabs";
import { RevisionList } from "../revisions/RevisionList";
import { listable } from "../revisions/useRevisions";
import { Ago } from "../shell/Ago";
import { EngineMark, markFor } from "../shell/EngineMark";
import { PhoneTitle, usePhone } from "../shell/layout";
import { usePageCrumb } from "../shell/crumb";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { RowActions, SectionCard, Tag } from "../shell/ui";
import { duration, formatDuration, plural, runWord, shortId, tone } from "../runs/stateWord";
import { DeleteAsk } from "./CatalogList";
import { CheckCard } from "./CheckCard";
import { Source, StateDot, Version } from "./CatalogTable";
import { ENGINES, entryLabel, mergeScopes, runsWith, sourceOf } from "./entry";
import { RunSettingsTab } from "./RunSettingsTab";
import { ScopeBadge } from "./ScopeBadge";
import { InputsTab } from "./PipelineInputs";
import { Outputs, Readme, RunHistory } from "./PipelineOverview";
import { type ParamGroup, type VersionRow, inputsOf, paramGroups, runsOfEntry, statsOf, valueLine, versionsOf } from "./pipelineData";

// The pipeline page (mockups Proposal-Pipeline-C and -H): /catalog/<name>. A header with the logo, the
// name, the version and the source, Launch as its one filled button; four figures from its runs; then
// tabs: Overview (run history, outputs, README), Inputs, Versions, Runs, Parameters and Run settings
// (api §5.14 layer 2). Only what the API serves: the entry, the catalog, the
// server's recent runs and `workflows:inspect`. Editing is /catalog/<name>/edit.

export type PipelineTab = "overview" | "inputs" | "versions" | "runs" | "parameters" | "run-settings";
export const PIPELINE_TABS: PipelineTab[] = ["overview", "inputs", "versions", "runs", "parameters", "run-settings"];
/** `?tab=`: a known tab other than Overview, else none. */
export const pipelineSearch = (search: Record<string, unknown>): { tab?: Exclude<PipelineTab, "overview"> } =>
  PIPELINE_TABS.includes(search.tab as PipelineTab) && search.tab !== "overview" ? { tab: search.tab as Exclude<PipelineTab, "overview"> } : {};

/** What the edit page leaves for this one: a line for the polite region, and whether Edit takes the focus back. */
export const handoff: { say: string; focusEdit: boolean } = { say: "", focusEdit: false };

const RUNS_READ = 50;
const GITHUB = "https://github.com/";

export type Read = { state: "loading" } | { state: "ok"; data: Inspected } | { state: "failed"; text: string };

interface Props {
  name: string;
  tab: PipelineTab;
  onTab: (tab: PipelineTab) => void;
  /** After Delete: the polite line, and the list takes over. */
  onDeleted: (say: string) => void;
}

/** The repository's web page, only for a location read as nf-core or GitHub; anything else has no link. */
function repoUrl(location: string): string | null {
  const { kind, short } = sourceOf(location);
  return kind === "nf-core" || kind === "github" ? `${GITHUB}${short}` : null;
}

export function PipelinePage({ name, tab, onTab, onDeleted }: Props) {
  const phone = usePhone();
  const [item, setItem] = useState<CatalogItem | null>(null);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [failed, setFailed] = useState<{ missing: boolean; text: string } | null>(null);
  const [round, setRound] = useState(0);
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [runsFailed, setRunsFailed] = useState(false);
  const [read, setRead] = useState<Read>({ state: "loading" });
  const [reads, setReads] = useState(0);
  const [asking, setAsking] = useState(false);
  const [said] = useState(handoff.say);
  usePageCrumb(item ? entryLabel(item) : name);

  useEffect(() => {
    getCatalogEntry(name).then(setItem, (e: Error) =>
      setFailed(e instanceof ApiError && e.status === 404 ? { missing: true, text: `No entry named ${name}` } : { missing: false, text: e.message }),
    );
    listCatalog().then((l) => setItems(l.items), () => undefined); // the versions and whose it is are extras
  }, [name, round]);
  useEffect(() => {
    const controller = new AbortController();
    listRuns({ limit: RUNS_READ }, controller.signal).then((page) => setRuns(page.items ?? []), () => setRunsFailed(true));
    return () => controller.abort();
  }, [round]);
  const etag = item?.etag;
  useEffect(() => {
    if (!item) return;
    const controller = new AbortController();
    setRead({ state: "loading" });
    inspect(item.location, item.revision, controller.signal, item.params_file, undefined, item.profile).then(
      (data) => setRead({ state: "ok", data }),
      (e: Error) => !controller.signal.aborted && setRead({ state: "failed", text: e.message }),
    );
    return () => controller.abort();
    // the entry changes with its etag; `item` itself is set once per read
    // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  }, [etag, reads]);

  // opens on the page's heading; after Cancel or Save of the edit page, on its Edit link
  const ready = !!item || !!failed;
  useEffect(() => {
    if (!ready) return;
    const target = (handoff.focusEdit && document.getElementById("pl-edit")) || document.querySelector<HTMLElement>("h1");
    target?.focus();
    handoff.focusEdit = false;
    handoff.say = "";
  }, [ready]);

  const mine = useMemo(() => (item ? runsOfEntry(item, runs) : []), [item, runs]);
  const stats = useMemo(() => statsOf(mine), [mine]);
  const merged = useMemo(() => mergeScopes(items), [items]);
  const row = item && merged.find((e) => e.name === item.name);
  const versions = useMemo(() => (item ? versionsOf(item, items, mine) : []), [item, items, mine]);
  const reload = () => setRound((r) => r + 1);

  if (failed?.missing) {
    return (
      <div className="sp-page">
        <h1 className="sp-page-title" tabIndex={-1}>{failed.text}</h1>
        <p>It may have been deleted in another tab. <Link to="/catalog">The Launchpad</Link></p>
      </div>
    );
  }
  if (failed) {
    return (
      <div className="sp-page">
        <h1 className="sp-page-title" tabIndex={-1}>{name}</h1>
        <ErrorPanel onRetry={() => (setFailed(null), reload())}>{name} could not be read. {failed.text}</ErrorPanel>
      </div>
    );
  }
  if (!item) return <SkeletonRows label="Loading the pipeline…" rows={3} height={96} />;

  const label = entryLabel(item);
  const url = repoUrl(item.location);
  const source = sourceOf(item.location);
  const mark = markFor(item.engine, source.kind === "nf-core" ? source.short : null);
  const panel = (key: PipelineTab, children: ReactNode) => (
    <div role="tabpanel" id={tabIds("pipeline", key).panel} aria-labelledby={tabIds("pipeline", key).tab} className="sp-ctab-panel">
      {children}
    </div>
  );
  const loadingRuns = runs === null && !runsFailed;
  const tabs = [
    { key: "overview", label: "Overview", icon: "info" },
    { key: "inputs", label: "Inputs", icon: "file", count: read.state === "ok" ? inputsOf(read.data).length : null },
    { key: "versions", label: "Versions", icon: "tag", count: versions.length },
    { key: "runs", label: "Runs", icon: "runs", count: runs ? mine.length : null },
    { key: "parameters", label: "Parameters", icon: "sliders", count: read.state === "ok" ? paramGroups(read.data.schema, read.data.defaults).reduce((n, g) => n + g.rows.length, 0) : null },
    { key: "run-settings", label: "Run settings", icon: "layers" },
  ] as const;

  return (
    <div className="sp-page sp-pl">
      {phone && <PhoneTitle title={label} sub={<span className="sp-mono">{sourceOf(item.location).short}</span>} />}
      <p role="status" className="sp-sr">{said}</p>
      <header className="sp-pl-head">
        <span className="sp-lp-mark sp-pl-mark">
          {mark && <img className="sp-engine-mark" src={mark.src} width={40} height={40} alt="" />}
        </span>
        <div className="sp-pl-title">
          {!phone && <h1 className="sp-page-title" tabIndex={-1}>{label}</h1>}
          {item.label && !phone && <p className="sp-sub sp-pl-name sp-mono">{item.name}</p>}
          <div className="sp-pl-tags">
            <Tag><EngineMark engine={item.engine} size={16} named />{ENGINES[item.engine]}</Tag>
            <Version revision={item.revision} />
            {row?.scope && <ScopeBadge scope={row.scope} alsoShared={row.alsoShared} />}
            {url ? (
              <a className="sp-pl-link" href={url} target="_blank" rel="noopener noreferrer">
                <Source location={item.location} />
                <Icon name="externalLink" />
                <span className="sp-sr"> (opens in a new tab)</span>
              </a>
            ) : (
              <Source location={item.location} />
            )}
          </div>
        </div>
        <div className="sp-pl-actions">
          <Button renderRoot={(props) => <Link to="/launch" search={{ pipeline: item.name }} {...props} />} variant="filled" leftSection={<Icon name="runs" />} id="pl-launch">
            {item.revision ? `Launch ${item.revision}` : "Launch"}
          </Button>
          <Button renderRoot={(props) => <Link to="/catalog/$name/edit" params={{ name: item.name }} {...props} />} variant="default" leftSection={<Icon name="pencil" />} id="pl-edit">
            Edit
          </Button>
          <Menu position="bottom-end" withinPortal returnFocus>
            <Menu.Target>
              <ActionIcon variant="default" size="lg" aria-label="More actions">
                <Icon name="more" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item renderRoot={(props) => <Link to="/catalog/new" search={{ from: item.name }} {...props} />} leftSection={<Icon name="copy" />}>Duplicate</Menu.Item>
              <Menu.Divider />
              <Menu.Item className="sp-menu-danger" color="failed" leftSection={<Icon name="trash" />} onClick={() => setAsking(true)}>Delete</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      </header>
      <DeleteAsk entry={asking ? item : null} onClose={() => setAsking(false)} onDeleted={() => onDeleted(`Deleted ${label}`)} onReload={reload} />

      <dl className="sp-pl-stats" aria-label={`${label}: its recent runs`}>
        <Stat term="Runs" hint={`of the server's last ${RUNS_READ}`}>{runs ? stats.total : "—"}</Stat>
        <Stat term="Succeeded" hint={stats.successRate === null ? "no ended run yet" : "of the runs that ended"}>
          {stats.successRate === null ? "—" : `${stats.successRate}%`}
          {stats.outcomes.length > 0 && (
            <span className="sp-pl-bars" aria-hidden="true">
              {[...stats.outcomes].reverse().map((state, i) => <span key={i} className="sp-pl-bar" data-tone={tone(state)} />)}
            </span>
          )}
        </Stat>
        <Stat term="Median duration" hint="start to end">{stats.medianSeconds === null ? "—" : formatDuration(stats.medianSeconds)}</Stat>
        <Stat term="Last run" hint={mine[0] ? undefined : "not run yet"}>
          {mine[0] ? (
            <Link to="/runs/$id" params={{ id: mine[0].id }} className="sp-lp-last sp-pl-last">
              <Dot state={mine[0].state} />
              {runWord(mine[0].state)}
              <span className="sp-pl-ago"><Ago iso={mine[0].created_at} /></span>
            </Link>
          ) : (
            "—"
          )}
        </Stat>
      </dl>

      <Tabs label={`${label}`} base="pipeline" tabs={[...tabs]} value={tab} onChange={onTab} />

      {tab === "overview" &&
        panel(
          "overview",
          <div className="sp-pl-grid">
            <div className="sp-pl-main">
              <CheckCard read={read} location={item.location} revision={item.revision} onRetry={() => setReads((n) => n + 1)} />
              <SectionCard title="Run history" icon="chart" section="catalog" description={`${plural(mine.length, "run", "runs")} on this pipeline, newest first`} actions={mine.length > 5 && <Button variant="default" onClick={() => onTab("runs")}>{`All ${mine.length}`}</Button>}>
                {!loadingRuns && !runsFailed && <RunHistory runs={mine} successRate={stats.successRate} />}
                {loadingRuns ? (
                  <SkeletonRows rows={2} label="Loading the runs…" />
                ) : runsFailed ? (
                  <p className="sp-muted">The runs could not be read.</p>
                ) : mine.length === 0 ? (
                  <EmptyState icon="runs">This pipeline has not run on this server yet.</EmptyState>
                ) : (
                  <ul className="sp-pl-runs" aria-label="Recent runs">
                    {mine.slice(0, 5).map((r) => (
                      <li key={r.id} data-tone={tone(r.state)}>
                        <span className="sp-pl-run-state"><Dot state={r.state} />{runWord(r.state)}</span>
                        <Link to="/runs/$id" params={{ id: r.id }} className="sp-pl-run-name">{r.name ?? shortId(r.id)}</Link>
                        <span className="sp-muted sp-mono">{r.workflow.version ?? ""}</span>
                        <span className="sp-pl-run-when">
                          <Ago iso={r.created_at} />
                          <span className="sp-muted">{duration(r.started_at, r.ended_at)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
              <SectionCard
                title="Parameters"
                icon="sliders"
                section="catalog"
                description="Read from the pipeline's schema"
                actions={read.state === "ok" && <Button variant="default" onClick={() => onTab("parameters")}>All parameters</Button>}
              >
                <ParamSummary read={read} onRetry={() => setReads((n) => n + 1)} />
              </SectionCard>
              {read.state === "ok" && read.data.readme && <Readme text={read.data.readme} />}
            </div>
            <div className="sp-pl-aside">
              {!loadingRuns && !runsFailed && <Outputs runs={mine} />}
              <SectionCard title="Details" icon="info" section="catalog">
                <Facts item={item} read={read} />
              </SectionCard>
              <SectionCard title="Who can launch it" icon="group" section="catalog">
                <Sharing scope={row?.scope ?? null} alsoShared={!!row?.alsoShared} />
              </SectionCard>
            </div>
          </div>,
        )}

      {tab === "inputs" &&
        panel(
          "inputs",
          read.state === "loading" ? (
            <SkeletonRows rows={3} label="Reading the pipeline…" />
          ) : read.state === "failed" ? (
            <ErrorPanel onRetry={() => setReads((n) => n + 1)}>The pipeline could not be read. {read.text}</ErrorPanel>
          ) : (
            <InputsTab data={read.data} />
          ),
        )}
      {tab === "versions" && panel("versions", <Versions item={item} versions={versions} label={label} />)}
      {tab === "runs" && panel("runs", loadingRuns ? <SkeletonRows rows={3} label="Loading the runs…" /> : runsFailed ? <ErrorPanel onRetry={reload}>The runs could not be read.</ErrorPanel> : <RunsTable runs={mine} label={label} />)}
      {tab === "parameters" && panel("parameters", <Parameters read={read} onRetry={() => setReads((n) => n + 1)} />)}
      {tab === "run-settings" && panel("run-settings", <RunSettingsTab item={item} />)}
    </div>
  );
}

/** The state's coloured dot where its word is written beside it. */
const Dot = ({ state }: { state: Run["state"] }) => <span className="sp-lp-dot" data-tone={tone(state)} aria-hidden="true" />;

function Stat({ term, hint, children }: { term: string; hint?: string; children: ReactNode }) {
  return (
    <div className="sp-pl-stat">
      <dt>{term}</dt>
      <dd>{children}</dd>
      {hint && <dd className="sp-pl-hint">{hint}</dd>}
    </div>
  );
}

function Facts({ item, read }: { item: CatalogItem; read: Read }) {
  const engineVersion = read.state === "ok" ? read.data.engine_versions[item.engine] : null;
  const facts: [string, ReactNode][] = [
    ["Source", <Source key="s" location={item.location} />],
    ["Version", item.revision ? <span className="sp-mono">{item.revision}</span> : "A directory on this machine: no version"],
    ["Engine", <span key="e">{ENGINES[item.engine]}{engineVersion ? <span className="sp-mono">{` ${engineVersion}`}</span> : null}</span>],
    ...(item.profile ? [["Engine profile", <span key="p" className="sp-mono">{item.profile}</span>] as [string, ReactNode]] : []),
    ...(item.params_file ? [["Params file", <span key="f" className="sp-mono">{item.params_file}</span>] as [string, ReactNode]] : []),
    ...(runsWith(item) ? [["Runs with", runsWith(item)!.replace(/^runs with /, "")] as [string, ReactNode]] : []),
    ...(read.state === "ok" && read.data.main_scripts.length > 1 ? [["Entry scripts", <span key="m" className="sp-mono">{read.data.main_scripts.join(", ")}</span>] as [string, ReactNode]] : []),
  ];
  return (
    <dl className="sp-pl-facts">
      {facts.map(([term, value]) => (
        <div key={term}>
          <dt>{term}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Sharing({ scope, alsoShared }: { scope: "mine" | "shared" | null; alsoShared: boolean }) {
  if (!scope) return <p className="sp-pl-share">Only you. Your Launchpad is yours on this server; sharing starts with multi-user mode.</p>;
  return (
    <div className="sp-pl-share">
      <ScopeBadge scope={scope} alsoShared={alsoShared} />
      <p>
        {scope === "mine"
          ? alsoShared
            ? "Your own entry, and a copy shared by an admin. Launch uses yours."
            : "Your own entry: only you launch it from here."
          : "Shared by an admin. You launch it as it is; to change it, duplicate it into your own Launchpad."}
      </p>
    </div>
  );
}

function ParamSummary({ read, onRetry }: { read: Read; onRetry: () => void }) {
  if (read.state === "loading") return <SkeletonRows rows={1} height={64} label="Reading the pipeline…" />;
  if (read.state === "failed") {
    return (
      <div role="status" className="sp-pl-read">
        <p>The pipeline could not be read: {read.text}</p>
        <Button variant="default" size="xs" onClick={onRetry}>Retry</Button>
      </div>
    );
  }
  const groups = paramGroups(read.data.schema, read.data.defaults);
  const rows = groups.flatMap((g) => g.rows);
  if (rows.length === 0) return <p className="sp-muted">This pipeline declares no parameters.</p>;
  const required = rows.filter((r) => r.required);
  return (
    <div className="sp-pl-summary">
      <p>
        {plural(rows.length, "parameter", "parameters")} in {plural(groups.length, "group", "groups")}
        {required.length > 0 ? `, ${required.length} required:` : ", none required."}
      </p>
      {required.length > 0 && (
        <ul className="sp-pl-chips" aria-label="Required parameters">
          {required.slice(0, 12).map((r) => <li key={r.name} className="sp-mono">{r.name}</li>)}
          {required.length > 12 && <li>{`+${required.length - 12} more`}</li>}
        </ul>
      )}
    </div>
  );
}

type VersionCol = "version" | "others" | "runs" | "last";
const VERSION_COLUMNS: AdminTableColumn<VersionRow, VersionCol>[] = [
  {
    key: "version",
    label: "Version",
    alwaysVisible: true,
    sortValue: (v) => v.revision,
    render: (v) => (
      <span className="sp-pl-version">
        <Version revision={v.revision} />
        {v.revision === null && <span className="sp-muted">A directory on this machine</span>}
        {v.pinned && <Tag tone="brand" icon="check">Pinned here</Tag>}
      </span>
    ),
  },
  { key: "others", label: "Also in the Launchpad as", sortValue: (v) => v.others.join(", "), render: (v) => (v.others.length ? v.others.join(", ") : <span className="sp-muted">—</span>) },
  { key: "runs", label: "Runs", align: "right", sortValue: (v) => v.runs.length, render: (v) => v.runs.length },
  {
    key: "last",
    label: "Last run",
    sortValue: (v) => (v.runs[0] ? Date.parse(v.runs[0].created_at) : null),
    render: (v) =>
      v.runs[0] ? (
        <Link to="/runs/$id" params={{ id: v.runs[0].id }} className="sp-lp-last">
          <StateDot state={v.runs[0].state} />
          <Ago iso={v.runs[0].created_at} />
        </Link>
      ) : (
        <span className="sp-muted">Not run yet</span>
      ),
  },
];

function Versions({ item, versions, label }: { item: CatalogItem; versions: VersionRow[]; label: string }) {
  return (
    <>
      <AdminTable
        className="sp-atable-panel sp-pl-table"
        label={`Versions of ${label}`}
        rows={versions}
        rowKey={(v) => v.revision ?? ""}
        rowLabel={(v) => `${label} ${v.revision ?? "directory"}`}
        columns={VERSION_COLUMNS}
        storageKey="spectio.pipeline.versions.columns.v1"
        defaultSort={{ key: "version", dir: "desc" }}
        searchText={(v) => [v.revision, ...v.others].filter(Boolean).join(" ")}
        searchPlaceholder="Search versions"
        rowActions={(v) => (
          <RowActions
            name={`${label} ${v.revision ?? "directory"}`}
            main={
              v.pinned
                ? { label: "Launch", icon: "runs", renderRoot: (props) => <Link to="/launch" search={{ pipeline: item.name }} {...props} /> }
                : { label: "Launch", icon: "runs", renderRoot: (props) => <Link to="/launch/$step" params={{ step: "inputs" }} search={{ location: item.location, ...(v.revision ? { revision: v.revision } : {}) }} {...props} /> }
            }
          />
        )}
      />
      {listable(item.location) ? (
        <SectionCard title="Tags and branches" icon="tag" section="catalog" description="What the repository offers now. The table above is what your Launchpad and the recent runs know.">
          <RevisionList location={item.location} pinned={item.revision} label={label} />
        </SectionCard>
      ) : (
        <p className="sp-pl-note sp-muted">A directory has no tags or branches: these are the revisions the recent runs report.</p>
      )}
    </>
  );
}

type RunCol = "state" | "name" | "version" | "started" | "duration";
const RUN_COLUMNS: AdminTableColumn<Run, RunCol>[] = [
  { key: "name", label: "Run", alwaysVisible: true, sortValue: (r) => (r.name ?? r.id).toLowerCase(), render: (r) => <Link to="/runs/$id" params={{ id: r.id }}>{r.name ?? shortId(r.id)}</Link> },
  { key: "state", label: "State", sortValue: (r) => r.state, render: (r) => <span className="sp-lp-last"><Dot state={r.state} />{runWord(r.state)}</span> },
  { key: "version", label: "Version", sortValue: (r) => r.workflow.version, render: (r) => (r.workflow.version ? <span className="sp-mono">{r.workflow.version}</span> : <span className="sp-muted">—</span>) },
  { key: "started", label: "Started", sortValue: (r) => Date.parse(r.created_at), render: (r) => <Ago iso={r.created_at} /> },
  { key: "duration", label: "Duration", align: "right", sortValue: (r) => (r.started_at && r.ended_at ? Date.parse(r.ended_at) - Date.parse(r.started_at) : null), render: (r) => duration(r.started_at, r.ended_at) },
];

function RunsTable({ runs, label }: { runs: Run[]; label: string }) {
  return (
    <>
      <AdminTable
        className="sp-atable-panel sp-pl-table"
        label={`Runs of ${label}`}
        rows={runs}
        rowKey={(r) => r.id}
        rowLabel={(r) => r.name ?? shortId(r.id)}
        columns={RUN_COLUMNS}
        storageKey="spectio.pipeline.runs.columns.v1"
        defaultSort={{ key: "started", dir: "desc" }}
        searchText={(r) => [r.name, r.id, r.workflow.version, runWord(r.state)].filter(Boolean).join(" ")}
        searchPlaceholder="Search runs"
        emptyLabel="This pipeline has not run on this server yet"
      />
      <p className="sp-pl-note sp-muted">
        From the server's last {RUNS_READ} runs. <Link to="/runs">All runs</Link>
      </p>
    </>
  );
}

function Parameters({ read, onRetry }: { read: Read; onRetry: () => void }) {
  if (read.state === "loading") return <SkeletonRows rows={3} label="Reading the pipeline…" />;
  if (read.state === "failed") return <ErrorPanel onRetry={onRetry}>The pipeline could not be read. {read.text}</ErrorPanel>;
  const groups: ParamGroup[] = paramGroups(read.data.schema, read.data.defaults);
  if (groups.length === 0) return <EmptyState icon="sliders">This pipeline declares no parameters.</EmptyState>;
  return (
    <div className="sp-pl-params">
      {groups.map((g, i) => (
        <details key={g.title} className="sp-pl-group" open={i === 0}>
          <summary>
            <Icon name="chevronRight" />
            <span className="sp-pl-group-title">{g.title}</span>
            <span className="sp-count">{g.rows.length}</span>
          </summary>
          <div className="sp-pl-ptable">
            <table>
              <caption className="sp-sr">{g.title}</caption>
              <thead>
                <tr>
                  <th scope="col">Parameter</th>
                  <th scope="col">Type</th>
                  <th scope="col">Default</th>
                  <th scope="col">What it does</th>
                </tr>
              </thead>
              <tbody>
                {g.rows.map((p) => {
                  const value = valueLine(p.value);
                  return (
                    <tr key={p.name}>
                      <th scope="row">
                        <span className="sp-pl-pname">
                          <span className="sp-mono">{p.name}</span>
                          {p.required && <Tag tone="warn">Required</Tag>}
                        </span>
                      </th>
                      <td className="sp-muted">{p.type}</td>
                      <td>
                        {value === null ? <span className="sp-muted">—</span> : <span className="sp-mono sp-pl-value">{value}</span>}
                        {p.source && p.source !== "schema" && <span className="sp-muted sp-pl-source">{` from ${p.source.replace("_", " ")}`}</span>}
                      </td>
                      <td className="sp-muted">{p.description ?? ""}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </div>
  );
}
