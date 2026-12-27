import { ActionIcon, Alert, Button, Modal, Tabs, TextInput, Textarea } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, type CheckResult, type Gate, type GateCheck, type GateDetail, decideGate, getGate, listGateChecks, listGates } from "../api";
import { Icon } from "../icons";
import { useFrames } from "../live";
import { NotFound } from "../runs/RunDetailPage";
import { usePageCrumb } from "../shell/crumb";
import { PipelineMark } from "../shell/EngineMark";
import { usePhone } from "../shell/layout";
import { ErrorPanel, SkeletonRows } from "../shell/States";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { SectionCard, Tag, type TagTone } from "../shell/ui";
import { ChecksBar } from "./ChecksBar";
import { Distribution } from "./Distribution";
import { deciderWords, isLast, isLong, num, resolutionWords, threshold, verdictWords, waited } from "./gateWords";
import "../runs/runs.css";
import "./review.css";

// One gate (ui-spec §4.5, board Proposal-Review-A): the evidence first, the decision in a bar that
// never scrolls away. Without change sets the bar approves or stops; the board's item decisions,
// suggestion, and Samplesheet, Parameters and Files tabs wait for their server side.

const FLAGGED = 8; // rows of the Summary; the Items tab has the rest
const TONE: Record<GateCheck["status"], TagTone> = { pass: "ok", warn: "warn", fail: "danger" };
const ICON = { pass: "check", warn: "warn", fail: "cross" } as const;

function CheckTag({ check }: { check: GateCheck }) {
  return (
    <Tag tone={TONE[check.status]} icon={ICON[check.status]}>
      {verdictWords(check)}
    </Tag>
  );
}

const wrong = (r: CheckResult) => r.verdict !== "pass";
const tone = (r: CheckResult): TagTone => (!wrong(r) ? "ok" : r.severity === "warn" ? "warn" : "danger");
const said = (r: CheckResult) => (r.value === null ? (r.message ?? "Not read") : num(r.value));

/** Back to the queue, "3 of 12", and the gates before and after in the queue's order. */
function QueueNav({ id }: { id: string }) {
  const [queue, setQueue] = useState<Gate[]>([]);
  useEffect(() => {
    let current = true;
    listGates({ state: "open" }).then((l) => current && setQueue(l.items), () => {});
    return () => {
      current = false;
    };
  }, [id]);
  const at = queue.findIndex((g) => g.id === id);
  // J and K walk the queue (ui-spec §4.5): never while typing, in a dialog or with a modifier
  const navigate = useNavigate();
  const next = at < 0 ? undefined : queue[at + 1]?.id;
  const previous = queue[at - 1]?.id;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if ((e.target as Element).closest?.("input, textarea, select, [contenteditable]") || document.querySelector('[role="dialog"]')) return;
      const key = e.key.toLowerCase();
      const to = key === "j" ? next : key === "k" ? previous : undefined;
      if (to) void navigate({ to: "/review/$id", params: { id: to } });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, previous, navigate]);
  const step = (word: "Previous" | "Next", gate: Gate | undefined) =>
    gate ? (
      <ActionIcon variant="default" size="lg" renderRoot={(props) => <Link to="/review/$id" params={{ id: gate.id }} {...props} />} aria-label={`${word} gate: ${gate.title}, ${gate.run.name}`} aria-keyshortcuts={word === "Next" ? "j" : "k"}>
        <Icon name={word === "Previous" ? "arrowUp" : "arrowDown"} />
      </ActionIcon>
    ) : (
      <ActionIcon variant="default" size="lg" disabled aria-label={`${word} gate: none`}>
        <Icon name={word === "Previous" ? "arrowUp" : "arrowDown"} />
      </ActionIcon>
    );
  return (
    <nav className="sp-rv-nav" aria-label="Review queue">
      <Button variant="default" size="xs" leftSection={<Icon name="chevronLeft" size="button" />} renderRoot={(props) => <Link to="/review" {...props} />}>
        Queue
      </Button>
      {at >= 0 && (
        <>
          <span className="sp-muted">{`${at + 1} of ${queue.length}`}</span>
          {step("Previous", queue[at - 1])}
          {step("Next", queue[at + 1])}
        </>
      )}
    </nav>
  );
}

