// The graph demo (issue #160): the real Spectio screens against the in-page demo server, opened on
// the live run's Graph tab. Built into one HTML file by `node scripts/demo.mjs`.
import "@mantine/core/styles.css";
import "../app.css";
import "../fonts";
import { MantineProvider } from "@mantine/core";
import { RouterProvider, createMemoryHistory } from "@tanstack/react-router";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { createAppRouter } from "../routes";
import { providerProps } from "../shell/theme";
import { KitShowcase } from "./KitShowcase";
import { DONE, LIVE, SMK, install, isPaused, reset, setPaused } from "./server";
import "./demo.css";

install();
// `?go=/launch` opens another screen first
// `?go=kit` opens the UI kit showcase instead of a screen
const start = new URLSearchParams(window.location.search).get("go") ?? `/runs/${LIVE}?tab=graph&level=process&overlay=state`;
const showKit = start === "kit";
const router = createAppRouter(createMemoryHistory({ initialEntries: [showKit ? "/" : start] }));

const RUNS = [
  { id: LIVE, label: "Live run (Nextflow)" },
  { id: DONE, label: "Previous run" },
  { id: SMK, label: "Failed run (Snakemake)" },
];

function DemoBar() {
  const [open, setOpen] = useState(() => window.innerWidth > 700); // folded on a phone
  const [paused, setP] = useState(isPaused());
  const go = (id: string) => router.navigate({ to: "/runs/$id", params: { id }, search: { tab: "graph" } as never });
  if (!open)
    return (
      <button type="button" className="demo-fab" onClick={() => setOpen(true)} aria-label="Open the demo controls">
        Demo
      </button>
    );
  return (
    <section className="demo-bar" aria-label="Demo controls">
      <header>
        <strong>Workflow graph demo</strong>
        <button type="button" className="demo-x" onClick={() => setOpen(false)} aria-label="Hide the demo controls">
          ×
        </button>
      </header>
      <p>Spectio's real screens, with a simulated server in this page. The live run advances 15 s of pipeline time per second.</p>
      <div className="demo-row" role="group" aria-label="Open a run's graph">
        {RUNS.map((r) => (
          <button key={r.id} type="button" onClick={() => go(r.id)}>
            {r.label}
          </button>
        ))}
      </div>
      <div className="demo-row" role="group" aria-label="Simulation">
        <button type="button" aria-pressed={paused} onClick={() => (setPaused(!paused), setP(!paused))}>
          {paused ? "Resume the run" : "Pause the run"}
        </button>
        <button type="button" onClick={() => (reset(), setP(false), go(LIVE))}>
          Restart the run
        </button>
      </div>
      <details>
        <summary>Things to try</summary>
        <ul>
          <li>Show: Stages, Subworkflows, Processes, Jobs (one box per job, named by its sample or wildcards).</li>
          <li>Double-click a box to fold its subworkflow or stage, or to unfold a group.</li>
          <li>Right-click a step to read its code; click a link to see the files it carries.</li>
          <li>Colour by: the legend says what each colour measures.</li>
          <li>Search: <code>state:running</code>, <code>param:genome</code>, <code>kind:checkpoint</code>, <code>STAR</code>.</li>
          <li>The Snakemake run: branches, a checkpoint, temporary files, one failed job.</li>
          <li>Compare with the previous run (it skipped RSeQC); Replay; export as HTML.</li>
        </ul>
      </details>
    </section>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MantineProvider {...providerProps}>
      {showKit ? (
        <KitShowcase />
      ) : (
        <>
          <RouterProvider router={router} />
          <DemoBar />
        </>
      )}
    </MantineProvider>
  </StrictMode>,
);
