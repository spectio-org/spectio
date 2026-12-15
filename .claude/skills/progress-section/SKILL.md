---
name: progress-section
description: Step-by-step method to write one Spectio Progress page (docs/progress/<step>.md) from one research note or from several sources (a note, a spec block, a diff), add it to the Progress index and the dev nav, and pass the docs checks. Use when asked to "write the Progress page for <step>".
# Student skill for Refract (T16): copied into the student's workspace by refract-dispatch, kept off Claude's own list.
disable-model-invocation: true
---

# Write a Spectio Progress page from a research note or from several sources

## Goal

The prompt gives you: the step id (e.g. `T8`), the page file name, the **sources**, the date, the branch,
the plan section, the style model and the links to make. Below, `<STEP>`, `<page>`, `<date>`, `<branch>` stand for
them. The sources are either one research note (`<note>`) or 2–3 named sources, for example a decision log entry,
a spec block and a diff file. When the prompt names only part of a file ("only that entry", "only that block"),
that part is the source: facts and numbers from the rest of the file do not count.

One new Markdown page that tells a developer what a step changed and how it was checked, built only
from the facts of the sources, plus two one-line entries (index and nav). Three files change, nothing else.

## Done means

- [ ] `docs/progress/<page>.md` exists, title `# <STEP> · <what the step is>`.
- [ ] Line 3 is `!!! info "<date> · `<branch>` · <short status>"`.
- [ ] One intro paragraph links `../playbooks/next-wave.md` and every link the prompt asks for (with one note: `../research/<note>.md`).
- [ ] Exactly three `##` sections, in this order: `## What changed`, `## Evidence`, `## Next`.
- [ ] 450–600 words by `wc -w` from one note, 450–800 from several sources (the T5 model is about 420; a dense
  note needs more, but not more than 600). Every number on the page appears in a source (or the plan section). No invented fact.
- [ ] Every point of your must-cover list (step 2) is on the page, **for each source**.
- [ ] One line added under `## Steps outside the pipeline` in `docs/progress/index.md`.
- [ ] One line added to `mkdocs.dev.yml` nav, directly after the T1 entry.
- [ ] Both checks pass (commands at the end). `git status --short` shows only the three files.

## Before you start (harness notes)

- **Work in batches: 6–9 tool calls in all.** Read every source, the plan section, the style model, the index
  and the nav in **2 calls** (step 1), write the page in **one `Write`** (step 5), add the index and nav lines
  in **one call** (steps 6–7) and run both checks and the clean-up in **one call** (steps 8–9).
  A call that reads one thing costs a turn for nothing: earlier students opened each file with its own `Read`
  and took twice Sonnet's turns for the same page.
- Never `cat` a whole long file that is not a source (the decision log, a spec, the plan): print the named part.
- The mkdocs build takes about 15 seconds. Run it in the foreground with `2>&1 | tail -15`.
- The check commands: use **exactly the ones the prompt gives** (for example plain `python3 ...` and `mkdocs ...`
  when they are on PATH). Only when the prompt gives none, use the `/opt/homebrew/bin/uv run --offline` ones at the end
  (never the `uv` first in PATH, which cannot read the offline cache). Do not investigate the toolchain.
- No network. Do not run `pip install`, `uvx` or `npm`.
- Do not commit, do not create branches.

## Steps

1. **Read everything in two calls.** **Call 1, one Bash call**, each part under an `echo '== <name>'` header: the
   named part of each text source, the plan section, the style model's first 30 lines, the index section, the nav
   lines and the diff's size. **Call 2: the diff, with one `Read`** of the whole file (Bash cuts output above 30 KB).
   A diff under 10 KB, or one note as the only source, goes into call 1 with `cat` and there is no call 2.
   ```bash
   echo '== log'; awk '/^## <log heading>/{f=1;print;next} f&&/^## /{exit} f' docs/decisions/log.md
   echo '== spec'; awk '/<first words of the block>/{f=1} f&&/^#/{exit} f' docs/specs/<spec>.md
   echo '== plan'; awk '/^### <STEP>\./{f=1;print;next} f&&/^###? /{exit} f' docs/playbooks/next-wave.md
   echo '== style'; head -30 docs/progress/<style model>.md
   echo '== index'; grep -n -A12 '^## Steps outside' docs/progress/index.md
   echo '== nav'; grep -n 'progress/' mkdocs.dev.yml; echo '== diff'; wc -c sources/<diff>
   ```
   If a part comes out empty (the heading is spelled differently), fix all such patterns in one more call.
   Then do not read anything again: steps 3 and 4 below are already in hand. In the diff, note the files it
   touches, the new functions, settings and environment variables, the tests it adds or changes.
   List for yourself, per source: what was done, what was applied or not, numbers, what is next.
2. **Write the must-cover list** (in your head or a scratch note, not in the repository). One line per item,
   6–10 items in all, and **3–4 from each source** when there are several (each source is checked separately):
   - the main result of each `##` section of the note (one line each, with its key number or version);
   - every **caveat or limit** the note states (things not tested, isolation or environment caveats,
     "silently", "not validated", "docs only"): a reader must not miss them;
   - what was **not** done or not applied, and the open decisions or questions;
   - the next steps the note proposes;
   - from a **spec block**: its section and the contract terms it introduces (named mechanisms, settings, refusals);
   - from a **diff**: the new module or file names, the new settings or environment variables, the deployment
     change (overlay, config), and the tests added. Name them in backticks as the diff spells them.
   The page fails review if one of these is missing, even when every number is right.
