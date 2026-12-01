import { ActionIcon, SegmentedControl, UnstyledButton } from "@mantine/core";
import { Link, useNavigate } from "@tanstack/react-router";
import { type ReactNode, useMemo, useRef } from "react";
import type { Compute, ExecutionProfile } from "../api";
import { label } from "../environments/fields";
import { Icon, type IconName } from "../icons";
import { EngineMark } from "../shell/EngineMark";
import { AdminTable, type AdminTableColumn } from "../shell/table/AdminTable";
import { Tag } from "../shell/ui";
import { ComputeChip, ComputeState, Fact, SOFTWARE, executorOf, figures, gpuOf, plural } from "./Cards";
import { withSearch } from "./search";
import { type Kind, duplicateWords, itemId, rowLabel } from "./Managed";

// The two tables of the Compute page (Thomas 2026-12-01: tables by default, designed as depictio's
// Projects page): computes and execution profiles. The first cell of a row is its link, so the
// row opens by keyboard too; the rest of the row is a mouse shortcut to the same link.

const COMPUTE_ROW = { tag: "", idPrefix: "c" } as const satisfies Pick<Kind<never>, "tag" | "idPrefix">;
const PROFILE_ROW = { tag: "profile ", idPrefix: "p" } as const satisfies Pick<Kind<never>, "tag" | "idPrefix">;

/** Table or Cards, for one section. */
export function ViewToggle({ name, cards, onChange }: { name: string; cards: boolean; onChange: (cards: boolean) => void }) {
  return (
    <SegmentedControl
      size="xs"
      radius="xl"
      aria-label={`Show ${name} as`}
      data={["Table", "Cards"]}
      value={cards ? "Cards" : "Table"}
      onChange={(v) => onChange(v === "Cards")}
    />
  );
}

/** An icon button for a row: a link (Edit, Duplicate) or a button (Delete); while the file cannot be
 * changed it is disabled and described by why. The label names the row. */
function RowIcon({ icon, label: name, why, describedBy, to, color, onClick }: { icon: IconName; label: string; why: string | null; describedBy: string; to?: string; color?: string; onClick?: () => void }) {
  const look = { variant: "subtle", color: color ?? "gray", size: "lg", "aria-label": name, title: name } as const;
  if (why) {
    return (
      <ActionIcon {...look} aria-disabled data-disabled aria-describedby={describedBy}>
        <Icon name={icon} />
      </ActionIcon>
    );
  }
  return to ? (
    <ActionIcon {...look} component={Link} to={to}>
      <Icon name={icon} />
    </ActionIcon>
  ) : (
    <ActionIcon {...look} onClick={onClick}>
      <Icon name={icon} />
    </ActionIcon>
  );
}

const Dash = () => (
  <>
    <span aria-hidden="true" className="sp-env-hint">—</span>
    <span className="sp-sr">not set</span>
  </>
);

/** A figure with its unit: `64 GiB`. */
const Figure = ({ value, unit }: { value: string; unit: string }) => (
  <span className="sp-num">
    <b>{value}</b>
    {unit && <small>{unit}</small>}
  </span>
);

// ---- computes

type ComputeCol = "name" | "executor" | "software" | "state" | "profiles";

