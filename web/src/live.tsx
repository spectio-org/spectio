// Live refresh (P1 Task 20; api §8.3): one EventSource per browser tab on GET /events/stream,
// shared by every screen. A screen subscribes with `useFrames` and refetches what it shows; the
// stream's frames only say which run changed. `LiveStatus` says "live, updated N s ago" from the
// age of the last frame, or "Reconnecting…" while the EventSource reconnects (ui-spec §11).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

export const STREAM = "/api/v1/events/stream";
const RETRY_MS = 5000; // after a refusal (429) the browser does not retry by itself

export interface Frame {
  run_id: string;
}
type Status = "connecting" | "live" | "reconnecting";
type Listener = (frame: Frame | null, seq: number) => void; // null: (re)connected, so refetch everything

let source: EventSource | null = null;
let state: { status: Status; at: number } = { status: "connecting", at: Date.now() };
const listeners = new Set<Listener>();
const watchers = new Set<() => void>();
let seq = 0;
/** A number above every one handed out so far: a frame's, or a read that must reach the server (`shared`). */
export const nextSeq = () => ++seq;

function set(status: Status, at = state.at) {
  if (status === state.status && at === state.at) return;
  state = { status, at };
  watchers.forEach((w) => w());
}

function open() {
  if (source || typeof EventSource === "undefined") return;
  const es = new EventSource(STREAM);
  source = es;
  es.onopen = () => {
    set("live", Date.now());
    listeners.forEach((l) => l(null, 0));
  };
  es.onerror = () => {
    set("reconnecting");
    if (es.readyState === EventSource.CLOSED) {
      es.close();
      source = null;
      setTimeout(open, RETRY_MS);
    }
  };
  es.addEventListener("spectio.run.delta", (event) => {
    let frame: Frame;
    try {
      frame = JSON.parse((event as MessageEvent<string>).data);
    } catch {
      return;
    }
    if (typeof frame?.run_id !== "string") return;
    set("live", Date.now());
    const at = nextSeq();
    listeners.forEach((l) => l(frame, at));
  });
}

/** For tests: forget the stream, so the next subscriber opens a new one. */
export function resetLive() {
  source?.close();
  source = null;
  state = { status: "connecting", at: Date.now() };
  listeners.clear();
}

/** Calls `refetch` after each frame (for `runId` only, when given) and on each (re)connection,
 * at most once a second; it is told the number of the latest frame, 0 when only the stream
 * connected, which a page that has just read can skip. `enabled` false: stops listening (a
 * terminal run). */
export function useFrames(refetch: (frame: number) => void, runId?: string, enabled = true) {
  const latest = useRef(refetch);
  latest.current = refetch;
  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let last = 0;
    let framed = 0;
    const fire = () => {
      timer = null;
      last = Date.now();
      const frame = framed;
      framed = 0;
      latest.current(frame);
    };
    const listener: Listener = (frame, at) => {
      if (frame && runId && frame.run_id !== runId) return;
      framed = Math.max(framed, at);
      if (timer) return;
      timer = setTimeout(fire, Math.max(0, 1000 - (Date.now() - last)));
    };
    listeners.add(listener);
    open();
    return () => {
      listeners.delete(listener);
      if (timer) clearTimeout(timer);
    };
  }, [runId, enabled]);
}

function useLive() {
  return useSyncExternalStore(
    (watch) => {
      watchers.add(watch);
      return () => watchers.delete(watch);
    },
    () => state,
  );
}

/** The stream's status, for the shell's server status (FU-P3-79): opens the stream if no screen
 * has, so the shell follows it on every page. */
export function useLiveStatus(): Status {
  useEffect(() => open(), []);
  return useLive().status;
}

/** "live, updated 4 s ago" or "Reconnecting…", with a word and never colour alone. */
export function LiveStatus() {
  const { status, at } = useLive();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (status === "reconnecting") return <span className="sp-live" data-live="reconnecting">Reconnecting…</span>;
  if (status === "connecting") return <span className="sp-live">connecting…</span>;
  const age = Math.max(0, Math.round((now - at) / 1000));
  return (
    <span className="sp-live" data-live="live">
      live, updated {age} s ago
    </span>
  );
}
