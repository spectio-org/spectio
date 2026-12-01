import "./revisions.css";
import { Combobox, Loader, TextInput, type TextInputProps, useCombobox } from "@mantine/core";
import { type Ref, useState } from "react";
import type { Revisions } from "../api";
import { RevisionRow } from "./RevisionRow";
import { listable, useRevisions } from "./useRevisions";

/** Rows shown per section in a list; a dropdown shows fewer until what is typed narrows them, so its
 * Branches are not far below the tags. */
export const SHOWN = 40;
const SHOWN_UNSEARCHED = 5;

export interface RevisionPickerProps extends Pick<TextInputProps, "label" | "description" | "error" | "withAsterisk" | "required" | "style" | "className" | "id" | "inputWrapperOrder" | "spellCheck" | "autoComplete" | "placeholder"> {
  /** The pipeline's location: the repository whose tags and branches are offered. */
  location: string;
  value: string;
  onChange: (revision: string) => void;
  /** Revisions the Launchpad knows, offered when the repository cannot be listed. */
  known?: string[];
  inputRef?: Ref<HTMLInputElement>;
}

const matches = (name: string, search: string) => name.toLowerCase().includes(search.toLowerCase());

/** The revision field of a Git pipeline: a text field, so a commit can be typed, over a dropdown of the
 * repository's real tags (newest first, "latest" on the newest) and branches (the default marked).
 * What is typed narrows the lists once the typing starts. The dropdown reads the repository when it opens;
 * if that fails it says why and the field stays editable. */
export function RevisionPicker({ location, value, onChange, known = [], inputRef, ...field }: RevisionPickerProps) {
  const [typed, setTyped] = useState(false);
  const combobox = useCombobox({ onDropdownClose: () => (combobox.resetSelectedOption(), setTyped(false)) });
  const canList = listable(location);
  const revisions = useRevisions(location, canList && combobox.dropdownOpened);
  const search = typed ? value.trim() : "";
  const shown = search ? SHOWN : SHOWN_UNSEARCHED;

  const data: Revisions | null = revisions.status === "ready" ? revisions.data : null;
  const tags = (data?.tags ?? []).filter((t) => matches(t.name, search));
  const branches = (data?.branches ?? []).filter((b) => matches(b.name, search));
  const fallback = revisions.status === "error" ? known.filter((k) => matches(k, search)) : [];
  const exact = [...(data?.tags ?? []), ...(data?.branches ?? [])].some((r) => r.name === search) || fallback.includes(search);

  const pick = (option: string) => {
    if (option.startsWith("tag:") || option.startsWith("branch:") || option.startsWith("known:")) onChange(option.slice(option.indexOf(":") + 1));
    combobox.closeDropdown();
  };
  const note = (text: string, role: "status" | "alert") => (
    <div className="sp-rev-note" role={role}>
      {role === "status" && <Loader size="xs" />}
      {text}
    </div>
  );

  return (
    <Combobox store={combobox} onOptionSubmit={pick} withinPortal position="bottom-start" disabled={!canList}>
      <Combobox.Target>
        <TextInput
          {...field}
          ref={inputRef}
          value={value}
          onChange={(e) => {
            onChange(e.currentTarget.value);
            setTyped(true);
            combobox.openDropdown();
            combobox.resetSelectedOption();
          }}
          onFocus={() => canList && combobox.openDropdown()}
          onClick={() => canList && combobox.openDropdown()}
          onBlur={() => combobox.closeDropdown()}
          rightSection={revisions.status === "loading" ? <Loader size="xs" /> : canList ? <Combobox.Chevron /> : undefined}
          rightSectionPointerEvents="none"
        />
      </Combobox.Target>
      <Combobox.Dropdown className="sp-rev-dropdown">
        {revisions.status === "loading" && note("Listing the revisions…", "status")}
        {revisions.status === "error" && note(`Could not list the revisions: ${revisions.reason}`, "alert")}
        <Combobox.Options className="sp-rev-options" aria-label="Tags and branches">
          {tags.length > 0 && (
            <Combobox.Group label="Tags">
              {tags.slice(0, shown).map((t) => (
                <Combobox.Option key={`tag:${t.name}`} value={`tag:${t.name}`} active={value === t.name}>
                  <RevisionRow kind="tag" {...t} latest={t.name === data?.tags[0]?.name} />
                </Combobox.Option>
              ))}
            </Combobox.Group>
          )}
          {branches.length > 0 && (
            <Combobox.Group label="Branches">
              {branches.slice(0, shown).map((b) => (
                <Combobox.Option key={`branch:${b.name}`} value={`branch:${b.name}`} active={value === b.name}>
                  <RevisionRow kind="branch" {...b} isDefault={b.name === data?.default_branch} />
                </Combobox.Option>
              ))}
            </Combobox.Group>
          )}
          {fallback.length > 0 && (
            <Combobox.Group label="In your Launchpad">
              {fallback.map((k) => (
                <Combobox.Option key={`known:${k}`} value={`known:${k}`} active={value === k}>
                  <span className="sp-mono">{k}</span>
                </Combobox.Option>
              ))}
            </Combobox.Group>
          )}
          {search !== "" && !exact && revisions.status !== "loading" && (
            <Combobox.Option value={`free:${search}`}>
              <span className="sp-rev-free">
                Use <span className="sp-mono">{search}</span> as typed (a commit, for one)
              </span>
            </Combobox.Option>
          )}
        </Combobox.Options>
        {data && tags.length > shown && <div className="sp-rev-note sp-muted">{`Showing ${shown} of ${tags.length} tags: type to narrow them.`}</div>}
        {data && search !== "" && tags.length + branches.length === 0 && <div className="sp-rev-note sp-muted">No tag or branch matches.</div>}
      </Combobox.Dropdown>
    </Combobox>
  );
}
