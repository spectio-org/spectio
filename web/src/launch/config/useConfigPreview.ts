import { useEffect, useState } from "react";
import { ApiError, type ConfigPreview, type ConfigPreviewBody, previewConfig } from "../../api";

// Config layers at Launch: what the engine will use for this pipeline, compute and text, asked of
// `POST /launch:config-preview` each time one of them changes. A server without the route (404)
// turns the feature off for this form: the Where step stays as it was before config layers.

/** unknown: not answered yet; off: the server has no config layers; on: it has. */
export type ConfigMode = "unknown" | "off" | "on";

export interface ConfigState {
  mode: ConfigMode;
  preview: ConfigPreview | null;
  loading: boolean;
  /** A failed preview other than a 404, in words. */
  error: string | null;
  /** This run's own text, as saved: sent with the preview and with Launch. */
  text: string;
  setText: (text: string) => void;
  refresh: () => void;
}

/** The request, or null while the form lacks its pipeline, engine or execution profile. */
export type PreviewAsk = Omit<ConfigPreviewBody, "config_text" | "run_settings"> | null;

export function useConfigPreview(ask: PreviewAsk, active: boolean): ConfigState {
  const [mode, setMode] = useState<ConfigMode>("unknown");
  const [preview, setPreview] = useState<ConfigPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [again, setAgain] = useState(0);
  const key = ask && active && mode !== "off" ? JSON.stringify({ ...ask, text }) : null;
  useEffect(() => {
    if (!ask || key === null) return;
    const controller = new AbortController();
    setLoading(true);
    previewConfig({ ...ask, run_settings: null, config_text: text.trim() ? text : null }, controller.signal).then(
      (found) => {
        setMode("on");
        setPreview(found);
        setError(null);
        setLoading(false);
      },
      (failed) => {
        if (controller.signal.aborted) return;
        setLoading(false);
        if (failed instanceof ApiError && failed.status === 404) return setMode("off");
        setMode("on");
        setError((failed as Error).message);
      },
    );
    return () => (controller.abort(), setLoading(false));
  }, [key, again]);
  return { mode, preview, loading, error, text, setText, refresh: () => setAgain((n) => n + 1) };
}