export function ComputeTable({ computes, profileCount, selected, why, query, onQuery, toolbarExtra, onPick, onFilterProfiles, onDelete }: {
  computes: Compute[];
  /** Profiles on a compute, or null when the profiles could not be read. */
  profileCount: (name: string) => number | null;
  selected: string | null;
  why: string | null;
  query: string;
  onQuery: (q: string) => void;
  toolbarExtra: ReactNode;
  onPick: (c: Compute) => void;
  onFilterProfiles: (c: Compute) => void;
  onDelete: (c: Compute) => void;
}) {
  // the columns must be stable; what changes between renders is read through a ref
  const live = useRef({ selected, why, onPick, onFilterProfiles, onDelete, profileCount });
  live.current = { selected, why, onPick, onFilterProfiles, onDelete, profileCount };
  const columns = useMemo<AdminTableColumn<Compute, ComputeCol>[]>(
    () => [
      {
        key: "name",
        label: "Compute",
        alwaysVisible: true,
        sortValue: (c) => label(c).toLowerCase(),
        render: (c) => (
          <span className="sp-tcell">
            <ComputeChip compute={c} size="sm" />
            <span className="sp-tcell-text">
              <span className="sp-tcell-name">
                <Link
                  id={itemId(COMPUTE_ROW, c.name)}
                  to="/compute"
                  search={withSearch({ c: c.name })}
                  aria-current={live.current.selected === c.name ? "page" : undefined}
                  onClick={() => live.current.onPick(c)}
                >
                  {label(c)}
                </Link>
                {c.builtin && <Tag icon="lock">Built-in</Tag>}
              </span>
              {c.label && <span className="sp-mono sp-env-hint">{c.name}</span>}
            </span>
          </span>
        ),
      },
      { key: "executor", label: "Executor", sortValue: (c) => executorOf(c.executor).word, render: (c) => <Fact icon={executorOf(c.executor).icon}>{executorOf(c.executor).word}</Fact> },
      {
        key: "software",
        label: "Software",
        sortValue: (c) => c.software.join(" "),
        render: (c) =>
          c.software.length ? (
            <span className="sp-facts-row">
              {c.software.map((s) => (
                <Fact key={s} icon={SOFTWARE[s]?.icon ?? "box"}>{SOFTWARE[s]?.word ?? s}</Fact>
              ))}
            </span>
          ) : (
            <Dash />
          ),
      },
      {
        key: "state",
        label: "State",
        sortValue: (c) => (c.usable ? 0 : 1),
        render: (c) => (
          <span className="sp-state-cell" title={c.unusable_reason ?? undefined}>
            <ComputeState compute={c} />
            {!c.usable && c.unusable_reason && <span className="sp-state-why">{c.unusable_reason}</span>}
          </span>
        ),
      },
      {
        key: "profiles",
        label: "Profiles",
        align: "right",
        sortValue: (c) => live.current.profileCount(c.name),
        render: (c) => {
          const n = live.current.profileCount(c.name);
          if (n === null) return <Dash />;
          return n === 0 ? (
            <span className="sp-num sp-env-hint">0</span>
          ) : (
            <UnstyledButton className="sp-countlink" aria-label={`Show ${plural(n, "profile")} on ${c.name}`} onClick={() => live.current.onFilterProfiles(c)}>
              {n}
            </UnstyledButton>
          );
        },
      },
    ],
    [],
  );
  return (
    <AdminTable
      bare
      hideCount
      className="sp-ctable"
      label="Computes"
      rows={computes}
      rowKey={(c) => c.name}
      rowLabel={(c) => c.name}
      columns={columns}
      storageKey="spectio.compute.computes.columns.v1"
      defaultSort={{ key: "name" }}
      searchText={(c) => [c.name, c.label ?? "", executorOf(c.executor).word, ...c.software].join(" ")}
      searchPlaceholder="Search computes"
      emptyLabel="No compute yet"
      query={query}
      onQueryChange={onQuery}
      toolbarExtra={toolbarExtra}
      onRowClick={onPick}
      isActive={(c) => c.name === selected}
      rowActions={(c) => (
        <span className="sp-row-actions">
          {!c.builtin && <RowIcon icon="pencil" label={rowLabel(COMPUTE_ROW, "Edit", c.name)} why={why} describedBy="env-waits" to={`/compute/${encodeURIComponent(c.name)}`} />}
          <RowIcon icon="copy" label={rowLabel(COMPUTE_ROW, duplicateWords(c), c.name)} why={why} describedBy="env-waits" to={`/compute/new?from=${encodeURIComponent(c.name)}`} />
          {!c.builtin && <RowIcon icon="trash" color="failed" label={rowLabel(COMPUTE_ROW, "Delete", c.name)} why={why} describedBy="env-waits" onClick={() => onDelete(c)} />}
        </span>
      )}
    />
  );
}

// ---- profiles

type ProfileCol = "name" | "compute" | "cpus" | "mem" | "time" | "gpu" | "partition" | "engines" | "software";

const figureOf = (p: ExecutionProfile, key: string) => figures(p).find((f) => f.key === key);
const numeric = (key: string) => (p: ExecutionProfile) => {
  const f = figureOf(p, key);
  return f ? <Figure value={f.value} unit={f.unit} /> : <Dash />;
};