function Head({ gate }: { gate: GateDetail }) {
  const open = gate.state === "open";
  return (
    <header className="sp-rv-head">
      <span className="sp-rv-mark">
        <PipelineMark engine={gate.run.engine} name={gate.run.workflow} size={28} />
      </span>
      <div className="sp-rv-headtext">
        <h1 className="sp-page-title" tabIndex={-1}>
          {gate.title}
        </h1>
        <p className="sp-sub">
          <Link to="/runs/$id" params={{ id: gate.run.id }} className="sp-text-link sp-mono">
            {gate.run.name}
          </Link>
          {gate.run.workflow && ` · ${gate.run.workflow}`}
          {` · after ${gate.stage.name}`}
          {gate.position !== null && ` (stage ${gate.position} of ${gate.stages})`}
        </p>
      </div>
      <dl className="sp-rv-facts">
        <dt>{open ? "Waiting" : "State"}</dt>
        <dd data-long={(open && isLong(gate.opened_at)) || undefined}>
          {open ? waited(gate.opened_at) : gate.resolution?.verdict === "rejected" ? "Rejected" : gate.resolution ? "Approved" : "Not decided"}
        </dd>
        <dt>Can decide</dt>
        <dd>{deciderWords(gate, false)}</dd>
      </dl>
    </header>
  );
}

// The two short tables of the Summary: the kit's header, no toolbar.
const FLAGGED_COLUMNS: AdminTableColumn<CheckResult, "item" | "check" | "value">[] = [
  { key: "item", label: "Item", alwaysVisible: true, render: (r) => <span className="sp-mono">{r.item_key ?? "The whole check"}</span> },
  { key: "check", label: "Check", alwaysVisible: true, render: (r) => <span className="sp-mono">{r.check_key}</span> },
  {
    key: "value",
    label: "Value",
    alwaysVisible: true,
    render: (r) => (
      <Tag tone={tone(r)} icon={r.severity === "warn" ? "warn" : "cross"}>
        {said(r)}
      </Tag>
    ),
  },
];

type CheckKey = "check" | "threshold" | "worst" | "verdict";
/** The checks' columns; on the phone the threshold and the worst value go under the check's name. */
function checkColumns(phone: boolean, picked: string | undefined, pick: (id: string) => void): AdminTableColumn<GateCheck, CheckKey>[] {
  const name: AdminTableColumn<GateCheck, CheckKey> = {
    key: "check",
    label: "Check",
    alwaysVisible: true,
    render: (c) => (
      <>
        <button type="button" className="sp-rv-pick" aria-pressed={c.id === picked} aria-label={`Show the values of ${c.id}`} onClick={() => pick(c.id)}>
          {c.id}
        </button>
        {phone && <span className="sp-rv-under">{`${threshold(c)} · worst ${num(c.worst)}`}</span>}
      </>
    ),
  };
  const verdict: AdminTableColumn<GateCheck, CheckKey> = { key: "verdict", label: "Verdict", alwaysVisible: true, align: phone ? "right" : undefined, render: (c) => <CheckTag check={c} /> };
  if (phone) return [name, verdict];
  return [name, { key: "threshold", label: "Threshold", alwaysVisible: true, render: threshold }, { key: "worst", label: "Worst", alwaysVisible: true, render: (c) => num(c.worst) }, verdict];
}

