import { Button, Skeleton } from "@mantine/core";
import { Link } from "@tanstack/react-router";
import { useId } from "react";
import type { Compute, ExecutionProfile } from "../api";
import { type Resolved, label, memWords, summary, timeWords } from "../environments/fields";
import { Icon, type IconName } from "../icons";
import { executorLabel, plural } from "../runs/stateWord";
import { useServer } from "../server";
import { IconChip } from "../shell/ui";

// The "Where it runs" choice of Launch (#408; ui-spec §4.8.1 "At Launch"), drawn as two rows of
// selectable cards: the compute (its executor as a pictogram, a dot for its state), then the
// execution profile on it (CPUs, memory, time and GPU as icon and value chips). The chosen profile's
// line under them says the same in words. Profiles are made on the Compute page.

interface Props {
  /** The profiles on a usable compute, in the list's order. */
  offered: Resolved[];
  /** Every compute and every profile the server lists: an unusable compute is drawn, not selectable. */
  computes: Compute[];
  allProfiles: ExecutionProfile[];
  /** The lists were read. */
  loaded: boolean;
  failed: boolean | string;
  chosen: Resolved | null;
  /** The catalog entry's name when its list of profiles limits the choice. */
  fromEntry: string | null;
  onChoose: (name: string) => void;
  onRetry: () => void;
  /** A `422` on the profile. */
  error?: string;
}

/** "gpu:H100:1" is one H100, "gpu:2" two GPUs; any other GRES is shown as the server wrote it. */
export function gpuWords(gres: string | null | undefined): string | null {
  if (!gres) return null;
  const [kind, ...rest] = gres.split(":");
  if (kind !== "gpu") return gres;
  const count = rest.length && /^\d+$/.test(rest[rest.length - 1]) ? Number(rest.pop()) : 1;
  const model = rest.join(":");
  return model ? `${count} × ${model}` : plural(count, "GPU", "GPUs");
}

interface Facts {
  icon: IconName;
  name: string;
  value: string | null;
}

/** The numbers a card shows, the same four on every SLURM profile so cards compare at a glance; a
 * local profile has its machine's CPUs and memory. A null value is drawn as "default" (none, for GPU). */
function factsOf(r: Resolved): Facts[] {
  if (r.executor === "slurm") {
    const s = r.slurm;
    return [
      { icon: "cpu", name: "CPUs", value: s?.cpus ? plural(s.cpus, "CPU", "CPUs") : null },
      { icon: "memory", name: "Memory", value: s?.mem_mib ? memWords(s.mem_mib) : null },
      { icon: "clock", name: "Time", value: s?.time_min ? timeWords(s.time_min) : null },
      { icon: "gpu", name: "GPU", value: gpuWords(s?.gres) },
    ];
  }
  return [
    { icon: "cpu", name: "CPUs", value: r.local?.cpus ? plural(r.local.cpus, "CPU", "CPUs") : null },
    { icon: "memory", name: "Memory", value: r.local?.mem_mib ? memWords(r.local.mem_mib) : null },
  ];
}

/** A group of cards that is one radio group: native radios under the cards, so the arrow keys and
 * the labels are the browser's. */
