import { Button, Drawer, Modal } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useState } from "react";
import { ApiError, type RunDetail, type ServerVersion, resumeRun } from "../api";
import { runEnvName } from "../environments/fields";
import { Icon } from "../icons";
import { usePhone } from "../shell/layout";
import { engineName, isTerminal, runWord, words } from "./stateWord";

// Resume (P1 Task 32 part two; ui-spec §4.4 run tools note; boards LiteRunActions A and C-F,
// MLiteResumeSheet): a failed or cancelled run's primary action. It asks first, in a dialog on the
// desktop and a bottom sheet on the phone (aria-modal, Cancel focused first, focus back on Resume),
// then posts `:relaunch` with `mode: resume` and opens the new run. When `actions.resume` says no,
// Resume stays visible, aria-disabled, its reason as text it is described by.

/** The words for why Resume is refused: `actions.resume.reason`, and the `reason` of a `409` of
 * `:relaunch` (api §5.1), which may also be `profiles_unknown`. */
export function refusedWords(reason: string, run: RunDetail, server: ServerVersion | null): ReactNode {
  switch (reason) {
    case "running":
      return "The run's head is still running. Resume when it has ended.";
    case "head_unverified":
      return `The head may still be running on ${run.head?.node ?? "its node"}, and Spectio cannot check it from ${server?.node ?? "this node"}. Resume when it has ended.`;
    case "resume_in_progress": {
      const child = run.resumed_as.find((r) => !isTerminal(r.state));
      return child ? (
        <>
          A resume of this run is already running:{" "}
          <Link className="sp-text-link" to="/runs/$id" params={{ id: child.id }}>
            {child.name ?? child.id}
          </Link>
          .
        </>
      ) : (
        "A run of this launch directory has not ended yet."
      );
    }
    case "cli_observed":
      return "Runs started from a terminal are resumed from the terminal.";
    case "not_failed_or_cancelled":
      return "Only a failed or cancelled run can be resumed.";
    case "launch_dir_refused":
      return "Spectio will not resume in this run's launch directory: it, or a file in it, is not yours or is writable by others.";
    case "session_id_refused":
      return "This run's Nextflow session ID is not one Spectio can pass to -resume.";
    case "profiles_unknown":
      return "Spectio cannot read this run's profiles from its run directory, so it cannot resume it as it ran.";
    default:
      return null;
  }
}

/** Where the resume runs, from the run's snapshot (ui-spec §4.8.1 Resume, api §5.4); a run with
 * no snapshot (started from a terminal) says nothing. */
function whereWords(run: RunDetail, server: ServerVersion | null): string | null {
  const env = run.environment;
  if (!env || env.state === "not_readable") return null;
  if (env.state === "not_recorded") return `This run has no recorded environment: it resumes on the server's default (${server?.executor ?? "slurm"}).`;
  if (env.executor === "local" && server?.executor === "slurm" && !env.local?.cpus && !env.local?.mem_mib) {
    return "It runs with the login node's limits (2 CPUs, 8 GiB).";
  }
  return `Runs on ${runEnvName(env)} as before.`;
}

/** What the resume reuses of the launch's default resources and kept config file (api §5.7). */
function extrasWords(run: RunDetail): string | null {
  const resources = run.default_resources?.state === "recorded";
  const kept = run.config_file?.state === "recorded" ? run.config_file.kept_as : null;
  if (resources && kept) return `Same resources and the same kept config file (${kept}) as before.`;
  if (resources) return "Same resources as before.";
  return kept ? `The same kept config file (${kept}) as before.` : null;
}

/** The dialog's text: where the new run starts and what the engine reuses. The launch directory
 * is named only for a run that is not itself a resume: a resume runs in its first run's. */
function Ask({ run, server }: { run: RunDetail; server: ServerVersion | null }) {
  const snakemake = run.workflow.engine === "snakemake";
  const { units } = words(run.workflow.engine);
  const where = server && !run.parent_run_id ? `${server.runs_root}/${run.id}/launch` : null;
  const head = run.head;
  const runsOn = whereWords(run, server);
  const extras = extrasWords(run);
  return (
    <>
      <p>
        Spectio starts a new run in the same launch directory. {engineName(run.workflow.engine)} runs again with{" "}
        <code>{snakemake ? "--rerun-incomplete" : "-resume"}</code> and reuses the {run.summary.tasks.done} {units} that finished. This
        run stays {runWord(run.state)}.
      </p>
      {where && <code className="sp-resume-path">{where}</code>}
      {runsOn && <p>{runsOn}</p>}
      {extras && <p>{extras}</p>}
      {head && !head.alive && (
        <p className="sp-note">The head of this run has ended on {head.node} (checked): Spectio unlocks the directory first.</p>
      )}
    </>
  );
}

