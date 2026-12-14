---
name: progress-section
description: Step-by-step method to write one Spectio Progress page (docs/progress/<step>.md) from a research note, add it to the Progress index and the dev nav, and pass the docs checks. Use when asked to "write the Progress page for <step>".
---

# Write a Spectio Progress page from a research note

## Goal

The prompt gives you: the step id (e.g. `T8`), the page file name, the research note, the date, the branch,
and the plan section. Below, `<STEP>`, `<page>`, `<note>`, `<date>`, `<branch>` stand for them.

One new Markdown page that tells a developer what a step changed and how it was checked, built only
from the facts of one research note, plus two one-line entries (index and nav). Three files change, nothing else.

## Done means

- [ ] `docs/progress/<page>.md` exists, title `# <STEP> · <what the step is>`.
- [ ] Line 3 is `!!! info "<date> · `<branch>` · <short status>"`.
- [ ] One intro paragraph links `../playbooks/next-wave.md` and `../research/<note>.md`.
- [ ] Exactly three `##` sections, in this order: `## What changed`, `## Evidence`, `## Next`.
- [ ] 450–600 words by `wc -w` (the T5 model is about 420; a dense note needs more, but not more than 600). Every number on the page appears in the note (or the plan). No invented fact.
- [ ] Every point of your must-cover list (step 2) is on the page.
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
   numbers, tables, what is next. You should know the note's section titles before step 5.
2. **Write the must-cover list** (in your head or a scratch note, not in the repository). One line per item, 6–10 items:
   - the main result of each `##` section of the note (one line each, with its key number or version);
   - every **caveat or limit** the note states (things not tested, isolation or environment caveats,
     "silently", "not validated", "docs only"): a reader must not miss them;
   - what was **not** done or not applied, and the open decisions or questions;
   - the next steps the note proposes.
   The page fails review if one of these is missing, even when every number is right.
3. **Read the style model**: `docs/progress/T5-deploy.md` (about 420 words). Copy its shape: title with ` · `,
   the `!!! info` line, one intro paragraph, short bold-led bullets (`- **Topic.** Sentence.`).
4. **Read where it goes**: the `### <STEP>` section of `docs/playbooks/next-wave.md` (`Grep` for `^### <STEP>`,
   then `Read` with offset), `docs/progress/index.md`, and the `Progress:` block of `mkdocs.dev.yml`
   (`Grep` for `progress/T1`).
5. **Write the page** with the `Write` tool, at `docs/progress/<page>`:
   - Title: `# <STEP> · <one-line description of the step>`.
   - Blank line, then `!!! info "<date> · `<branch>` · <status, e.g. spike done, nothing applied>"`.
   - Intro paragraph: "This is [next-wave <STEP>](../playbooks/next-wave.md): ..." and a link
     `[research note](../research/<note>)`.
   - `## What changed`: one bullet per main part of the note (say what was **not** applied, if the note says so).
     Keep each caveat next to the result it limits ("..., but X was not tested").
   - `## Evidence`: the measured results, copied faithfully (a small table from the note may be reused
     as is). Keep estimates marked as estimates. Put **[to be validated]** only where the note itself has it.
   - `## Next`: the note's next steps and open decisions, 3–5 bullets.
   Indent a table that sits inside a bullet by 4 spaces.
   Then go through your must-cover list and tick each item against the page; add a short clause for any missing one.
   **Length rule (budget per part, total 450–600 words).** Before writing, plan to this budget:
   intro ≈ 60 words; `## What changed` ≤ 5 bullets of ≤ 35 words (≈ 180); `## Evidence` one table of ≤ 6 rows
   plus ≤ 2 bullets (≈ 180); `## Next` 3–4 bullets of ≤ 20 words (≈ 80). A must-cover point needs a clause, not a bullet.
   Run `wc -w` once. If it is over 600, shorten it **once**: one `Write` of the whole page that **removes whole
   bullets or table rows** worth at least (count − 520) words (rephrasing saves almost nothing; earlier students
   trimmed 900 → 850 → 800 and still failed). Keep every must-cover point. Then move on: never count again.
   The check counts words with the regex `\w+`, about 5% more than `wc -w`, and rejects anything above 700.
6. **Add the index line**: in `docs/progress/index.md`, under `## Steps outside the pipeline`, after the last `T<n>` line
   (or at the end of the list), add `- [<STEP> · <same title text>](<page>): <one-line summary> (running).` with the `Edit` tool.
7. **Add the nav line**: in `mkdocs.dev.yml`, right after the line containing `progress/T1-corpus.md`, add a line
   with the same indentation: `          - "<STEP>: <short label>": progress/<page>`.
   Quote the label: a colon inside an unquoted YAML value breaks the build.
8. **Run the checks** (next section). Fix and re-run until both pass.
9. **Clean up**: `rm -rf .site` then `git status --short`. You should see exactly:
   ` M docs/progress/index.md`, ` M mkdocs.dev.yml`, `?? docs/progress/<page>`.

## Decisions (and why)

- Facts only from the note — the page is checked number by number against it.
- Plain English, short sentences, no French — the docs are English only.
- Link the plan without an `#anchor` — plan headings carry names and dates, so anchors are fragile.
- Status "(running)" in the index — a spike or lot 0 applies nothing yet.
- One length pass at most — repeated trimming cost earlier students 5 to 12 extra turns for no gain in quality.
- The must-cover list exists because a page that is exact but leaves out the note's main caveat still misleads.

## Don't

- Don't add numbers you computed or remembered (sums, percentages not in the note): the check rejects them.
- Don't add other `##` sections ("Summary", "Context"...): exactly three.
- Don't edit any other file, and don't leave `.site/` behind.
- Don't paste the whole note: aim for 450–600 words.
- Don't trim the page in small edits, word by word: at most one rewrite for length, and only above 600, by dropping whole items.

## Verify before you say you're done

```
/opt/homebrew/bin/uv run --offline --no-project --with pyyaml python3 tools/docs/check.py --skip build,mermaid 2>&1 | tail -4
/opt/homebrew/bin/uv run --offline --no-project --with mkdocs-material mkdocs build --strict -f mkdocs.dev.yml -d .site 2>&1 | tail -5
grep -c '^## ' docs/progress/<page>     # must print 3
wc -w docs/progress/<page>              # 450-600; above 600, one cut of whole items
rm -rf .site; git status --short
```

Passing looks like: `docs gate: 0 failure(s)`, `Documentation built in ...` with no `ERROR`/`WARNING` aborting,
`3`, a word count in range, and only the three files in `git status`.

Then reply with: the page path, the two entries you added, and the last line of each check.
