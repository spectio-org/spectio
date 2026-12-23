import { Button, Loader, Popover } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { Fragment, type ReactNode, useState } from "react";
import { type Run, type RunDetail, type RunLinks, sendToDepictio } from "../api";
import { Icon } from "../icons";
import { remember, remembered } from "../shell/FoldSection";
import { SourceMark } from "../shell/EngineMark";
import { SectionCard } from "../shell/ui";
import { runName } from "./RunState";
import { isTerminal } from "./stateWord";
import "./data-trail.css";

// Where a run's data came from and where its results went (api §7; board Proposal-RunLinks 3A, then
// "Data trail" with logos and two list columns, Thomas 2026-12-23): a chain on the run page, and the
// Data from and Results in columns of the runs list. The names and addresses are the instance's own configuration: no
// tool is named here, and a record with no known address is plain text.

type Ref = NonNullable<RunDetail["external_refs"]>[number];

const SHOWN = 3;
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const isInput = (g: RunLinks) => g.role === "input" || g.role === null; // null: the caller did not say
const groupKey = (g: RunLinks) => `${g.source}:${g.type}/${g.role ?? ""}`;
const label = (r: Ref) => r.name ?? r.ref.slice(r.ref.indexOf("/") + 1);
/** A group's records, S02 before S10. */
const refsOf = (g: RunLinks, refs: Ref[]) =>
  refs.filter((r) => r.role === g.role && r.ref.startsWith(`${g.source}:${g.type}/`)).sort((a, b) => label(a).localeCompare(label(b), undefined, { numeric: true }));

/** A link to another tool: a new tab, marked by its icon and named with the tool. */
function Away({ href, name, children }: { href: string; name: string; children: ReactNode }) {
  return (
    <a className="sp-trail-link" href={href} target="_blank" rel="noopener noreferrer" aria-label={`${name} (new tab)`}>
      <span>{children}</span>
      <Icon name="externalLink" />
    </a>
  );
}

function Record({ item, source }: { item: Ref; source: string }) {
  const text = label(item);
  if (item.url) return <Away href={item.url} name={`${text} in ${source}`}>{text}</Away>;
  return <span className="sp-trail-plain">{text}</span>;
}