type ItemKey = "item" | "check" | "value" | "verdict" | "file";
const ITEM_COLUMNS: AdminTableColumn<CheckResult, ItemKey>[] = [
  { key: "item", label: "Item", alwaysVisible: true, sortValue: (r) => r.item_key, render: (r) => <span className="sp-mono">{r.item_key ?? "—"}</span> },
  { key: "check", label: "Check", filter: "select", sortValue: (r) => r.check_key, render: (r) => <span className="sp-mono">{r.check_key}</span> },
  { key: "value", label: "Value", sortValue: (r) => r.value, render: said },
  {
    key: "verdict",
    label: "Verdict",
    // what is wrong first: blocking, then warnings, then what passed
    sortValue: (r) => (!wrong(r) ? 2 : r.severity === "warn" ? 1 : 0),
    render: (r) => (
      <Tag tone={tone(r)} icon={wrong(r) ? (r.severity === "warn" ? "warn" : "cross") : "check"}>
        {!wrong(r) ? "Pass" : r.verdict !== "fail" ? "Not read" : r.severity === "warn" ? "Warning" : "Failing"}
      </Tag>
    ),
  },
  { key: "file", label: "Read in", defaultVisible: false, sortValue: (r) => r.file, render: (r) => <span className="sp-mono">{r.file ?? "—"}</span> },
];

function Summary({ gate, results, total, onItems }: { gate: GateDetail; results: CheckResult[]; total: number; onItems: () => void }) {
  // the evidence opens on the check that holds the run, else on the first
  const [picked, setPicked] = useState<string | null>(null);
  const check = gate.checks.find((c) => c.id === picked) ?? gate.checks.find((c) => c.status === "fail") ?? gate.checks.find((c) => c.status === "warn") ?? gate.checks[0];
  const flagged = results.filter(wrong);
  const phone = usePhone();
  const columns = useMemo(() => checkColumns(phone, check?.id, setPicked), [phone, check?.id]);
  if (!check) {
    return (
      <SectionCard title="Gate checks" icon="check" section="review">
        <p className="sp-muted">
          This gate declares no check: look at the run's results, then decide.{" "}
          <Link to="/runs/$id" params={{ id: gate.run.id }} search={{ tab: "results" }} className="sp-text-link">
            Open the results
          </Link>
        </p>
      </SectionCard>
    );
  }
  return (
    <div className="sp-rv-grid">
      <div className="sp-rv-stack">
        <SectionCard title="Evidence" icon="chart" section="review" description={<span className="sp-mono">{check.id}</span>} collapsible>
          <Distribution check={check} results={results.filter((r) => r.check_key === check.id)} />
          {total > results.length && <p className="sp-muted">{`Drawn from the ${results.length} worst of ${total} results.`}</p>}
        </SectionCard>
        {flagged.length > 0 && (
          <SectionCard
            title={`Flagged items · ${flagged.length}`}
            icon="flag"
            section="review"
            collapsible
            actions={
              flagged.length > FLAGGED && (
                <Button variant="default" size="xs" onClick={onItems}>
                  All items
                </Button>
              )
            }
          >
            <AdminTable
              bare
              hideToolbar
              label="Flagged items"
              rows={flagged.slice(0, FLAGGED)}
              rowKey={(r) => `${r.check_key}:${r.file}:${r.item_key}`}
              rowLabel={(r) => `${r.item_key ?? "the check"}, ${r.check_key}`}
              columns={FLAGGED_COLUMNS}
              storageKey="spectio.review.flagged.columns.v1"
              defaultSort={{ key: "item" }}
              searchText={(r) => `${r.item_key}`}
              searchPlaceholder="Search item"
            />
          </SectionCard>
        )}
      </div>
      <SectionCard title="Gate checks" icon="check" section="review" description="From spectio.yml" collapsible>
        <AdminTable
          bare
          hideToolbar
          label="Gate checks"
          rows={gate.checks}
          rowKey={(c) => c.id}
          rowLabel={(c) => c.id}
          columns={columns}
          storageKey="spectio.review.checks.columns.v1"
          defaultSort={{ key: "check" }}
          searchText={(c) => c.id}
          searchPlaceholder="Search check"
          isActive={(c) => c.id === check.id}
        />
      </SectionCard>
    </div>
  );
}

