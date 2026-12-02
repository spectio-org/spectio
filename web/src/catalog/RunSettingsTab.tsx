import { Button, Table, TextInput } from "@mantine/core";
import { useState } from "react";
import { ConfirmModal } from "../admin/ConfirmModal";
import { type CatalogItem, type Compute, type Engine, MAX_VARIANTS, type RunVariant, getRunSettings, listComputes, putRunSettings } from "../api";
import { executorOf } from "../compute/Cards";
import { LevelLine, LintBar, ProblemWords, type SaveProblem, STALE, engineName, saveProblem, useLintFormat, useStored } from "../compute/layerKit";
import { label as labelOf } from "../environments/fields";
import { Icon } from "../icons";
import { CodeEditor } from "../launch/config/CodeEditor";
import { EmptyState, ErrorPanel, SkeletonRows } from "../shell/States";
import { RowActions, SectionCard, Tag } from "../shell/ui";

// Pipeline › Run settings (api §5.14 layer 2, board Proposal-ConfigLayers frame e): per compute, up to
// five named texts a launcher picks from, one of them the default. Each section reads and writes its
// own `GET`/`PUT /catalog/{entry}/run-settings?compute=`, whole, over If-Match.

const NAME = /^[a-z][a-z0-9-]{0,31}$/;

export function RunSettingsTab({ item }: { item: CatalogItem }) {
  const { stored, reload } = useStored((signal) => listComputes(signal), "computes");
  return (
    <>
      <LevelLine level="Pipeline">level: overrides the cluster's Engine settings for this pipeline.</LevelLine>
      {stored.state === "loading" ? (
        <SkeletonRows rows={2} height={96} label="Loading the computes…" />
      ) : stored.state === "failed" ? (
        <ErrorPanel onRetry={reload}>{`The computes could not be read. ${stored.text}`}</ErrorPanel>
      ) : stored.data.items.length === 0 ? (
        <EmptyState icon="server">No compute yet: run settings belong to a pipeline on one compute.</EmptyState>
      ) : (
        stored.data.items.map((c) => <ComputeVariants key={c.name} entry={item.name} engine={item.engine} compute={c} />)
      )}
    </>
  );
}

type Editing = { index: number | null; draft: RunVariant };

/** The entry's variants on one compute: the table, the editor of one, Add variant up to five. Open
 * at first only when something is set there, or the read failed. */
