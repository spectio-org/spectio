import { Button } from "@mantine/core";
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { type RegistryItem, type RegistryList, type RegistrySource, getRegistry } from "../api";
import { Ago } from "../shell/Ago";
import { markFor } from "../shell/EngineMark";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { Tag } from "../shell/ui";

// Add from a registry (next-wave T4; board Proposal-Catalog-L): nf-core's pipelines and the
// Snakemake workflow catalog's standardized workflows, as the server keeps them (api §5.6
// "Registries"). A table, searchable and sortable; Add fills the Add pipeline form with the
// pipeline's location, its latest release and its engine. The lists come from the network once:
// offline, the last one read is shown with its date; never read, the page says so.

const SOURCES: { id: RegistrySource; label: string; engine: "nextflow" | "snakemake"; from: string }[] = [
  { id: "nf-core", label: "nf-core", engine: "nextflow", from: "nf-co.re/pipelines.json" },
  { id: "snakemake", label: "Snakemake catalog", engine: "snakemake", from: "the Snakemake workflow catalog" },
];
const POLL_MS = 3000;

type Col = "name" | "description" | "latest" | "stars" | "topics" | "updated";

const COLUMNS: AdminTableColumn<RegistryItem, Col>[] = [
  {
    key: "name",
    label: "Pipeline",
    alwaysVisible: true,
    sortValue: (r) => r.name.toLowerCase(),
    render: (r) => {
      const mark = markFor(r.engine, r.name);
      return (
        <span className="sp-lp-name">
          {mark && <img className="sp-engine-mark" src={mark.src} width={20} height={20} alt="" />}
          <span className="sp-lp-name-text">{r.name}</span>
        </span>
      );
    },
  },
  { key: "description", label: "Description", sortValue: (r) => r.description, render: (r) => <span className="sp-reg-desc">{r.description ?? ""}</span> },
  {
    key: "latest",
    label: "Latest",
    sortValue: (r) => r.latest,
    render: (r) =>
      r.latest ? (
        <Tag icon="tag" className="sp-mono">
          {r.latest}
        </Tag>
      ) : (
        <span className="sp-muted">No release</span>
      ),
  },
  { key: "stars", label: "Stars", align: "right", sortValue: (r) => r.stars, render: (r) => r.stars },
  { key: "topics", label: "Topics", defaultVisible: false, render: (r) => r.topics.join(", ") },
  { key: "updated", label: "Updated", defaultVisible: false, sortValue: (r) => r.updated_at, render: (r) => <Ago iso={r.updated_at} /> },
];

/** The words over the table: where the list comes from, and how fresh it is. */
function Freshness({ list, from }: { list: RegistryList; from: string }) {
  if (list.state === "ok" || list.state === "stale") {
    return (
      <p className="sp-muted sp-reg-fresh" role="status">
        From {from}, read <Ago iso={list.fetched_at} />
        {list.state === "stale" && (list.detail ? `; it could not be read again (${list.detail}), so this is the last list read.` : "; reading it again.")}
      </p>
    );
  }
  return null;
}

export function RegistryPanel({ onAdd }: { onAdd: (item: RegistryItem) => void }) {
  const [source, setSource] = useState<RegistrySource>("nf-core");
  const [lists, setLists] = useState<Partial<Record<RegistrySource, RegistryList>>>({});
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const tabs = useRef<Record<string, HTMLButtonElement | null>>({});
  const list = lists[source];
  useEffect(() => {
    const stop = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () =>
      getRegistry(source, stop.signal).then(
        (found) => {
          setLists((old) => ({ ...old, [source]: found }));
          setError(null);
          if (found.state === "loading") timer = setTimeout(read, POLL_MS); // the server is fetching it
        },
        (e: Error) => stop.signal.aborted || setError(e.message),
      );
    void read();
    return () => (stop.abort(), clearTimeout(timer));
  }, [source, round]);
  const meta = SOURCES.find((s) => s.id === source)!;
  const key = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const i = SOURCES.findIndex((s) => s.id === source);
    const next = SOURCES[(i + (e.key === "ArrowRight" ? 1 : SOURCES.length - 1)) % SOURCES.length].id;
    setSource(next);
    tabs.current[next]?.focus();
  };
  const actions = useMemo(
    () => (r: RegistryItem) => (
      <Button size="xs" variant="light" onClick={() => onAdd(r)} aria-label={`Add ${r.name}`}>
        Add
      </Button>
    ),
    [onAdd],
  );
  return (
    <section className="sp-reg" aria-labelledby="sp-reg-title">
      <h2 id="sp-reg-title" className="sp-sr">
        Add from a registry
      </h2>
      <div className="sp-reg-tabs" role="tablist" aria-label="Registry">
        {SOURCES.map((s) => {
          const mark = markFor(s.engine, s.id === "nf-core" ? "nf-core/" : null);
          const count = lists[s.id]?.items.length;
          return (
            <button
              key={s.id}
              ref={(el) => {
                tabs.current[s.id] = el;
              }}
              type="button"
              role="tab"
              id={`sp-reg-tab-${s.id}`}
              aria-selected={s.id === source}
              aria-controls="sp-reg-panel"
              tabIndex={s.id === source ? 0 : -1}
              className="sp-reg-tab"
              onClick={() => setSource(s.id)}
              onKeyDown={key}
            >
              {mark && <img className="sp-engine-mark" src={mark.src} width={18} height={18} alt="" />}
              {s.label}
              {count ? <Tag>{count}</Tag> : null}
            </button>
          );
        })}
      </div>
      <div id="sp-reg-panel" role="tabpanel" aria-labelledby={`sp-reg-tab-${source}`}>
        {error ? (
          <ErrorPanel onRetry={() => (setError(null), setRound((r) => r + 1))}>The {meta.label} list could not be read. {error}</ErrorPanel>
        ) : !list || list.state === "loading" ? (
          <SkeletonRows label={`Reading the ${meta.label} list from ${meta.from}…`} />
        ) : list.state === "offline" ? (
          <ErrorPanel onRetry={() => setRound((r) => r + 1)}>
            {`The server could not read the ${meta.label} list${list.detail ? ` (${list.detail})` : ""} and has no earlier copy. Paste the pipeline's URL instead, or try again later.`}
          </ErrorPanel>
        ) : (
          <>
            <Freshness list={list} from={meta.from} />
            <AdminTable
              className="sp-atable-panel sp-reg-table"
              label={`${meta.label} pipelines`}
              rows={list.items}
              rowKey={(r) => r.location}
              rowLabel={(r) => r.name}
              columns={COLUMNS}
              storageKey={`spectio.registry.${source}.columns.v1`}
              defaultSort={source === "nf-core" ? { key: "name" } : { key: "stars", dir: "desc" }}
              searchText={(r) => `${r.name} ${r.description ?? ""} ${r.topics.join(" ")}`}
              searchPlaceholder="Search by name, description or topic"
              emptyLabel="No pipeline in this list"
              rowActions={actions}
            />
          </>
        )}
      </div>
    </section>
  );
}
