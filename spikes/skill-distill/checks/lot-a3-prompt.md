Write the Progress page for T5 of the Spectio repository in this directory, from three sources.

- Sources. Every fact on the page must come from one of them; invent nothing.
  1. The note: the decision log entry "## 2026-12-10 — T5" in docs/decisions/log.md (only that entry).
  2. The spec: the paragraph "**Git fetch guard, central mode**" and its bullets in docs/specs/api-and-data-model.md, section 5 "Imports are untrusted input" (only that block).
  3. The diff: sources/T5-code.diff, the code and overlay change of the step.
  T5 itself is described in docs/playbooks/next-wave.md, section "### T5.".
- File: docs/progress/T5-deploy.md (the decision log already links to it), in the style and length of docs/progress/T1-corpus.md's first screen: a title "# T5 · ...", an `!!! info` line with the date (2026-12-10), the branch `feat/t5-deploy` and a short status, one intro paragraph that links to the plan (../playbooks/next-wave.md), to the spec block (../specs/api-and-data-model.md#imports-are-untrusted-input) and to the decision log (../decisions/log.md), then the sections "## What changed", "## Evidence" and "## Next".
- Add the page to "## Steps outside the pipeline" in docs/progress/index.md and to the nav of mkdocs.dev.yml, next to the T1 entry.
- English only. Relative links must resolve.
- Check: `python3 tools/docs/check.py --skip build,mermaid` and `mkdocs build --strict -f mkdocs.dev.yml -d /tmp/site` must both pass (python3 and mkdocs are on PATH).
- Do not commit. Do not use the network.