function Group({ legend, error, children }: { legend: string; error?: string; children: React.ReactNode }) {
  const errorId = useId();
  return (
    <fieldset className="launch-pick-group" aria-describedby={error ? errorId : undefined} aria-invalid={error ? true : undefined}>
      <legend>{legend}</legend>
      <div className="launch-pick-cards">{children}</div>
      {error && (
        <p id={errorId} role="alert" className="sp-alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

interface CardProps {
  group: string;
  value: string;
  checked: boolean;
  disabled?: boolean;
  onPick: () => void;
  icon: IconName;
  title: string;
  /** The line under the title. */
  detail: string;
  /** The state dot, in a line of its own under the title: a tone, its word and what follows it. */
  state?: { tone: "ok" | "down"; word: string; more?: string };
  children?: React.ReactNode;
}

function Card({ group, value, checked, disabled, onPick, icon, title, detail, state, children }: CardProps) {
  const id = useId();
  return (
    <label className="launch-pick" data-checked={checked || undefined} data-disabled={disabled || undefined}>
      <input type="radio" name={group} value={value} checked={checked} disabled={disabled} onChange={onPick} aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`} />
      <span className="launch-pick-head">
        <IconChip icon={icon} section="launch" />
        <span className="launch-pick-text">
          <span id={`${id}-t`} className="launch-pick-title">
            {title}
          </span>
          <span className="launch-pick-detail">{detail}</span>
        </span>
        <span className="launch-pick-check" aria-hidden="true">
          <Icon name="check" />
        </span>
      </span>
      <span id={`${id}-d`} className="launch-pick-extra">
        {state && (
          <span className="launch-pick-state" data-tone={state.tone}>
            <span className="launch-pick-dot" aria-hidden="true" />
            <strong>{state.word}</strong>
            {state.more && <span className="launch-pick-more">{state.more}</span>}
          </span>
        )}
        {children}
      </span>
    </label>
  );
}

export function ProfileRow({ offered, computes, allProfiles, loaded, failed, chosen, fromEntry, onChoose, onRetry, error }: Props) {
  const server = useServer();
  if (failed) {
    return (
      <div className="launch-env-state">
        <p className="sp-alert">Profiles could not be read</p>
        {typeof failed === "string" && <p className="sp-muted">{failed}</p>}
        <Button variant="default" onClick={onRetry}>Retry</Button>
        <p className="sp-muted">The server's default profile will be used</p>
      </div>
    );
  }
  if (!loaded) {
    return (
      <div className="launch-env-state" aria-busy="true">
        <p className="sp-muted">Loading profiles…</p>
        <Skeleton height={44} />
      </div>
    );
  }
  if (offered.length === 0) {
    return (
      <div className="launch-env">
        <p className="sp-note">
          No profile can be used yet. <Link to="/compute">See Compute</Link>
        </p>
      </div>
    );
  }
  const node = server?.node ?? "the server";
  const line = (r: Resolved) => summary(r, node, server?.executor ?? "slurm", true);
  // the computes that carry an offered profile, and the unusable ones a profile of the list sits on
  const shown = computes.filter((c) => offered.some((r) => r.compute === c.name) || (!c.usable && allProfiles.some((p) => p.compute === c.name)));
  const onCompute = offered.filter((r) => r.compute === chosen?.compute);
  const pickCompute = (name: string) => {
    const first = offered.find((r) => r.compute === name);
    if (first) onChoose(first.name);
  };
  return (
    <div className="launch-env launch-pick-root">
      <Group legend="Compute">
        {shown.map((c) => {
          const count = offered.filter((r) => r.compute === c.name).length;
          const where = c.executor === "slurm" ? `${executorLabel("slurm")}${c.slurm?.account ? ` · account ${c.slurm.account}` : ""}` : server?.executor === "slurm" ? `Runs on ${node}` : "This machine";
          return (
            <Card
              key={c.name}
              group="launch-compute"
              value={c.name}
              checked={chosen?.compute === c.name}
              disabled={!c.usable}
              onPick={() => pickCompute(c.name)}
              icon={c.executor === "slurm" ? "cluster" : "laptop"}
              title={label(c)}
              detail={c.usable ? where : `${where}. ${c.unusable_reason ?? "Not usable"}`}
              state={c.usable ? { tone: "ok", word: "Ready", more: plural(count, "profile", "profiles") } : { tone: "down", word: "Unavailable" }}
            />
          );
        })}
      </Group>
      <Group legend="Profile" error={error}>
        {onCompute.map((r) => (
          <Card
            key={r.name}
            group="launch-profile"
            value={r.name}
            checked={chosen?.name === r.name}
            onPick={() => onChoose(r.name)}
            icon="sliders"
            title={label(r)}
            detail={r.slurm?.partition ? `Partition ${r.slurm.partition}` : r.executor === "slurm" ? "Partition: SLURM's default" : "On this compute"}
          >
            <ul className="launch-pick-facts">
              {factsOf(r).map((f) => (
                <li key={f.name} className="launch-pick-fact" data-unset={f.value === null || undefined}>
                  <Icon name={f.icon} />
                  <span className="sp-sr">{f.name} </span>
                  {f.value ?? (f.name === "GPU" ? "none" : "default")}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </Group>
      {chosen && (
        <p className="launch-pick-line" aria-live="polite">
          {`Compute ${chosen.compute}, ${executorLabel(chosen.executor)} · ${line(chosen)}`}
        </p>
      )}
      {fromEntry && <p className="sp-muted">{`The profiles of the pipeline ${fromEntry}`}</p>}
      <p>
        <Link to="/compute">Manage profiles</Link>
      </p>
    </div>
  );
}
