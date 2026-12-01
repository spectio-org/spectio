import "./catalog.css";
import { Button } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { CatalogItem, Run } from "../api";
import { Icon } from "../icons";
import { recentPipelines } from "../launch/TryPipelines";
import { Ago } from "../shell/Ago";
import { EngineMark } from "../shell/EngineMark";
import { Tag } from "../shell/ui";
import { StateDot } from "./CatalogTable";
import { entryLabel, sameLocation } from "./entry";

// "Launch again" (Launchpad B): the user's last three distinct pipelines, from the runs. Launch opens
// the review step prefilled from that run, as "Copy to a new launch" does (`from=<run ID>`).

const SHOWN = 3;
/** The last path segment of a location, for a pipeline the catalog does not hold. */
const basename = (location: string) => location.replace(/\/$/, "").split("/").pop() || location;

/** The run's pipeline as the catalog names it when it is one of its entries, else as the run does. */
export const pipelineName = (run: Run, items: CatalogItem[]) => {
  const entry = items.find((e) => sameLocation(e.location, run.workflow.location));
  return entry ? entryLabel(entry) : (run.workflow.name ?? basename(run.workflow.location));
};

export function LaunchAgain({ runs, items }: { runs: Run[] | null; items: CatalogItem[] }) {
  const id = useId();
  // a run started from a terminal has no launch to copy
  const recent = recentPipelines((runs ?? []).filter((r) => r.origin !== "cli-observed")).slice(0, SHOWN);
  if (recent.length === 0) return null;
  return (
    <section className="sp-lp-again" aria-labelledby={id}>
      <h2 id={id} className="sp-lp-h">
        <Icon name="history" /> Launch again
      </h2>
      <ul className="sp-lp-cards">
        {recent.map((run) => {
          const name = pipelineName(run, items);
          return (
            <li key={run.id} className="sp-lp-card">
              <span className="sp-lp-mark sp-lp-mark-lg">
                <EngineMark engine={run.workflow.engine} size={28} />
              </span>
              <div className="sp-lp-card-text">
                <span className="sp-lp-card-title">
                  <strong>{name}</strong>
                  {run.workflow.version && (
                    <Tag icon="tag" className="sp-mono">
                      {run.workflow.version}
                    </Tag>
                  )}
                </span>
                <Link to="/runs/$id" params={{ id: run.id }} className="sp-lp-last">
                  <StateDot state={run.state} />
                  <Ago iso={run.created_at} />
                </Link>
              </div>
              <Button
                renderRoot={(props) => <Link to="/launch/$step" params={{ step: "review" }} search={{ from: run.id }} {...props} />}
                variant="filled"
                className="sp-lp-go"
                leftSection={<Icon name="runs" />}
                aria-label={`Launch ${name} again`}
              >
                Launch
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