function ComputeVariants({ entry, engine, compute }: { entry: string; engine: Engine; compute: Compute }) {
  const { stored, reload, set } = useStored((signal) => getRunSettings(entry, compute.name, signal), `${entry}/${compute.name}`);
  const [open, setOpen] = useState<boolean | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<RunVariant | null>(null);
  const [problem, setProblem] = useState<SaveProblem | null>(null);
  const [said, setSaid] = useState("");
  const where = labelOf(compute);
  const base = `rs-${compute.name}`;
  const data = stored.state === "ok" ? stored.data : null;
  const variants = data?.variants ?? [];
  const nothing = variants.length === 1 && !variants[0].text && !variants[0].label;
  const full = variants.length >= MAX_VARIANTS;
  const fullId = `${base}-full`;
  const again = () => (setProblem(null), setEditing(null), reload());

  /** Writes the whole list; the answer replaces the one read. */
  const write = (next: RunVariant[], say: string) =>
    putRunSettings(entry, compute.name, next, data!.etag).then((d) => (set(d), setProblem(null), setEditing(null), setSaid(say)));
  const act = (next: RunVariant[], say: string) => void write(next, say).catch((e) => setProblem(saveProblem(e)));
  const startNew = (draft: RunVariant) => (setOpen(true), setProblem(null), setEditing({ index: null, draft }));
  const copyName = (name: string) => {
    for (let n = 1; ; n++) {
      const tail = n === 1 ? "-copy" : `-copy-${n}`;
      const candidate = name.slice(0, 32 - tail.length) + tail;
      if (!variants.some((v) => v.name === candidate)) return candidate;
    }
  };

  const description =
    stored.state !== "ok" ? "Run settings on this compute" : nothing ? "Nothing set: runs use the cluster's Engine settings" : `${variants.length === 1 ? "1 variant" : `${variants.length} variants`}, default: ${variants.find((v) => v.default)?.name ?? "none"}`;
  const add = (
    <div className="sp-rs-add">
      {full && (
        <span id={fullId} className="sp-env-hint">
          {`At most ${MAX_VARIANTS} variants: delete one to add another`}
        </span>
      )}
      <Button
        variant="default"
        leftSection={<Icon name="plus" />}
        aria-label={`Add variant on ${where}`}
        aria-disabled={full || undefined}
        data-disabled={full || undefined}
        aria-describedby={full ? fullId : undefined}
        onClick={full || !data ? undefined : () => startNew({ name: "", label: null, text: "", default: false })}
      >
        Add variant
      </Button>
    </div>
  );

  return (
    <SectionCard
      id={base}
      title={where}
      icon={executorOf(compute.executor).icon}
      section="catalog"
      description={description}
      actions={data && add}
      collapsible
      open={open ?? (stored.state === "failed" || (!!data && !nothing))}
      onOpenChange={setOpen}
      error={problem && (problem.text || problem.stale) ? <ProblemWords problem={problem} onReload={again} /> : null}
    >
      <p role="status" className="sp-sr">
        {said}
      </p>
      {stored.state === "loading" ? (
        <SkeletonRows rows={2} label={`Loading the run settings on ${where}…`} />
      ) : stored.state === "failed" ? (
        <ErrorPanel onRetry={reload}>{`The run settings on ${where} could not be read. ${stored.text}`}</ErrorPanel>
      ) : (
        <>
          {nothing && !editing ? (
            <EmptyState icon="layers" action={<Button variant="light" onClick={() => setEditing({ index: 0, draft: variants[0] })}>Write the default</Button>}>
              {`No run settings on ${where} yet: this pipeline's runs there use the cluster's Engine settings.`}
            </EmptyState>
          ) : (
            <div className="sp-atable-frame">
              <Table verticalSpacing="sm">
                <Table.Caption className="sp-sr">{`Run settings variants on ${where}`}</Table.Caption>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Name</Table.Th>
                    <Table.Th>Label</Table.Th>
                    <Table.Th>Default</Table.Th>
                    <Table.Th className="sp-atable-actions" aria-label="Actions" />
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {variants.map((v, i) => (
                    <Table.Tr key={v.name} data-active={editing?.index === i || undefined}>
                      <Table.Th scope="row">
                        <span className="sp-mono sp-rs-name">{v.name}</span>
                      </Table.Th>
                      <Table.Td>{v.label ?? <span className="sp-env-hint">No label</span>}</Table.Td>
                      <Table.Td>
                        {v.default ? (
                          <Tag tone="brand" icon="check">
                            Default
                          </Tag>
                        ) : (
                          <span className="sp-env-hint">—</span>
                        )}
                      </Table.Td>
                      <Table.Td className="sp-atable-actions">
                        <RowActions
                          name={`variant ${v.name} on ${where}`}
                          edit={{ label: "Edit", icon: "pencil", onClick: () => (setProblem(null), setEditing({ index: i, draft: v })) }}
                          menu={[
                            { label: "Duplicate", icon: "copy", waitsFor: full ? fullId : undefined, onClick: () => startNew({ ...v, name: copyName(v.name), label: v.label && `${v.label} (copy)`.slice(0, 80), default: false }) },
                            ...(v.default
                              ? []
                              : [
                                  { label: "Make default", icon: "check" as const, onClick: () => act(variants.map((o) => ({ ...o, default: o.name === v.name })), `${v.name} is the default on ${where}`) },
                                  { label: "Delete", icon: "trash" as const, destructive: true, onClick: () => setDeleting(v) },
                                ]),
                          ]}
                        />
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </div>
          )}
          {editing && data && (
            <VariantEditor
              key={`${editing.index ?? "new"}-${data.etag}`}
              engine={engine}
              where={where}
              editing={editing}
              variants={variants}
              fields={problem?.fields ?? {}}
              onCancel={() => (setEditing(null), setProblem(null))}
              onSave={(next, index) =>
                write(next, `Saved ${next[index].name} on ${where}`).catch((e) => {
                  const own = `variants.${index}.`;
                  const p = saveProblem(e, (f) => f.startsWith(own));
                  setProblem({ ...p, fields: Object.fromEntries(Object.entries(p.fields).map(([k, m]) => [k.slice(own.length).split(".")[0], m])) });
                })
              }
            />
          )}
        </>
      )}
      <ConfirmModal
        title={`Delete ${deleting?.name ?? ""}?`}
        confirm="Delete"
        opened={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() =>
          write(
            variants.filter((v) => v.name !== deleting?.name),
            `Deleted ${deleting?.name} on ${where}`,
          ).catch((e) => {
            throw new Error(saveProblem(e).stale ? STALE : (e as Error).message);
          })
        }
      >
        {`Launches on ${where} can no longer pick it; runs that used it keep their own copy.`}
      </ConfirmModal>
    </SectionCard>
  );
}

/** One variant's name, label and text; Save writes the whole list with it. */
function VariantEditor({
  engine,
  where,
  editing,
  variants,
  fields,
  onCancel,
  onSave,
}: {
  engine: Engine;
  where: string;
  editing: Editing;
  variants: RunVariant[];
  /** The server's words on this variant, by its field: name, label, text. */
  fields: Record<string, string>;
  onCancel: () => void;
  onSave: (next: RunVariant[], index: number) => Promise<unknown>;
}) {
  const [name, setName] = useState(editing.draft.name);
  const [label, setLabel] = useState(editing.draft.label ?? "");
  const [text, setText] = useState(editing.draft.text);
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const lint = useLintFormat(engine, text, setText);
  const others = variants.filter((_, i) => i !== editing.index);
  const nameError = !name ? (tried ? "Give the variant a name" : null) : !NAME.test(name) ? "Lowercase letters, digits and -, starting with a letter, at most 32" : others.some((v) => v.name === name) ? `${name} is already a variant here` : null;
  const index = editing.index ?? variants.length;
  const heading = editing.index === null ? `New variant on ${where}` : `Edit ${editing.draft.name} on ${where}`;

  const save = () => {
    setTried(true);
    if (!name || nameError) return;
    const variant: RunVariant = { name, label: label.trim() || null, text, default: editing.draft.default };
    const next = editing.index === null ? [...variants, variant] : variants.map((v, i) => (i === editing.index ? variant : v));
    setSending(true);
    void onSave(next, index).finally(() => setSending(false));
  };

  return (
    <form className="sp-rs-editor" aria-label={heading} onSubmit={(e) => (e.preventDefault(), save())} noValidate>
      <h4 className="sp-rs-editor-title">{heading}</h4>
      <div className="sp-rs-fields">
        <TextInput label="Name" description="What a launcher picks" inputWrapperOrder={["label", "input", "description", "error"]} value={name} onChange={(e) => setName(e.currentTarget.value)} error={nameError ?? fields.name} data-autofocus />
        <TextInput label="Label" description="Optional, shown beside the name" inputWrapperOrder={["label", "input", "description", "error"]} value={label} onChange={(e) => setLabel(e.currentTarget.value)} error={fields.label} />
      </div>
      <CodeEditor id={`rs-text-${where}`} engine={engine} value={text} onChange={setText} label={`Run settings ${name || "new variant"} on ${where}, ${engineName(engine)}`} diagnostics={lint.diagnostics} />
      {fields.text && <p className="sp-alert">{fields.text}</p>}
      <LintBar diagnostics={lint.diagnostics} onFormat={() => void lint.format()} canFormat={!!text.trim()} />
      {lint.formatError && <p className="sp-alert">{lint.formatError}</p>}
      <div className="sp-form-bar">
        <p className="sp-env-hint">Applies to the next runs of this pipeline on this compute.</p>
        <div className="sp-actions">
          <Button variant="default" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" variant="filled" leftSection={<Icon name="check" />} loading={sending}>
            Save variant
          </Button>
        </div>
      </div>
    </form>
  );
}
