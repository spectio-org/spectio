---
name: progress-section
description: Step-by-step method to write one Spectio Progress page (docs/progress/<step>.md) from a research note, add it to the Progress index and the dev nav, and pass the docs checks. Use when asked to "write the Progress page for <step>".
---

# Write a Spectio Progress page from a research note

## Goal

One new Markdown page that tells a developer what a step changed and how it was checked, built only
from the facts of one research note, plus two one-line entries (index and nav). Three files change, nothing else.

## Done means

- [ ] `docs/progress/<page>.md` exists, title `# <STEP> · <what the step is>`.
- [ ] Line 3 is `!!! info "<date> · `<branch>` · <short status>"`.
- [ ] One intro paragraph links `../playbooks/next-wave.md` and `../research/<note>.md`.
- [ ] Exactly three `##` sections, in this order: `## What changed`, `## Evidence`, `## Next`.
- [ ] 350–550 words (the T5 model is about 420). Every number on the page appears in the note (or the plan). No invented fact.
- [ ] One line added under `## Steps outside the pipeline` in `docs/progress/index.md`.
- [ ] One line added to `mkdocs.dev.yml` nav, directly after the T1 entry.
- [ ] Both checks pass (commands at the end). `git status --short` shows only the three files.

## Before you start (harness notes)

- Use the `Read` tool to read files. Do not `cat` a whole long file in Bash; output gets cut.
- The mkdocs build takes about 15 seconds. Run it in the foreground with `2>&1 | tail -15`.
- `uv`: use **`/opt/homebrew/bin/uv`** (full path) in every `uv run` command. The `uv` first in PATH (`~/.local/bin/uv`, 0.6.2) cannot read the offline cache and fails with "No solution found" / offline errors. Do not investigate it.
- No network. Do not run `pip install`, `uvx` or `npm`. Use the exact `/opt/homebrew/bin/uv run --offline ...` commands below.
- Do not commit, do not create branches.

## Steps

1. **Read the note in full**: `docs/research/<note>.md` (the prompt names it). Use `Read` with no limit; if the
   result is cut, read the rest with `offset`. List for yourself: what was done, what was applied or not,
   numbers, tables, what is next. You should know the note's section titles before step 4.
2. **Read the style model**: `docs/progress/T5-deploy.md` (about 420 words). Copy its shape: title with ` · `,
   the `!!! info` line, one intro paragraph, short bold-led bullets (`- **Topic.** Sentence.`).
3. **Read where it goes**: the `### T16` section of `docs/playbooks/next-wave.md` (`Grep` for `^### T16`,
   then `Read` with offset), `docs/progress/index.md`, and the `Progress:` block of `mkdocs.dev.yml`
   (`Grep` for `progress/T1`).
4. **Write the page** with the `Write` tool, at `docs/progress/T16-tokens.md`:
   - Title: `# T16 · <one-line description of the step>`.
   - Blank line, then `!!! info "2026-12-14 · `spike/skill-distill` · <status, e.g. measures and proposals only, nothing applied>"`.
   - Intro paragraph: "This is lot 0 of [next-wave T16](../playbooks/next-wave.md): ..." and a link
     `[research note](../research/skill-distill-refract-2026-12-14.md)`.
   - `## What changed`: one bullet per main part of the note (say what was **not** applied, if the note says so).
   - `## Evidence`: the measured results, copied faithfully (a small table from the note may be reused
     as is). Keep estimates marked as estimates. Put **[to be validated]** only where the note itself has it.
   - `## Next`: the note's next steps and open decisions, 3–5 bullets.
   Indent a table that sits inside a bullet by 4 spaces.
5. **Add the index line**: in `docs/progress/index.md`, under `## Steps outside the pipeline`, after the T5 line, add
   `- [T16 · <same title text>](T16-tokens.md): <one-line summary> (running).` with the `Edit` tool.
6. **Add the nav line**: in `mkdocs.dev.yml`, right after the line containing `progress/T1-corpus.md`, add a line
   with the same indentation: `          - "T16: <short label>": progress/T16-tokens.md`.
   Quote the label: a colon inside an unquoted YAML value breaks the build.
7. **Run the checks** (next section). Fix and re-run until both pass.
8. **Clean up**: `rm -rf .site` then `git status --short`. You should see exactly:
   ` M docs/progress/index.md`, ` M mkdocs.dev.yml`, `?? docs/progress/T16-tokens.md`.

## Decisions (and why)

- Facts only from the note — the page is checked number by number against it.
- Plain English, short sentences, no French — the docs are English only.
- Link the plan without an `#anchor` — the T16 heading has quotes and a date, so the anchor is fragile.
- Status "(running)" in the index — nothing from lot 0 is applied yet.

## Don't

- Don't add numbers you computed or remembered (sums, percentages not in the note): the check rejects them.
- Don't add other `##` sections ("Summary", "Context"...): exactly three.
- Don't edit any other file, and don't leave `.site/` behind.
- Don't paste the whole note: aim for about 450 words, never over 550.

## Verify before you say you're done

```
/opt/homebrew/bin/uv run --offline --no-project --with pyyaml python3 tools/docs/check.py --skip build,mermaid 2>&1 | tail -4
/opt/homebrew/bin/uv run --offline --no-project --with mkdocs-material mkdocs build --strict -f mkdocs.dev.yml -d .site 2>&1 | tail -5
grep -c '^## ' docs/progress/T16-tokens.md     # must print 3
wc -w docs/progress/T16-tokens.md              # 350-550
rm -rf .site; git status --short
```

Passing looks like: `docs gate: 0 failure(s)`, `Documentation built in ...` with no `ERROR`/`WARNING` aborting,
`3`, a word count in range, and only the three files in `git status`.

Then reply with: the page path, the two entries you added, and the last line of each check.
