import nextflow from "../assets/logos/logo-nextflow.png";
import nfcore from "../assets/logos/logo-nf-core.png";
import snakemake from "../assets/logos/logo-snakemake.png";
import multiqc from "../assets/logos/logo-multiqc.svg";
import multiqcDark from "../assets/logos/logo-multiqc-dark.svg";
import depictio from "../assets/logos/logo-depictio.png";
import labid from "../assets/logos/logo-labid.png";
import { Icon } from "../icons";

// The official marks (docs/assets/logos, byte copies here so Vite bundles them), 16–24 px on
// white and never recoloured (ui-spec §4.3, §9). A pipeline shows the nf-core mark when its
// manifest name, as the API serves it, starts with "nf-core/", and its engine's mark otherwise
// (inbox #91, option (b), Thomas 2026-10-31). The engine's own places (the Engine fact, the
// engine buttons) always show the engine's mark.

type Mark = { src: string; name: string };
const MARKS: Record<string, Mark> = {
  nextflow: { src: nextflow, name: "Nextflow" },
  snakemake: { src: snakemake, name: "Snakemake" },
};
const NF_CORE: Mark = { src: nfcore, name: "nf-core" };

/** The pipeline's mark: nf-core for a name starting "nf-core/", else the engine's; null for an
 * unknown engine. */
export function markFor(engine: string | null, name: string | null): Mark | null {
  if (name?.startsWith("nf-core/")) return NF_CORE;
  return (engine && Object.hasOwn(MARKS, engine) && MARKS[engine]) || null;
}

function MarkImage({ mark, size, named }: { mark: Mark | null; size: number; named: boolean }) {
  if (!mark) return null;
  return <img className="sp-engine-mark" src={mark.src} width={size} height={size} alt={named ? "" : mark.name} />;
}

/** The engine's mark; nothing for an unknown engine. `named`: the engine's name is already
 * written beside it, so the image is decorative (`alt=""`). */
export function EngineMark({ engine, size = 20, named = false }: { engine: string | null; size?: number; named?: boolean }) {
  return <MarkImage mark={markFor(engine, null)} size={size} named={named} />;
}

/** The pipeline's mark (`markFor`); its alt text is the mark's name. */
export function PipelineMark({ engine, name, size = 20 }: { engine: string | null; name: string | null; size?: number }) {
  return <MarkImage mark={markFor(engine, name)} size={size} named={false} />;
}

// The tools whose reports a run writes (the Results cards, the report viewer, the pipeline's
// outputs). MultiQC's marks come unchanged from its official logo repository, github.com/MultiQC/logo
// (see multiqc.info/logos/), at commit 6457c08107914e59166c77a3ac8a92dbb2855a3d:
// logo-multiqc.svg is logos/multiqc_icon_dark.svg (the black monochrome icon), for the light theme;
// logo-multiqc-dark.svg is logos/multiqc_icon_white.svg (its monochrome variant for a dark
// background), for the dark theme. No formal licence: its README lets anyone use the logo in work
// related to the use of MultiQC, linking back to https://multiqc.info where possible (the card and
// the report viewer do).

export type Tool = "multiqc" | "nextflow" | "snakemake";
type ToolMarkSpec = Mark & { dark?: string };
const TOOLS: Record<Tool, ToolMarkSpec> = {
  multiqc: { src: multiqc, dark: multiqcDark, name: "MultiQC" },
  nextflow: MARKS.nextflow,
  snakemake: MARKS.snakemake,
};

/** A tool's mark, decorative (its name is written beside it). With a dark variant both images
 * are in the page and the theme shows one (shell.css); without, the engine mark's light chip. */
export function ToolMark({ tool, size = 20 }: { tool: Tool; size?: number }) {
  const mark = TOOLS[tool];
  if (!mark.dark) return <img className="sp-engine-mark" src={mark.src} width={size} height={size} alt="" data-tool={tool} />;
  return (
    <>
      <img className="sp-tool-mark" data-scheme="light" src={mark.src} width={size} height={size} alt="" data-tool={tool} />
      <img className="sp-tool-mark" data-scheme="dark" src={mark.dark} width={size} height={size} alt="" data-tool={tool} />
    </>
  );
}

// The tools a run's data comes from or goes to (api §7), by their key in the server's `[sources.*]`.
// LabID's mark is its web client's own app icon (gitlab.com/lab-integrated-data/labid-ui at 468145f,
// public/favicon/android-chrome-192x192.png); depictio's is docs/assets/logos/logo-depictio.png.
const SOURCES: Record<string, string> = { labid, depictio };

/** A source's mark, decorative (its name is written beside it); a plain icon for a source with no
 * mark here, so any tool can be a source. */
export function SourceMark({ source, size = 18 }: { source: string; size?: number }) {
  if (!Object.hasOwn(SOURCES, source)) return <Icon name="layers" />;
  return <img className="sp-engine-mark" src={SOURCES[source]} width={size} height={size} alt="" data-source={source} />;
}
