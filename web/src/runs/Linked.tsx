import { Popover } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { Fragment, type ReactNode, useState } from "react";
import type { Run, RunDetail, RunLinks } from "../api";
import { type IconName, Icon } from "../icons";
import { remember, remembered } from "../shell/FoldSection";
import { SectionCard } from "../shell/ui";
import { runName } from "./RunState";
import { shortId } from "./stateWord";
import "./linked.css";

// What a run is linked to in other tools (api §7; board Proposal-RunLinks, 3A and 4B, Thomas
// 2026-12-23): a chain on the run page, from its inputs to what its results became, and the same
// links in words in the runs list. The names and addresses are the instance's own configuration: no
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
/** The order of the chain: what the run read, its own record, what became of it. */
const STEP = { input: 0, record: 1, result: 2 };
const inOrder = (links: RunLinks[]) => [...links].sort((a, b) => STEP[a.role ?? "input"] - STEP[b.role ?? "input"]);

/** A link to another tool: a new tab, marked by its icon and named with the tool. */
function Away({ href, name, children }: { href: string; name: string; children: ReactNode }) {
  return (
    <a className="sp-linked-link" href={href} target="_blank" rel="noopener noreferrer" aria-label={`${name} (new tab)`}>
      <span>{children}</span>
      <Icon name="externalLink" />
    </a>
  );
}

function Record({ item, source }: { item: Ref; source: string }) {
  const text = label(item);
  if (item.url) return <Away href={item.url} name={`${text} in ${source}`}>{text}</Away>;
  return <span className="sp-linked-plain">{text}</span>;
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
        <input type="search" className="sp-linked-search" placeholder={`Search ${what}`} aria-label={`Search ${what}`} value={q} onChange={(e) => setQ(e.currentTarget.value)} />
        <ul className="sp-linked-all">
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

function Group({ group, refs }: { group: RunLinks; refs: Ref[] }) {
  // one record with no name: the word for it says more than its ID
  if (refs.length === 1 && !refs[0].name) {
    return (
      <span className="sp-linked-refs">
        <Record item={{ ...refs[0], name: capital(group.type_name) }} source={group.source_name} />
        <span className="sp-muted">{group.source_name}</span>
      </span>
    );
  }
  return (
    <div className="sp-linked-group">
      <span>
        <b>
          {group.count} {group.type_name}
        </b>{" "}
        <span className="sp-muted">{group.source_name}</span>
      </span>
      <span className="sp-linked-refs">
        {refs.slice(0, SHOWN).map((r) => (
          <Record key={r.ref} item={r} source={group.source_name} />
        ))}
        {refs.length > SHOWN && <More group={group} refs={refs} />}
      </span>
    </div>
  );
}

/** The run page's Linked panel: no link, no panel. */
export function LinkedPanel({ run }: { run: RunDetail }) {
  const [open, setOpen] = useState(() => remembered("run", "linked") ?? true);
  const links = inOrder(run.links ?? []);
  const refs = run.external_refs ?? [];
  if (!links.length) return null;
  const groups = (list: RunLinks[]) => list.map((g) => <Group key={groupKey(g)} group={g} refs={refsOf(g, refs)} />);
  const inputs = links.filter(isInput);
  const results = links.filter((g) => g.role === "result");
  const steps: { title: string; icon: IconName; body: ReactNode }[] = [];
  if (inputs.length) steps.push({ title: "Inputs", icon: "table", body: groups(inputs) });
  steps.push({
    title: "This run",
    icon: "runs",
    body: (
      <>
        <span>
          <b className="sp-mono">{shortId(run.id)}</b> <span className="sp-muted">{run.workflow.name}</span>
        </span>
        {groups(links.filter((g) => g.role === "record"))}
      </>
    ),
  });
  if (results.length) steps.push({ title: "Results", icon: "chart", body: groups(results) });
  return (
    <SectionCard
      id="run-linked"
      className="sp-linked"
      title="Linked"
      icon="route"
      section="runs"
      description={links.map((g) => `${g.count} ${g.type_name} in ${g.source_name}`).join(" · ")}
      collapsible
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        remember("run", "linked", next);
      }}
    >
      <ol className="sp-linked-chain">
        {steps.map((step, i) => (
          <Fragment key={step.title}>
            {i > 0 && (
              <li className="sp-linked-arrow" aria-hidden="true">
                <Icon name="arrowRight" />
              </li>
            )}
            <li className="sp-linked-step">
              <span className="sp-linked-title">
                <Icon name={step.icon} /> {step.title}
              </span>
              {step.body}
            </li>
          </Fragment>
        ))}
      </ol>
    </SectionCard>
  );
}

/** The links in words: "12 from LabID" opens the run, "Dashboard" the record itself. Two lines at
 * most, the inputs then the results; the run page has the rest. */
export function LinkedCell({ run }: { run: Run }) {
  const links = run.links ?? [];
  if (!links.length) return <span className="sp-muted">—</span>;
  const sources = new Map<string, number>();
  for (const g of links.filter(isInput)) sources.set(g.source_name, (sources.get(g.source_name) ?? 0) + g.count);
  const toRun = (text: string, key: string) => (
    <Link key={key} to="/runs/$id" params={{ id: run.id }} aria-label={`${text}, ${runName(run)}`}>
      {text}
    </Link>
  );
  const inputs = [...sources].map(([source, n]) => toRun(`${n} from ${source}`, source));
  const others = (role: RunLinks["role"]) =>
    links
      .filter((g) => g.role === role)
      .map((g) => {
        if (g.count > 1) return toRun(`${g.count} ${g.type_name}`, groupKey(g));
        const text = capital(g.type_name);
        if (!g.url) return toRun(text, groupKey(g));
        return (
          <Away key={groupKey(g)} href={g.url} name={`${text} of ${runName(run)} in ${g.source_name}`}>
            {text}
          </Away>
        );
      });
  const [first, ...rest] = [...inputs.slice(0, 1), ...others("result"), ...inputs.slice(1), ...others("record")];
  return (
    <span className="sp-linked-cell">
      {first}
      {rest[0]}
    </span>
  );
}