/** Whether the server lets this run resume, its recorded environment being readable. */
export const canResume = (run: RunDetail): boolean => run.actions.resume.allowed && run.environment?.state !== "not_readable";

/** Why a run cannot resume, in words; null when it can. */
function whyNot(run: RunDetail, server: ServerVersion | null): ReactNode {
  if (canResume(run)) return null;
  if (run.environment?.state === "not_readable") return "Its recorded environment cannot be read.";
  return refusedWords(run.actions.resume.reason ?? "", run, server) ?? "Resume is not possible now.";
}

/** The reason alone, where a button that does nothing would only take room. */
export function ResumeRefused({ run, server }: { run: RunDetail; server: ServerVersion | null }) {
  return (
    <p className="sp-resume-why">
      <Icon name="info" /> <span>Cannot be resumed. {whyNot(run, server)}</span>
    </p>
  );
}

/** `name`: the row's name, for a Resume among others (Home's Needs attention): "Resume <name>". */
export function ResumeAction({ run, server, fullWidth = false, name }: { run: RunDetail; server: ServerVersion | null; fullWidth?: boolean; name?: string }) {
  const whyId = name ? `resume-why-${run.id}` : "resume-why";
  const phone = usePhone();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const why = whyNot(run, server);
  const allowed = why === null;

  const close = () => {
    setAsking(false);
    setError(null);
  };
  const confirm = () => {
    setSending(true);
    setError(null);
    resumeRun(run.id)
      .then((child) => navigate({ to: "/runs/$id", params: { id: child.id } }))
      .catch((e: Error) => {
        const words = e instanceof ApiError && e.reason ? refusedWords(e.reason, run, server) : null;
        // a 422 (a changed kept file, api §5.7) in the server's words, without its field names
        const fields = e instanceof ApiError && e.errors.length ? e.errors.map((f) => f.message).join("; ") : null;
        setError(words ?? fields ?? e.message);
      })
      .finally(() => setSending(false));
  };

  const cancel = (
    <Button variant="default" data-autofocus onClick={close} fullWidth={phone}>
      Cancel
    </Button>
  );
  const go = (
    <Button onClick={confirm} loading={sending} leftSection={<Icon name="reload" size="button" />} fullWidth={phone}>
      Resume
    </Button>
  );
  const body = (
    <>
      <Ask run={run} server={server} />
      {error && (
        <p role="alert" className="sp-alert">
          Not resumed: {error}
        </p>
      )}
      {/* next-wave T4: the same resume, with parameters, inputs or resources changed in the Launch wizard */}
      <p className="sp-note">
        <Link className="sp-text-link" to="/launch/$step" params={{ step: "inputs" }} search={{ resume: run.id }}>
          Resume with changes…
        </Link>{" "}
        opens Launch prefilled from this run, and says which changes keep the cache.
      </p>
      {/* ui-spec §12.4: Cancel then Resume, the confirm last on the phone too */}
      <div className="sp-dialog-foot" data-stack={phone || undefined}>
        {cancel}
        {go}
      </div>
    </>
  );
  return (
    <>
      <Button
        className="sp-resume"
        onClick={() => allowed && setAsking(true)}
        aria-disabled={allowed ? undefined : true}
        data-disabled={allowed ? undefined : true}
        aria-label={name ? `Resume ${name}` : undefined}
        aria-describedby={why ? whyId : undefined}
        leftSection={<Icon name="reload" size="button" />}
        fullWidth={fullWidth}
      >
        Resume
      </Button>
      {why && (
        <p id={whyId} className="sp-resume-why">
          <Icon name="info" /> <span>{why}</span>
        </p>
      )}
      {phone ? (
        <Drawer
          opened={asking}
          onClose={close}
          position="bottom"
          title="Resume this run?"
          returnFocus
          classNames={{ content: "sp-bottom-sheet", title: "sp-sheet-title" }}
        >
          {body}
        </Drawer>
      ) : (
        <Modal opened={asking} onClose={close} title="Resume this run?" returnFocus centered classNames={{ title: "sp-sheet-title" }}>
          {body}
        </Modal>
      )}
    </>
  );
}