/** The records past the first ones, in a list one can search. */
function More({ group, refs }: { group: RunLinks; refs: Ref[] }) {
  const [q, setQ] = useState("");
  const what = `${refs.length} ${group.type_name}`;
  const found = refs.filter((r) => `${r.name ?? ""} ${r.ref}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Popover position="bottom-start" width={320} radius="md" shadow="md" trapFocus returnFocus onClose={() => setQ("")}>
      <Popover.Target>
        <button type="button" className="sp-link-button" aria-label={`Show all ${what}`}>
          +{refs.length - SHOWN} more
        </button>
      </Popover.Target>
      <Popover.Dropdown aria-label={capital(what)}>
        <input type="search" className="sp-trail-search" placeholder={`Search ${what}`} aria-label={`Search ${what}`} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <ul className="sp-trail-all">
          {found.map((r) => (
            <li key={r.ref}>
              <Record item={r} source={group.source_name} />
            </li>
          ))}
        </ul>
        {!found.length && <p className="sp-muted">None matches.</p>}
      </Popover.Dropdown>
    </Popover>
  );
}

/** One tool's records of one type, under the tool's mark: "From LabID", "12 datasets", the first names. */
function Group({ group, refs, titled }: { group: RunLinks; refs: Ref[]; titled: boolean }) {
  return (
    <div className="sp-trail-group">
      {titled && (
        <span className="sp-trail-title">
          <SourceMark source={group.source} /> {group.role === "result" ? "In" : "From"} {group.source_name}
        </span>
      )}
      <b>
        {group.count} {group.type_name}
      </b>
      <span className="sp-trail-refs">
        {refs.slice(0, SHOWN).map((r) => (
          <Record key={r.ref} item={r} source={group.source_name} />
        ))}
        {refs.length > SHOWN && <More group={group} refs={refs} />}
      </span>
    </div>
  );
}

/** The run's own record in another tool: "Run record", with the tool's mark. */
function OwnRecord({ group, refs }: { group: RunLinks; refs: Ref[] }) {
  return (
    <span className="sp-trail-refs">
      <SourceMark source={group.source} />
      {refs.map((r) => (
        <Record key={r.ref} item={{ ...r, name: r.name ?? capital(group.type_name) }} source={group.source_name} />
      ))}
      <span className="sp-muted">in {group.source_name}</span>
    </span>
  );
}

/** The results' end of the trail before they are in depictio: when they can be sent, the button, the
 * wait, or why it failed. Only the run's owner may send: the server says so to anyone else. */
function Send({ run, onRun }: { run: RunDetail; onRun: (run: RunDetail) => void }) {
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const { state, detail } = run.depictio!;
  const send = () => {
    setAsking(true);
    setRefused(null);
    sendToDepictio(run.id)
      .then(onRun, (e: unknown) => setRefused(e instanceof Error ? e.message : "depictio was not asked."))
      .finally(() => setAsking(false));
  };
  const why = refused ?? (state === "failed" ? detail : null);
  return (
    <div className="sp-trail-group">
      <span className="sp-trail-title">
        <SourceMark source="depictio" /> In depictio
      </span>
      {state === "not-ready" && <span className="sp-muted">{isTerminal(run.state) ? "The run did not succeed: nothing to send" : "Ready to send when the run succeeds"}</span>}
      {state === "sending" && (
        <span className="sp-trail-refs" role="status">
          <Loader size="xs" /> Making the dashboard. You can leave this page.
        </span>
      )}
      {why && (
        <span className="sp-trail-why" role="alert">
          Not sent: {why}
        </span>
      )}
      {(state === "ready" || state === "failed") && (
        <span>
          <Button size="xs" variant="light" loading={asking} onClick={send}>
            {state === "failed" ? "Try again" : "Make a dashboard in depictio"}
          </Button>
        </span>
      )}
    </div>
  );
}

/** The run page's Data trail panel: no link and nothing to send, no panel. */
export function DataTrail({ run, onRun }: { run: RunDetail; onRun: (run: RunDetail) => void }) {
  const [open, setOpen] = useState(() => remembered("run", "data-trail") ?? true);
  const links = run.links ?? [];
  const refs = run.external_refs ?? [];
  const toSend = !!run.depictio && run.depictio.state !== "sent";
  if (!links.length && (!toSend || run.depictio?.state === "not-ready")) return null;
  const groups = (list: RunLinks[]) => list.map((g, i) => <Group key={groupKey(g)} group={g} refs={refsOf(g, refs)} titled={g.source !== list[i - 1]?.source} />);
  const inputs = links.filter(isInput);
  const results = links.filter((g) => g.role === "result");
  const steps: { key: string; body: ReactNode }[] = [
    { key: "inputs", body: inputs.length ? groups(inputs) : null },
    {
      key: "run",
      body: (
        <div className="sp-trail-group">
          <span className="sp-trail-title">
            <Icon name="runs" /> This run
          </span>
          <b>{runName(run)}</b>
          {links
            .filter((g) => g.role === "record")
            .map((g) => (
              <OwnRecord key={groupKey(g)} group={g} refs={refsOf(g, refs)} />
            ))}
        </div>
      ),
    },
    {
      key: "results",
      body: (results.length > 0 || toSend) && (
        <>
          {groups(results)}
          {toSend && <Send run={run} onRun={onRun} />}
          {run.depictio?.state === "sent" && run.depictio.detail && <span className="sp-muted">{run.depictio.detail}</span>}
        </>
      ),
    },
  ];
  return (
    <SectionCard
      id="run-data-trail"
      className="sp-trail"
      title="Data trail"
      icon="route"
      section="runs"
      description="Where this run's data came from, and where its results went"
      collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        remember("run", "data-trail", next);
      }}
    >
      <ol className="sp-trail-chain">
        {steps
          .filter((step) => step.body)
          .map((step, i) => (
            <Fragment key={step.key}>
              {i > 0 && (
                <li className="sp-trail-arrow" aria-hidden="true">
                  <Icon name="arrowRight" />
                </li>
              )}
              <li className="sp-trail-step">{step.body}</li>
            </Fragment>
          ))}
      </ol>
    </SectionCard>
  );
}

const linksOf = { from: isInput, to: (g: RunLinks) => g.role === "result" };
export type TrailEnd = keyof typeof linksOf;
export const hasTrail = (run: Run, end: TrailEnd) => !!run.links?.some(linksOf[end]);

/** One end of the trail in the runs list: the tool's mark and "12 datasets", which opens the run, or
 * "Dashboard", which opens the record itself; under it, the tool's name. The run page has the rest. */
export function TrailCell({ run, end }: { run: Run; end: TrailEnd }) {
  const [g, ...others] = (run.links ?? []).filter(linksOf[end]);
  const more = new Set(others.map((o) => o.source_name).filter((name) => name !== g?.source_name)); // other tools
  if (!g) return <span className="sp-muted">—</span>;
  const text = g.count > 1 ? `${g.count} ${g.type_name}` : capital(g.type_name);
  return (
    <span className="sp-trail-cell">
      <SourceMark source={g.source} />
      <span className="sp-trail-words">
        {g.url && g.count === 1 ? (
          <Away href={g.url} name={`${text} of ${runName(run)} in ${g.source_name}`}>
            {text}
          </Away>
        ) : (
          <Link to="/runs/$id" params={{ id: run.id }} aria-label={`${text} ${end === "from" ? "from" : "in"} ${g.source_name}, ${runName(run)}`}>
            {text}
          </Link>
        )}
        <span className="sp-trail-tool">
          {g.source_name}
          {more.size > 0 && ` +${more.size} more`}
        </span>
      </span>
    </span>
  );
}