/** Stop needs a reason: it is asked in a dialog, the comment already typed kept. */
function StopDialog({ last, opened, comment, onClose, onStop }: { last: boolean; opened: boolean; comment: string; onClose: () => void; onStop: (why: string) => void }) {
  const [why, setWhy] = useState("");
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!opened) return;
    setWhy(comment);
    setMissing(false);
    // the comment is read when the dialog opens, not while it is open
  }, [opened]);
  return (
    <Modal opened={opened} onClose={onClose} title={last ? "Reject this run?" : "Stop the run here?"} returnFocus centered classNames={{ title: "sp-sheet-title" }}>
      <p>
        {last
          ? "The run stays succeeded, with a rejected verdict. Its results are kept."
          : "The run is cancelled and the next stages do not run. Its results are kept, and it can be resumed later."}
      </p>
      <Textarea
        data-autofocus
        label="Reason"
        required
        autosize
        minRows={2}
        maxLength={2000}
        value={why}
        error={missing && !why.trim() ? "Say why." : undefined}
        onChange={(e) => setWhy(e.currentTarget.value)}
      />
      <div className="sp-dialog-foot">
        <Button variant="default" onClick={onClose}>
          Cancel
        </Button>
        <Button color="failed" onClick={() => (why.trim() ? onStop(why) : setMissing(true))}>
          {last ? "Reject" : "Stop run"}
        </Button>
      </div>
    </Modal>
  );
}

function DecisionBar({ gate, onDecide, busy }: { gate: GateDetail; busy: boolean; onDecide: (action: "approve" | "stop", why: string) => void }) {
  const [comment, setComment] = useState("");
  const [stopping, setStopping] = useState(false);
  const last = isLast(gate);
  return (
    <section className="sp-rv-decide" aria-label="Decision">
      {gate.can_decide ? (
        <>
          <span className="sp-rv-next">
            {last ? (
              "Last stage: nothing left to run"
            ) : (
              <>
                <span className="sp-rv-eyebrow">Runs next</span>
                {gate.next_stages.map((name, i) => (
                  <span key={name} className="sp-rv-step">
                    {i > 0 && <Icon name="arrowRight" />}
                    <Tag tone="info">{name}</Tag>
                  </span>
                ))}
              </>
            )}
          </span>
          <TextInput className="sp-rv-comment" aria-label="Comment (optional)" placeholder="Comment (optional)" maxLength={2000} value={comment} onChange={(e) => setComment(e.currentTarget.value)} />
          <span className="sp-rv-acts">
            <Button variant="default" disabled={busy} onClick={() => setStopping(true)}>
              {last ? "Reject" : "Stop run"}
            </Button>
            <Button variant="filled" loading={busy} onClick={() => onDecide("approve", comment)}>
              {last ? "Approve" : "Approve and continue"}
            </Button>
          </span>
          <StopDialog
            last={last}
            opened={stopping}
            comment={comment}
            onClose={() => setStopping(false)}
            onStop={(why) => {
              setStopping(false);
              onDecide("stop", why);
            }}
          />
        </>
      ) : (
        <span className="sp-rv-locked">
          <Icon name="lock" />
          {`You can read this gate, not decide it. ${deciderWords(gate, false)} decides.`}
        </span>
      )}
    </section>
  );
}

function Resolution({ gate }: { gate: GateDetail }) {
  if (gate.state === "open") return null;
  const rejected = gate.resolution?.verdict === "rejected";
  return (
    <Alert color={rejected ? "failed" : gate.resolution ? "green" : "gray"} variant="light" icon={<Icon name={rejected ? "cross" : gate.resolution ? "check" : "slash"} />} title={resolutionWords(gate)}>
      {gate.resolution?.justification && <p className="sp-rv-why">{gate.resolution.justification}</p>}
      <Link to="/runs/$id" params={{ id: gate.run.id }} className="sp-text-link">
        Open the run
      </Link>
    </Alert>
  );
}