export function ProfileTable({ profiles, computes, defaultName, emptyLabel, why, query, onQuery, toolbarExtra, onFilterCompute, onDelete }: {
  profiles: ExecutionProfile[];
  computes: Compute[];
  defaultName: string | undefined;
  emptyLabel: string;
  why: string | null;
  query: string;
  onQuery: (q: string) => void;
  toolbarExtra: ReactNode;
  onFilterCompute: (name: string) => void;
  onDelete: (p: ExecutionProfile) => void;
}) {
  const navigate = useNavigate();
  const live = useRef({ computes, defaultName, onFilterCompute });
  live.current = { computes, defaultName, onFilterCompute };
  const columns = useMemo<AdminTableColumn<ExecutionProfile, ProfileCol>[]>(
    () => [
      {
        key: "name",
        label: "Profile",
        alwaysVisible: true,
        sortValue: (p) => label(p).toLowerCase(),
        render: (p) => (
          <span className="sp-tcell">
            <span className="sp-star" data-on={p.name === live.current.defaultName || undefined} title={p.name === live.current.defaultName ? "Default profile" : undefined}>
              {p.name === live.current.defaultName && (
                <>
                  <Icon name="star" />
                  <span className="sp-sr">Default profile: </span>
                </>
              )}
            </span>
            <span className="sp-tcell-text">
              <span className="sp-tcell-name">
                <Link id={itemId(PROFILE_ROW, p.name)} to="/compute/profiles/$name" params={{ name: p.name }}>{label(p)}</Link>
                {p.builtin && <Tag icon="lock">Built-in</Tag>}
              </span>
              {p.label && <span className="sp-mono sp-env-hint">{p.name}</span>}
            </span>
          </span>
        ),
      },
      {
        key: "compute",
        label: "Compute",
        sortValue: (p) => p.compute,
        render: (p) => {
          const c = live.current.computes.find((e) => e.name === p.compute);
          return (
            <UnstyledButton className="sp-chipbtn" aria-label={`Show only profiles on ${p.compute}`} onClick={() => live.current.onFilterCompute(p.compute)}>
              {c && <ComputeChip compute={c} size="sm" />}
              {c ? label(c) : p.compute}
            </UnstyledButton>
          );
        },
      },
      { key: "cpus", label: "CPUs", align: "right", sortValue: (p) => p.resources.cpus, render: numeric("cpus") },
      { key: "mem", label: "Memory", align: "right", sortValue: (p) => p.resources.mem_mib, render: numeric("mem") },
      { key: "time", label: "Time", align: "right", sortValue: (p) => p.resources.time_min, render: numeric("time") },
      {
        key: "gpu",
        label: "GPU",
        align: "right",
        sortValue: (p) => Number(gpuOf(p.resources.gres)?.count ?? 0) || null,
        render: (p) => {
          const g = gpuOf(p.resources.gres);
          return g ? <Figure value={g.count} unit={g.type ?? ""} /> : <Dash />;
        },
      },
      {
        key: "partition",
        label: "Partition",
        sortValue: (p) => p.resources.partition,
        render: (p) => (p.resources.partition ? <span className="sp-mono">{p.resources.partition}</span> : <Dash />),
      },
      {
        key: "engines",
        label: "Engine profiles",
        sortValue: (p) => p.engine_profiles.nextflow ?? p.engine_profiles.snakemake,
        render: (p) => {
          const { nextflow, snakemake } = p.engine_profiles;
          if (!nextflow && !snakemake) return <Dash />;
          return (
            <span className="sp-facts-row">
              {nextflow && (
                <span className="sp-fact">
                  <EngineMark engine="nextflow" size={16} />
                  <span className="sp-mono">{nextflow}</span>
                </span>
              )}
              {snakemake && (
                <span className="sp-fact">
                  <EngineMark engine="snakemake" size={16} />
                  <span className="sp-mono">{snakemake}</span>
                </span>
              )}
            </span>
          );
        },
      },
      {
        key: "software",
        label: "Software",
        defaultVisible: false,
        sortValue: (p) => p.software.join(" "),
        render: (p) =>
          p.software.length ? (
            <span className="sp-facts-row">
              {p.software.map((s) => (
                <Fact key={s} icon={SOFTWARE[s]?.icon ?? "box"}>{SOFTWARE[s]?.word ?? s}</Fact>
              ))}
            </span>
          ) : (
            <Dash />
          ),
      },
    ],
    [],
  );
  return (
    <AdminTable
      bare
      hideCount
      className="sp-ctable"
      label="Execution profiles"
      rows={profiles}
      rowKey={(p) => p.name}
      rowLabel={(p) => p.name}
      columns={columns}
      storageKey="spectio.compute.profiles.columns.v1"
      defaultSort={{ key: "name" }}
      searchText={(p) => [p.name, p.label ?? "", p.compute, p.resources.partition ?? "", ...p.software, p.engine_profiles.nextflow ?? "", p.engine_profiles.snakemake ?? ""].join(" ")}
      searchPlaceholder="Search profiles"
      emptyLabel={emptyLabel}
      query={query}
      onQueryChange={onQuery}
      toolbarExtra={toolbarExtra}
      onRowClick={(p) => navigate({ to: "/compute/profiles/$name", params: { name: p.name } })}
      rowActions={(p) => (
        <span className="sp-row-actions">
          {!p.builtin && <RowIcon icon="pencil" label={rowLabel(PROFILE_ROW, "Edit", p.name)} why={why} describedBy="env-waits-p" to={`/compute/profiles/${encodeURIComponent(p.name)}`} />}
          <RowIcon icon="copy" label={rowLabel(PROFILE_ROW, duplicateWords(p), p.name)} why={why} describedBy="env-waits-p" to={`/compute/profiles/new?from=${encodeURIComponent(p.name)}`} />
          {!p.builtin && <RowIcon icon="trash" color="failed" label={rowLabel(PROFILE_ROW, "Delete", p.name)} why={why} describedBy="env-waits-p" onClick={() => onDelete(p)} />}
        </span>
      )}
    />
  );
}
