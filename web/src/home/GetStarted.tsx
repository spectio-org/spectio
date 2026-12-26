import { Button, Skeleton } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useEffect, useState } from "react";
import { type Run, listCatalog, listComputes } from "../api";
import type { IconName } from "../icons";
import { TryPipelines } from "../launch/TryPipelines";
import { plural } from "../runs/stateWord";
import { IconChip, type SectionName, Tag } from "../shell/ui";
import { HomeCard } from "./HomeCard";

// The landing of a server where nothing has run yet: a welcome and a three-step checklist, each
// step read live. Adapted from depictio depictio/viewer/src/landing/LandingHint.tsx (MIT, same
// author): one card that says what the product is and where to start, nothing dims or blocks.

type StepState = "loading" | "done" | "todo" | "unknown";
interface Step {
  key: string;
  title: string;
  icon: IconName;
  section: SectionName;
  state: StepState;
  /** What the read says: "This machine is ready", "No pipeline yet". */
  status: ReactNode;
  to: "/compute" | "/catalog" | "/catalog/new" | "/launch";
  action: string;
}

/** `null` while loading, `false` when the read failed (the step then says so and keeps its link). */
type Read<T> = T | null | false;

function useRead<T>(read: (signal: AbortSignal) => Promise<T>, onError?: (why: string) => void): Read<T> {
  const [value, setValue] = useState<Read<T>>(null);
  useEffect(() => {
    const controller = new AbortController();
    read(controller.signal)
      .then(setValue)
      .catch((e: Error) => !controller.signal.aborted && (setValue(false), onError?.(e.message)));
    return () => controller.abort();
    // `read` is a module-level API function: one read per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

const stateOf = <T,>(value: Read<T>, done: (v: T) => boolean): StepState =>
  value === null ? "loading" : value === false ? "unknown" : done(value) ? "done" : "todo";

/** The welcome: what Spectio does, the one filled button, and the three things it works with. */
export function Welcome() {
  return (
    <section className="sp-card sp-hero" aria-labelledby="home-welcome-title">
      <div className="sp-hero-text">
        <h2 id="home-welcome-title" className="sp-hero-title">
          Launch, watch and steer your pipelines
        </h2>
        <p className="sp-hero-lead">Start Nextflow and Snakemake runs on your machine or your cluster, and follow them in one place.</p>
        <Button component={Link} to="/launch" size="md" variant="filled">
          Launch a workflow
        </Button>
      </div>
      <ol className="sp-hero-flow" aria-hidden="true">
        {(
          [
            ["server", "Compute", "environments"],
            ["route", "Pipeline", "catalog"],
            ["play", "Run", "runs"],
          ] as const
        ).map(([icon, label, section]) => (
          <li key={label}>
            <IconChip icon={icon} size="xl" section={section} className="sp-hero-node" />
            {label}
          </li>
        ))}
      </ol>
    </section>
  );
}

function StepCard({ step, next }: { step: Step; next: boolean }) {
  const done = step.state === "done";
  return (
    <li className="sp-start-step" data-state={step.state} data-next={next || undefined}>
      <IconChip icon={step.icon} size="lg" section={step.section} />
      <div className="sp-start-step-text">
        <h4 className="sp-start-step-title">
          {step.title}
          {done && (
            <Tag tone="ok" icon="check">
              Done
            </Tag>
          )}
          {next && <Tag tone="brand">Next</Tag>}
        </h4>
        {step.state === "loading" ? (
          <div role="status">
            <span className="sp-sr">Checking {step.title.toLowerCase()}…</span>
            <Skeleton height={14} width={180} radius="sm" aria-hidden="true" />
          </div>
        ) : (
          <p className="sp-start-step-status">
            <span className="sp-sr">{done ? "Done: " : "To do: "}</span>
            {step.status}
          </p>
        )}
      </div>
      <Button component={Link} to={step.to} variant={next ? "light" : "default"} className="sp-start-step-action">
        {step.action}
      </Button>
    </li>
  );
}

/** The "Get started" card: a compute, a pipeline in the catalog, a first run. */
export function GetStarted({ runs, total }: { runs: Run[]; total: number }) {
  const navigate = useNavigate();
  const [computesWhy, setComputesWhy] = useState(""); // the server's reason, such as an offline runner
  const computes = useRead(listComputes, setComputesWhy);
  const catalog = useRead(listCatalog);

  const usable = computes ? computes.items.filter((c) => c.usable) : [];
  const saved = catalog ? catalog.items.length : 0;
  const steps: Step[] = [
    {
      key: "compute",
      icon: "server",
      section: "environments",
      title: "Pick where runs execute",
      state: stateOf(computes, () => usable.length > 0),
      status:
        computes === false
          ? `The computes could not be read. ${computesWhy}`.trim()
          : usable.length > 0
            ? `${usable.map((c) => c.label ?? c.name).slice(0, 2).join(" and ")} ${usable.length === 1 ? "is" : "are"} ready${usable.length > 2 ? `, and ${usable.length - 2} more` : ""}.`
            : "No compute is ready yet.",
      to: "/compute",
      action: usable.length > 0 ? "Manage computes" : "Set up a compute",
    },
    {
      key: "catalog",
      icon: "catalog",
      section: "catalog",
      title: "Save a pipeline in the Launchpad",
      state: stateOf(catalog, (c) => c.items.length > 0),
      status:
        catalog === false
          ? "The Launchpad could not be read."
          : saved > 0
            ? `${plural(saved, "pipeline", "pipelines")} in the Launchpad.`
            : "Your Launchpad is empty.",
      to: saved > 0 ? "/catalog" : "/catalog/new",
      action: saved > 0 ? "Open the Launchpad" : "Add a pipeline",
    },
    {
      key: "run",
      icon: "play",
      section: "runs",
      title: "Run it",
      state: total > 0 ? "done" : "todo",
      status: total > 0 ? `${plural(total, "run", "runs")} so far.` : "Nothing has run yet.",
      to: "/launch",
      action: "Launch your first run",
    },
  ];
  const doneCount = steps.filter((s) => s.state === "done").length;
  const next = steps.find((s) => s.state === "todo" || s.state === "unknown")?.key;

  return (
    <HomeCard id="home-start" icon="flag" section="launch" title="Get started" meta={`${doneCount} of ${steps.length} done`}>
      <ol className="sp-start-steps" aria-label="Steps to your first run">
        {steps.map((step) => (
          <StepCard key={step.key} step={step} next={step.key === next} />
        ))}
      </ol>
      <div className="sp-start-try">
        <p className="sp-start-try-title">Only want to see it work?</p>
        <TryPipelines runs={runs} onPick={(location) => navigate({ to: "/launch", search: { location } })} />
      </div>
    </HomeCard>
  );
}
