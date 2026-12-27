import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type HealthCheck, getHealth } from "../api";
import { Icon, type IconName } from "../icons";
import { ago } from "../shell/Ago";
import { usePhone } from "../shell/layout";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { SectionCard, Tag, type TagTone } from "../shell/ui";
import { AdminPage } from "./AdminPage";
import { Facts } from "./Facts";
import { RunnersCard } from "./RunnersPage";
import { useLoad } from "./useLoad";

// when the answer arrived, by this clock: the server's may differ
const read = () => getHealth().then((h) => ({ checks: h.checks, at: Date.now() }));

type State = HealthCheck["state"];
// worst first: the order of the table and of the overall line
const STATES: Record<State, { word: string; tone: TagTone; icon: IconName; count: (n: number) => string }> = {
  error: { word: "Failing", tone: "danger", icon: "cross", count: (n) => `${n} failing` },
  warning: { word: "Warning", tone: "warn", icon: "warn", count: (n) => `${n} ${n === 1 ? "warning" : "warnings"}` },
  unknown: { word: "Unknown", tone: "neutral", icon: "info", count: (n) => `${n} unknown` },
  ok: { word: "Healthy", tone: "ok", icon: "check", count: (n) => `${n} healthy` },
};
const ORDER = Object.keys(STATES) as State[];
const rank = (c: HealthCheck) => ORDER.indexOf(c.state);

type Col = "name" | "state" | "summary";
const columns: AdminTableColumn<HealthCheck, Col>[] = [
  { key: "name", label: "Component", alwaysVisible: true, sortValue: (c) => c.name, render: (c) => c.name },
  { key: "state", label: "State", sortValue: rank, render: (c) => <Tag tone={STATES[c.state].tone} icon={STATES[c.state].icon}>{STATES[c.state].word}</Tag> },
  { key: "summary", label: "Detail", render: (c) => c.summary },
];

/** "Checked n s ago", counted on its own; nothing is read again until Refresh. */
function Checked({ at }: { at: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [at]);
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  return <span className="sp-health-checked">Checked {seconds < 60 ? `${seconds} s ago` : ago(new Date(at).toISOString(), new Date(now))}</span>;
}

/** The overall line: how many are not healthy and the worst one's sentence, never "healthy" with
 * an unknown among them. */
function Verdict({ checks }: { checks: HealthCheck[] }) {
  const worst = [...checks].sort((a, b) => rank(a) - rank(b))[0];
  const state = worst?.state ?? "unknown";
  const counts = ORDER.filter((s) => s !== "ok").flatMap((s) => {
    const n = checks.filter((c) => c.state === s).length;
    return n ? [STATES[s].count(n)] : [];
  });
  return (
    <>
      <Icon name={STATES[state].icon} />
      <p className="sp-health-verdict" role="status">
        <strong>{counts.length ? counts.join(", ") : `All ${checks.length} checks are healthy`}</strong>
        {counts.length > 0 && `${worst!.name}: ${worst!.summary}`}
      </p>
    </>
  );
}

/** Health (admin §3.5, layout A): the overall line, the server's checks, the users' runners. */
export function HealthPage() {
  const { data, error, loading, load } = useLoad(read);
  const phone = usePhone();
  const notOk = data?.checks.filter((c) => c.state !== "ok").length ?? 0;
  return (
    <AdminPage title="Health" icon="pulse" cards>
      <div className="sp-health">
        {error ? (
          <ErrorPanel onRetry={load}>The health checks could not be read. {error}</ErrorPanel>
        ) : !data ? (
          <SkeletonRows label="Checking…" />
        ) : (
          <>
            <div className="sp-health-line" data-state={ORDER.find((s) => data.checks.some((c) => c.state === s)) ?? "unknown"}>
              <Verdict checks={data.checks} />
              <Checked at={data.at} />
              <Button variant="default" leftSection={<Icon name="history" />} loading={loading} onClick={load}>
                Refresh
              </Button>
            </div>
            <SectionCard title="Components" description={`${data.checks.length} checks · ${data.checks.length - notOk} healthy`} icon="pulse" section="home" collapsible={!phone}>
              <AdminTable
                bare
                cards
                hideToolbar
                label="Components"
                rows={data.checks}
                rowKey={(c) => c.id}
                rowLabel={(c) => c.name}
                columns={columns}
                storageKey="spectio.admin.health.columns.v1"
                defaultSort={{ key: "state" }}
                searchText={(c) => `${c.name} ${c.summary}`}
                searchPlaceholder="Search checks"
                renderDetail={(c) => (
                  <div className="sp-admin-open">
                    <Facts
                      across
                      items={[
                        { label: "Check", value: <span className="sp-mono">{c.id}</span> },
                        { label: "Checked at", value: new Date(c.checked_at).toLocaleTimeString() },
                        ...(c.action ? [{ label: "What to do", value: c.action }] : []),
                      ]}
                    />
                    {c.id === "runners" && (
                      <Link to="/admin/health" hash="runners" className="sp-admin-grouplink sp-health-see">
                        See the runners
                      </Link>
                    )}
                  </div>
                )}
              />
            </SectionCard>
          </>
        )}
        <RunnersCard />
      </div>
    </AdminPage>
  );
}
