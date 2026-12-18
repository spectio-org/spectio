Write the Progress page for T16 lot 0 of the Spectio repository in this directory.

- Source: docs/research/skill-distill-refract-2026-12-14.md. Every fact on the page must come from that note; invent nothing. T16 is described in docs/playbooks/next-wave.md.
- File: docs/progress/T16-tokens.md, in the style and length of docs/progress/T5-deploy.md: a title "# T16 · ...", an `!!! info` line with the date (2026-12-14), the branch `spike/skill-distill` and a short status, one intro paragraph that links to the plan and to the research note, then the sections "## What changed", "## Evidence" and "## Next".
- Add the page to "## Steps outside the pipeline" in docs/progress/index.md and to the nav of mkdocs.dev.yml, next to the T1 entry.
- English only. Relative links must resolve.
- Check: `uv run --offline --no-project --with pyyaml python3 tools/docs/check.py --skip build,mermaid` and `uv run --offline --no-project --with mkdocs-material mkdocs build --strict -f mkdocs.dev.yml -d .site` must both pass.
- Do not commit. Do not use the network.
