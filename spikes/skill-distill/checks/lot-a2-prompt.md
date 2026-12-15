Write the Progress page for T8 of the Spectio repository in this directory.

- Source: docs/research/spike-engine-stack-2026-12-02.md. Every fact on the page must come from that note; invent nothing. T8 is described in docs/playbooks/next-wave.md.
- File: docs/progress/T8-engine-stack.md, in the style and length of docs/progress/T5-deploy.md: a title "# T8 · ...", an `!!! info` line with the date (2026-12-02), the branch `spike/engine-stack` and a short status, one intro paragraph that links to the plan and to the research note, then the sections "## What changed", "## Evidence" and "## Next".
- Add the page to "## Steps outside the pipeline" in docs/progress/index.md and to the nav of mkdocs.dev.yml, next to the T1 entry.
- English only. Relative links must resolve.
- Check: `uv run --offline --no-project --with pyyaml python3 tools/docs/check.py --skip build,mermaid` and `uv run --offline --no-project --with mkdocs-material mkdocs build --strict -f mkdocs.dev.yml -d .site` must both pass.
- Do not commit. Do not use the network.