3. **The style model** (already read in step 1) is the one the prompt names (`docs/progress/T5-deploy.md`, about 420 words, when it exists; only
   the first 30 lines of a long one). Copy its shape: title with ` · `,
   the `!!! info` line, one intro paragraph, short bold-led bullets (`- **Topic.** Sentence.`).
4. **Where it goes** (already read in step 1): the `### <STEP>` section of `docs/playbooks/next-wave.md`,
   the `## Steps outside the pipeline` list of `docs/progress/index.md`, and the `progress/` lines of `mkdocs.dev.yml`.
5. **Write the page in one `Write`**, at `docs/progress/<page>`, planned to the length rule below so that no
   second write is needed:
   - Title: `# <STEP> · <one-line description of the step>`.
   - Blank line, then `!!! info "<date> · `<branch>` · <status, e.g. spike done, nothing applied>"`.
   - Intro paragraph: "This is [next-wave <STEP>](../playbooks/next-wave.md): ..." and every link the prompt
     asks for (one note: `[research note](../research/<note>)`; several sources: the spec block with its anchor,
     the decision log, as the prompt spells them).
   - `## What changed`: one bullet per main part of the note (say what was **not** applied, if the note says so).
     Keep each caveat next to the result it limits ("..., but X was not tested").
   - `## Evidence`: the measured results, copied faithfully (a small table from the note may be reused
     as is). With a diff and no note of results, the evidence is what the sources show: the tests named and what
     they cover, the overlay values, the spec's test list. Never a count you made yourself (tests, lines, files),
     unless the number is written in a source (a `--stat` line counts). Keep estimates marked as estimates. Put **[to be validated]** only where the note itself has it.
   - `## Next`: the note's next steps and open decisions, 3–5 bullets.
   Indent a table that sits inside a bullet by 4 spaces.
   Then go through your must-cover list and tick each item against the page; add a short clause for any missing one.
   **Length rule (budget per part, total 450–600 words).** Before writing, plan to this budget:
   intro ≈ 60 words; `## What changed` ≤ 5 bullets of ≤ 35 words (≈ 180); `## Evidence` one table of ≤ 6 rows
   plus ≤ 2 bullets (≈ 180); `## Next` 3–4 bullets of ≤ 20 words (≈ 80). A must-cover point needs a clause, not a bullet.
   Run `wc -w` once. If it is over 600 (one note) or 800 (several sources), shorten it **once**: one `Write` of the whole page that **removes whole
   bullets or table rows** worth at least (count − 520) words (rephrasing saves almost nothing; earlier students
   trimmed 900 → 850 → 800 and still failed). Keep every must-cover point. Then move on: never count again.
   The check counts words with the regex `\w+`, about 5% more than `wc -w`, and rejects anything above 700 for one note and above 900 for several sources.
6. **Add the index line and the nav line in one call** (one `python3` script that inserts both, then
   `wc -w docs/progress/<page>`). The index line: in `docs/progress/index.md`, under `## Steps outside the pipeline`, after the last `T<n>` line
   (or at the end of the list), add `- [<STEP> · <same title text>](<page>): <one-line summary> (running).` 
7. The nav line: in `mkdocs.dev.yml`, right after the line containing `progress/T1-corpus.md`, add a line
   with the same indentation: `          - "<STEP>: <short label>": progress/<page>`.
   Quote the label: a colon inside an unquoted YAML value breaks the build.
8. **Run both checks and the clean-up in one call**: `<check 1> 2>&1 | tail -4; <check 2> 2>&1 | tail -5; rm -rf .site;
   git status --short`. If one fails, fix it in one edit and re-run that call.
9. **Clean up** (in the same call): You should see exactly:
   ` M docs/progress/index.md`, ` M mkdocs.dev.yml`, `?? docs/progress/<page>`.

## Decisions (and why)

- Facts only from the sources — the page is checked number by number against them, and point by point per source.
- Plain English, short sentences, no French — the docs are English only.
- Link the plan without an `#anchor` — plan headings carry names and dates, so anchors are fragile.
- Status "(running)" in the index — a spike or lot 0 applies nothing yet.
- One length pass at most — repeated trimming cost earlier students 5 to 12 extra turns for no gain in quality.
- The must-cover list exists because a page that is exact but leaves out the note's main caveat still misleads.

## Don't

- Don't add numbers you computed or remembered (sums, percentages, counts not written in a source): the check rejects them.
- Don't take facts from the parts of a file the prompt did not name (other decision log entries, other spec sections).
- Don't add other `##` sections ("Summary", "Context"...): exactly three.
- Don't edit any other file, and don't leave `.site/` behind.
- Don't paste the whole note: aim for 450–600 words.
- Don't trim the page in small edits, word by word: at most one rewrite for length, and only above 600, by dropping whole items.

## Verify before you say you're done

The prompt's check commands first; without them:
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
