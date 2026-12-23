"""Write plan.yaml of round 17: candidates.yaml in its order, then ONE_RULE workflows launched whole."""
import subprocess
import yaml
from pathlib import Path

here = Path(__file__).resolve().parent


def full_sha(location: str, ref: str) -> str:
    """A short commit id is not fetchable by name; tags are kept."""
    if ref.startswith("v") or "." in ref:
        return ref
    return subprocess.run(["gh", "api", f"repos/{location}/commits/{ref}", "--jq", ".sha"],
                          capture_output=True, text=True, check=True).stdout.strip()


plan = []
for n, c in enumerate(yaml.safe_load((here / "candidates.yaml").read_text())["candidates"], 239):
    row = {"n": n, "kind": "pipeline", **{k: c[k] for k in (
        "engine", "location", "version", "software", "directory", "engine_version", "why")}}
    row["version"] = full_sha(c["location"], c["version"])
    row["args"] = f"--configfile {c['configfile']}"
    if c.get("set_resources"):
        row["set_resources"] = c["set_resources"]
    plan.append(row)

whole = "on the ONE_RULE list of greens.py (only one rule was run in round 8); now the whole workflow"
for n, loc, version, directory, args, extra in (
        (264, "snakemake-workflows/calculate-codon-usage", "v1.0.0", ".test", "", {}),
        (265, "MPUSP/snakemake-bacterial-riboseq", "v1.6.0", ".", "--configfile .test/config/config.yml", {}),
        (266, "snakemake-workflows/dna-seq-short-read-circle-map", "v1.3.0", ".test",
         "--snakefile .test/Snakefile", {"set_resources": {"bwa_index": {"mem_mib": 32000}}})):
    plan.append({"n": n, "kind": "pipeline", "engine": "snakemake", "location": loc, "version": version,
                 "software": "conda", "directory": directory, "engine_version": "9.27.2", "why": whole,
                 "args": args, **extra})
(here / "plan.yaml").write_text(yaml.safe_dump({"plan": plan}, sort_keys=False, width=100))