export function GatePage({ id }: { id: string }) {
  const phone = usePhone();
  const [gate, setGate] = useState<GateDetail | null>(null);
  const [results, setResults] = useState<{ items: CheckResult[]; total: number }>({ items: [], total: 0 });
  const [error, setError] = useState<{ status: number; message: string } | null>(null);
  const [refused, setRefused] = useState<{ message: string; late: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<string | null>("summary");
  const load = useCallback(
    () =>
      Promise.all([getGate(id), listGateChecks(id)]).then(
        ([g, r]) => {
          setGate(g);
          setResults(r);
          setError(null);
        },
        (e: Error) => setError({ status: e instanceof ApiError ? e.status : 0, message: e.message }),
      ),
    [id],
  );
  useEffect(() => void load(), [load]);
  useFrames(() => void load(), gate?.run.id, gate !== null && gate.state === "open");
  usePageCrumb(gate?.title ?? "Gate");

  const decide = async (action: "approve" | "stop", why: string) => {
    if (!gate) return;
    setBusy(true);
    setRefused(null);
    try {
      setGate(await decideGate(id, action, why, gate.etag));
    } catch (e) {
      const late = e instanceof ApiError && e.status === 412; // someone decided first: show what they did
      setRefused({ message: e instanceof Error ? e.message : "The decision failed", late });
      if (late) await load();
    }
    setBusy(false);
  };
  const flagged = useMemo(() => results.items.filter(wrong).length, [results]);

  if (error?.status === 404) return <NotFound run={false} />;
  if (error && !gate)
    return (
      <div className="sp-page sp-rv">
        <ErrorPanel onRetry={() => void load()}>{`The gate could not be loaded: ${error.message}`}</ErrorPanel>
      </div>
    );
  if (!gate)
    return (
      <div className="sp-page sp-rv">
        <SkeletonRows rows={5} label="Loading the gate…" height={56} />
      </div>
    );
  return (
    <div className="sp-page sp-rv sp-rv-gate" data-phone={phone || undefined}>
      <QueueNav id={id} />
      {error && <ErrorPanel onRetry={() => void load()}>{`Not updated: ${error.message}`}</ErrorPanel>}
      <Head gate={gate} />
      <ChecksBar summary={gate.summary} large />
      {refused && (
        <Alert role="alert" color="failed" variant="light" title={refused.late ? "Someone decided first: your decision was not applied" : "The decision was not applied"}>
          {refused.message}
        </Alert>
      )}
      <Resolution gate={gate} />
      {gate.notes.length > 0 && (
        <Alert color="review" variant="light" icon={<Icon name="warn" />} title="Before you decide">
          {gate.notes.map((note) => (
            <p key={note} className="sp-rv-why">
              {note}
            </p>
          ))}
        </Alert>
      )}
      <Tabs value={tab} onChange={setTab} keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="summary">Summary</Tabs.Tab>
          <Tabs.Tab value="items">{flagged > 0 ? `Items · ${flagged} flagged` : "Items"}</Tabs.Tab>
        </Tabs.List>
        <Tabs.Panel value="summary" pt="md">
          <Summary gate={gate} results={results.items} total={results.total} onItems={() => setTab("items")} />
        </Tabs.Panel>
        <Tabs.Panel value="items" pt="md">
          {results.total > results.items.length && <p className="sp-muted">{`The ${results.items.length} worst of ${results.total} results.`}</p>}
          <AdminTable
            label="Items"
            rows={results.items}
            rowKey={(r) => `${r.check_key}:${r.file}:${r.item_key}`}
            rowLabel={(r) => `${r.item_key ?? "the check"}, ${r.check_key}`}
            columns={ITEM_COLUMNS}
            storageKey="spectio.review.items.columns.v1"
            defaultSort={{ key: "verdict" }}
            searchText={(r) => `${r.item_key} ${r.check_key}`}
            searchPlaceholder="Search item, check"
            emptyLabel="This gate declares no check."
          />
        </Tabs.Panel>
      </Tabs>
      {gate.state === "open" && <DecisionBar gate={gate} busy={busy} onDecide={(action, why) => void decide(action, why)} />}
    </div>
  );
}
