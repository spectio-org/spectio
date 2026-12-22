import { Button, SegmentedControl } from "@mantine/core";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type Gate, type GateList, listGates } from "../api";
import { useFrames } from "../live";
import { Ago } from "../shell/Ago";
import { PipelineMark } from "../shell/EngineMark";
import { PageHead } from "../shell/PageHead";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { Tag } from "../shell/ui";
import { RUN_ID } from "../runs/RunDetailPage";
import { ChecksBar } from "./ChecksBar";
import { deciderWords, isLong, waited } from "./gateWords";
import "../runs/runs.css";
import "./review.css";

// The Review queue (ui-spec §4.5, board Proposal-Review-A): one Projects-style table of the gates.
// The board's Suggestion column, bulk bar and group scopes wait for their server side.

export type Scope = "mine" | "all" | "decided";
export interface ReviewSearch {
  show?: Exclude<Scope, "mine">;
  run?: string;
}
export function reviewSearch(search: Record<string, unknown>): ReviewSearch {
  if (typeof search.run === "string" && RUN_ID.test(search.run)) return { run: search.run };
  return search.show === "all" || search.show === "decided" ? { show: search.show } : {};
}

function OpenButton({ gate }: { gate: Gate }) {
  return (
    <Button variant="default" size="xs" renderRoot={(props) => <Link to="/review/$id" params={{ id: gate.id }} {...props} />} aria-label={`Open ${gate.title}, ${gate.run.name}`}>
      Open
    </Button>
  );
}

type Key = "gate" | "checks" | "decider" | "when";
const NAME: AdminTableColumn<Gate, Key> = {
  key: "gate",
  label: "Gate · run",
  alwaysVisible: true,
  sortValue: (g) => g.title,
  render: (g) => (
    <span className="sp-rv-who">
      <PipelineMark engine={g.run.engine} name={g.run.workflow} size={22} />
      <span className="sp-rv-names">
        <Link to="/review/$id" params={{ id: g.id }} className="sp-rv-title">
          {g.title}
        </Link>
        <span className="sp-muted">
          <span className="sp-mono">{g.run.name}</span> · after {g.stage.name}
        </span>
      </span>
    </span>
  ),
};
const CHECKS: AdminTableColumn<Gate, Key> = {
  key: "checks",
  label: "Checks",
  sortValue: (g) => g.summary.fail * 1000 + g.summary.warn,
  render: (g) => <ChecksBar summary={g.summary} />,
};
const DECIDER: AdminTableColumn<Gate, Key> = { key: "decider", label: "Can decide", sortValue: (g) => deciderWords(g, false), render: (g) => deciderWords(g, false) };
const OPEN: AdminTableColumn<Gate, Key>[] = [
  NAME,
  CHECKS,
  DECIDER,
  {
    key: "when",
    label: "Waiting",
    sortValue: (g) => new Date(g.opened_at).getTime(),
    render: (g) => (
      <span className="sp-rv-wait" data-long={isLong(g.opened_at) || undefined}>
        {waited(g.opened_at)}
      </span>
    ),
  },
];
const DECIDED: AdminTableColumn<Gate, Key>[] = [
  NAME,
  CHECKS,
  {
    key: "decider",
    label: "Decision",
    sortValue: (g) => g.resolution?.verdict ?? "",
    render: (g) => (
      <span className="sp-rv-verdict">
        <Tag tone={g.resolution?.verdict === "rejected" ? "danger" : "ok"} icon={g.resolution?.verdict === "rejected" ? "cross" : "check"}>
          {g.resolution?.verdict === "rejected" ? "Rejected" : "Approved"}
        </Tag>
        <span className="sp-muted">{g.resolution?.actor_kind === "service" ? "Spectio, checks passed" : (g.resolution?.name ?? "")}</span>
      </span>
    ),
  },
  { key: "when", label: "Decided", sortValue: (g) => -new Date(g.resolution?.decided_at ?? g.opened_at).getTime(), render: (g) => <Ago iso={g.resolution?.decided_at ?? null} /> },
];

export function ReviewPage() {
  const search = reviewSearch(useSearch({ strict: false }) as Record<string, unknown>);
  const scope: Scope = search.show ?? "mine";
  const navigate = useNavigate();
  const [open, setOpen] = useState<GateList | null>(null);
  const [decided, setDecided] = useState<GateList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    Promise.all([listGates({ state: "open" }), listGates({ state: "decided" })]).then(
      ([o, d]) => {
        setOpen(o);
        setDecided(d);
        setError(null);
      },
      (e: Error) => setError(e.message),
    );
  }, []);
  useEffect(load, [load]);
  useFrames(load);

  const mine = useMemo(() => (open?.items ?? []).filter((g) => g.can_decide), [open]);
  const rows = scope === "mine" ? mine : scope === "all" ? (open?.items ?? []) : (decided?.items ?? []);
  const count = (n: number | undefined) => (n === undefined ? "" : ` ${n}`);
  return (
    <div className="sp-page sp-rv">
      <PageHead section="review" title="Review" sub="Runs that stopped at a gate" />
      <SegmentedControl
        aria-label="Which gates"
        className="sp-rv-scope"
        value={scope}
        onChange={(v) => navigate({ to: "/review", search: v === "mine" ? {} : { show: v as "all" | "decided" }, replace: true })}
        data={[
          { value: "mine", label: `For you${count(open ? mine.length : undefined)}` },
          { value: "all", label: `All waiting${count(open?.total)}` },
          { value: "decided", label: `Decided${count(decided?.total)}` },
        ]}
      />
      {error && !open ? (
        <ErrorPanel onRetry={load}>{`The gates could not be loaded: ${error}`}</ErrorPanel>
      ) : !open ? (
        <SkeletonRows rows={4} label="Loading the gates…" height={56} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon="flag"
          action={
            scope === "mine" && open.total > 0 ? (
              <Button variant="default" onClick={() => navigate({ to: "/review", search: { show: "all" } })}>
                {`Show all ${open.total} waiting`}
              </Button>
            ) : undefined
          }
        >
          {scope === "decided" ? "No gate was decided yet." : "Nothing waits for you. A gate appears here when a run reaches a stage that its pipeline's spectio.yml declares as a gate."}
        </EmptyState>
      ) : (
        <AdminTable
          key={scope}
          label={scope === "decided" ? "Decided gates" : "Open gates"}
          rows={rows}
          rowKey={(g) => g.id}
          rowLabel={(g) => `${g.title}, ${g.run.name}`}
          columns={scope === "decided" ? DECIDED : OPEN}
          storageKey={`spectio.review.${scope === "decided" ? "decided" : "open"}.columns.v1`}
          defaultSort={{ key: "when", dir: "asc" }}
          searchText={(g) => [g.title, g.run.name, g.run.workflow, g.stage.name, g.id].join(" ")}
          searchPlaceholder="Search gate, run, workflow"
          rowActions={(g) => <OpenButton gate={g} />}
          onRowClick={(g) => navigate({ to: "/review/$id", params: { id: g.id } })}
        />
      )}
    </div>
  );
}
