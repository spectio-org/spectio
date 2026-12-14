Write a Progress page for the per-user image cache of the Spectio repository in this directory, from three sources. It was built under T1 (the corpus) to fix T1 issues 3 and 5.

- Sources. Every fact on the page must come from one of them; invent nothing.
  1. The note: the decision log entry "## 2026-12-10 — Per-user image cache and sequential pre-pull (Thomas)" in docs/decisions/log.md (only that entry).
  2. The spec: the paragraph "*Built 2026-12-10, per-user image cache and sequential pre-pull ...*" and its bullets in docs/specs/api-and-data-model.md, section 5.4 "Environments", up to "### 5.5" (only that block).
  3. The diff: sources/IC-code.diff, the code change of the step (pull request #497).
  T1 itself is described in docs/playbooks/next-wave.md, section "### T1.".
- File: docs/progress/T1-image-cache.md, in the style and length of docs/progress/T1-corpus.md's first screen: a title "# T1 · ...", an `!!! info` line with the date (2026-12-10), the pull request `#497` and a short status, one intro paragraph that links to the plan (../playbooks/next-wave.md), to the spec block (../specs/api-and-data-model.md#54-environments-001) and to the decision log (../decisions/log.md), then the sections "## What changed", "## Evidence" and "## Next".
- Add the page to "## Steps outside the pipeline" in docs/progress/index.md and to the nav of mkdocs.dev.yml, next to the T1 entry.
- English only. Relative links must resolve.
- Check: `python3 tools/docs/check.py --skip build,mermaid` and `mkdocs build --strict -f mkdocs.dev.yml -d /tmp/site` must both pass (python3 and mkdocs are on PATH).
- Do not commit. Do not use the network.
