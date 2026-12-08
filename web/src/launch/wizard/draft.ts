import type { Engine, OwnTest } from "../../api";
import type { Draft as Resources } from "../RunExtras";
import type { Row, Values } from "../schemaFields";
import type { Kind } from "./formModel";

// The launch in progress, kept in sessionStorage so that leaving the wizard (a link, a reload) and
// coming back in the same tab finds it again; closing the tab loses it (proposal §3.1 "Drafts").
// What is kept is what the user chose or typed; the pipeline is inspected again when it comes back.

export interface LaunchDraft {
  location: string;
  revision: string;
  engine: Engine | null;
  mainScript: string | null;
  picked: string | null;
  profileName: string | null;
  name: string;
  values: Values;
  rows: Row[];
  resources: Resources;
  configFile: string;
  /** A Snakemake pipeline's own test (api §5.6); absent from an older draft. */
  ownTest?: OwnTest;
  entryName: string | null;
  single: boolean;
  kind: Kind;
  version: string;
  rule: string;
}

export const DRAFT_KEY = "spectio-launch-draft";

export function readDraft(): LaunchDraft | null {
  try {
    const text = window.sessionStorage.getItem(DRAFT_KEY);
    const found = text ? (JSON.parse(text) as Partial<LaunchDraft>) : null;
    return found && typeof found.location === "string" && found.location !== "" ? (found as LaunchDraft) : null;
  } catch {
    return null; // storage blocked or not JSON: no draft
  }
}

/** `null` forgets the draft. */
export function writeDraft(draft: LaunchDraft | null) {
  try {
    if (draft) window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else window.sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // storage blocked: the draft lasts for this page only
  }
}
