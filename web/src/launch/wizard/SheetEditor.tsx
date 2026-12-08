import { Button, Modal, Textarea } from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { listPath } from "../../api";
import type { SheetColumn } from "../../catalog/pipelineData";
import { Icon } from "../../icons";
import { usePhone } from "../../shell/layout";
import { PathPicker, pathProblem } from "./PathPicker";
import { type Pair, type SheetRow, folderFiles, folderHint, parseCsv, rowsFromCsv, rowsFromPairs, sheetErrors, toCsv } from "./sheet";

// "Edit as a table" (next-wave T4; board Proposal-LaunchInputs-J): a samplesheet parameter's rows in
// the columns of its schema. An enum is a select, a required column starred, a pattern checked as
// the cell changes and named under it. Add a row, remove one, paste CSV (a header maps by name), or
// fill from a folder: Browse, then one row per file of the sheet's file columns (a FASTQ pair when
// two of them take FASTQ names). "Use this sheet" hands the CSV back; the
// launch writes it into the run's launch directory as samplesheet.csv.

const emptyRow = (columns: SheetColumn[]): SheetRow => columns.map(() => "");

export function SheetEditor({
  name,
  columns,
  initial,
  opened,
  onClose,
  onUse,
  fillFirst = false,
}: {
  /** The parameter's name. */
  name: string;
  columns: SheetColumn[];
  /** The CSV used before, to edit again; null: one empty row. */
  initial: string | null;
  opened: boolean;
  onClose: () => void;
  onUse: (csv: string) => void;
  /** Opened from "From a folder" (inputs K): the folder picker opens at once. */
  fillFirst?: boolean;
}) {
  const phone = usePhone();
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [proposal, setProposal] = useState<{ folder: string; pairs: Pair[] } | null>(null);
  const fillButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!opened) return;
    const found = initial ? rowsFromCsv(columns, initial).rows : [];
    setRows(found.length ? found : [emptyRow(columns)]);
    setPasting(false);
    setProposal(null);
    setNote(null);
    if (fillFirst) setBrowsing(true);
  }, [opened, initial, columns, fillFirst]);

  const errors = useMemo(() => sheetErrors(columns, rows), [columns, rows]);
  const filled = rows.filter((r) => r.some((v) => v.trim())).length;

  const setCell = (r: number, c: number, value: string) => setRows((old) => old.map((row, i) => (i === r ? row.map((v, j) => (j === c ? value : v)) : row)));

  function usePasted() {
    const found = rowsFromCsv(columns, pasted);
    if (!found.rows.length) return setNote("Nothing to read in the pasted text.");
    setRows((old) => [...old.filter((r) => r.some((v) => v.trim())), ...found.rows]);
    setNote(`${found.rows.length} rows added${found.unknown.length ? `; columns not in the schema left out: ${found.unknown.join(", ")}` : ""}.`);
    setPasting(false);
    setPasted("");
  }

  function fillFrom(folder: string) {
    setNote(null);
    listPath(folder)
      .then((l) => {
        const pairs = folderFiles(columns, l.entries.filter((e) => e.type === "file").map((e) => e.name));
        if (!pairs.length) setNote(`No file in ${l.path} fits the sheet's file columns (${folderHint(columns) || "none declared"}).`);
        else setProposal({ folder: l.path, pairs });
      })
      .catch((e: unknown) => setNote(pathProblem(e)));
  }

  function addProposal(replace: boolean) {
    if (!proposal) return;
    const added = rowsFromPairs(columns, proposal.folder, proposal.pairs);
    setRows((old) => (replace ? added : [...old.filter((r) => r.some((v) => v.trim())), ...added]));
    setProposal(null);
  }

  return (
    <>
      <Modal.Root opened={opened} onClose={onClose} size="90rem" centered fullScreen={phone}>
        <Modal.Overlay />
        <Modal.Content className="launch-sheet-editor">
          <Modal.Header>
            <Modal.Title className="sp-sheet-title">
              {`${name} · samplesheet`} <span className="sp-muted launch-sheet-count">{`${filled} ${filled === 1 ? "row" : "rows"}${errors.size ? ` · ${errors.size} to fix` : ""}`}</span>
            </Modal.Title>
            <Modal.CloseButton aria-label="Close" />
          </Modal.Header>
          <Modal.Body>
            <div className="launch-sheet-tools" role="group" aria-label="Samplesheet tools">
              <Button variant="default" size="xs" leftSection={<Icon name="plus" size="button" />} onClick={() => setRows((old) => [...old, emptyRow(columns)])}>
                Add a row
              </Button>
              <Button variant="default" size="xs" aria-expanded={pasting} onClick={() => setPasting((v) => !v)}>
                Paste CSV
              </Button>
              <Button ref={fillButton} variant="light" size="xs" leftSection={<Icon name="folder" size="button" />} aria-haspopup="dialog" onClick={() => setBrowsing(true)}>
                Fill from a folder
              </Button>
            </div>
            {pasting && (
              <div className="launch-sheet-paste">
                <Textarea label="CSV or TSV, with a header row to map the columns by name" autosize minRows={3} maxRows={10} value={pasted} onChange={(e) => setPasted(e.currentTarget.value)} spellCheck={false} />
                <Button size="xs" disabled={!parseCsv(pasted).length} onClick={usePasted}>
                  Add these rows
                </Button>
              </div>
            )}
            {note && (
              <p className="launch-sheet-note" role="status">
                {note}
              </p>
            )}
            {proposal && (
              <section className="launch-sheet-fill" aria-label="Fill from a folder">
                <h3>{`${proposal.folder}: ${proposal.pairs.length} ${proposal.pairs.length === 1 ? "row" : "rows"} found`}</h3>
                <ul>
                  {proposal.pairs.slice(0, 4).map((p) => (
                    <li key={p.sample} className="sp-mono">
                      {`${p.sample} · ${p.r1}${p.r2 ? ` + ${p.r2}` : ""}`}
                    </li>
                  ))}
                  {proposal.pairs.length > 4 && <li>{`… ${proposal.pairs.length - 4} more`}</li>}
                </ul>
                <div className="launch-sheet-tools">
                  <Button size="xs" variant="light" onClick={() => addProposal(false)}>{`Add ${proposal.pairs.length} rows`}</Button>
                  <Button size="xs" variant="default" onClick={() => addProposal(true)}>
                    Replace the rows
                  </Button>
                  <Button size="xs" variant="default" onClick={() => setProposal(null)}>
                    Cancel
                  </Button>
                </div>
              </section>
            )}
            <div className="launch-sheet-scroll">
              <table className="launch-sheet-grid" aria-label={`Rows of ${name}`}>
                <thead>
                  <tr>
                    <th>
                      <span className="sp-sr">Row</span>
                    </th>
                    {columns.map((c) => (
                      <th key={c.name} scope="col">
                        {c.name}
                        {c.required && (
                          <>
                            <span className="launch-sheet-req" aria-hidden="true">
                              {" *"}
                            </span>
                            <span className="sp-sr">{" (required) "}</span>
                          </>
                        )}
                        <span className="launch-sheet-type">{c.options ? `one of ${c.options.length}` : (c.pattern ?? c.type)}</span>
                      </th>
                    ))}
                    <th>
                      <span className="sp-sr">Remove</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, r) => (
                    <tr key={r}>
                      <td className="launch-sheet-n">{r + 1}</td>
                      {columns.map((c, i) => {
                        const error = errors.get(`${r}:${i}`);
                        const label = `${c.name}, row ${r + 1}`;
                        const errorId = `sheet-${name}-${r}-${i}-error`;
                        return (
                          <td key={c.name}>
                            {c.options ? (
                              <select className="launch-sheet-cell" aria-label={label} aria-invalid={!!error || undefined} aria-describedby={error ? errorId : undefined} value={row[i] ?? ""} onChange={(e) => setCell(r, i, e.currentTarget.value)}>
                                <option value="">{c.required ? "(choose)" : "(none)"}</option>
                                {c.options.map((o) => (
                                  <option key={o} value={o}>
                                    {o}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                className="launch-sheet-cell"
                                aria-label={label}
                                aria-invalid={!!error || undefined}
                                aria-describedby={error ? errorId : undefined}
                                value={row[i] ?? ""}
                                onChange={(e) => setCell(r, i, e.currentTarget.value)}
                                spellCheck={false}
                                autoComplete="off"
                              />
                            )}
                            {error && (
                              <span id={errorId} className="launch-sheet-error">
                                {error}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td>
                        <button type="button" className="launch-sheet-remove" aria-label={`Remove row ${r + 1}`} onClick={() => setRows((old) => (old.length > 1 ? old.filter((_, j) => j !== r) : [emptyRow(columns)]))}>
                          <Icon name="cross" size="button" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="launch-sheet-foot">
              <p className="sp-muted">
                <b>* required.</b> Patterns are checked as you type. On Launch the sheet is written as <span className="sp-mono">samplesheet.csv</span> in the run's launch directory, and <span className="sp-mono">{name}</span> points at it.
              </p>
              <Button variant="default" onClick={onClose}>
                Cancel
              </Button>
              <Button disabled={errors.size > 0 || filled === 0} onClick={() => onUse(toCsv(columns, rows))}>
                Use this sheet
              </Button>
            </div>
          </Modal.Body>
        </Modal.Content>
      </Modal.Root>
      <PathPicker
        opened={browsing}
        onClose={() => {
          setBrowsing(false);
          fillButton.current?.focus();
        }}
        onPick={fillFrom}
        start=""
        kind="dir"
        title="Choose the folder of the files"
        hint={folderHint(columns)}
      />
    </>
  );
}
