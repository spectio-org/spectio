import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { Source, Version } from "../catalog/CatalogTable";
import { entryLabel } from "../catalog/entry";
import { Icon } from "../icons";
import { Ago } from "../shell/Ago";
import { EngineMark, PipelineMark } from "../shell/EngineMark";
import { HomeCard } from "./HomeCard";
import type { QuickPipeline } from "./homeData";

function QuickRow({ item }: { item: QuickPipeline }) {
  const { entry, run } = item;
  const label = entry ? entryLabel(entry) : (run.workflow.name ?? run.workflow.location);
  const location = entry ? entry.location : run.workflow.location;
  // a Launchpad entry opens Launch with it; a pipeline directory, with that directory (P3-parD)
  const search = entry ? { pipeline: entry.name } : { location };
  return (
    <li className="sp-quick-entry">
      <span className="sp-lp-mark">
        {entry ? <EngineMark engine={entry.engine} size={22} /> : <PipelineMark engine={run.workflow.engine} name={run.workflow.name} size={22} />}
      </span>
      <span className="sp-quick-text">
        <span className="sp-quick-title">
          <strong>{label}</strong>
          {entry ? <Version revision={entry.revision} /> : run.workflow.version && <span className="sp-version">{run.workflow.version}</span>}
        </span>
        <span className="sp-quick-sub">
          <Source location={location} />
          {run && (
            <span className="sp-muted">
              {"launched "}
              <Ago iso={run.created_at} />
            </span>
          )}
        </span>
      </span>
      <Button
        variant="light"
        size="xs"
        renderRoot={(props) => <Link to="/launch" search={search} {...props} />}
        leftSection={<Icon name="play" size="button" />}
        aria-label={entry ? `Launch ${label}` : `Launch ${label}, ${location}`}
      >
        Launch
      </Button>
    </li>
  );
}

/** Quick launch (Proposal Home H, item 5): the pipelines launched most recently, each with one
 * Launch, and the way to the Launchpad. */
export function QuickLaunch({ items }: { items: QuickPipeline[] }) {
  if (!items.length) return null;
  return (
    <HomeCard
      id="home-quick"
      icon="launch"
      section="catalog"
      title="Quick launch"
      meta="launched lately"
      actions={
        <Link to="/catalog" className="sp-link sp-link-end">
          Launchpad <Icon name="arrowRight" />
        </Link>
      }
    >
      <ul className="sp-quick" aria-label="Quick launch">
        {items.map((item) => (
          <QuickRow key={item.key} item={item} />
        ))}
      </ul>
    </HomeCard>
  );
}
